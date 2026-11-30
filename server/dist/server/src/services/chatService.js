import { Types } from 'mongoose';
import { z } from 'zod';
import { Conversation, Message } from '../models';
import { validateCitations } from '../rag/citations';
import { assertKbCompatible, assertVectorDimensions } from '../rag/embedding';
import { GENERAL_SYSTEM_PROMPT, NO_CONTEXT_MESSAGE, buildRagSystemPrompt } from '../rag/prompt';
import { AppError, logger, oid } from '../utils/errors';
export const HISTORY_LIMIT = 10;
export const TOP_K = 5;
export const sendMessageSchema = z
    .object({
    content: z.string().trim().min(1, 'content is required').max(8000),
    providerId: z.string().min(1),
    modelId: z.string().min(1),
    mode: z.enum(['general', 'knowledge']),
    knowledgeBaseId: z.string().optional(),
})
    .refine((v) => v.mode !== 'knowledge' || !!v.knowledgeBaseId, {
    message: 'knowledgeBaseId is required when mode is "knowledge"',
    path: ['knowledgeBaseId'],
});
export class ChatService {
    cfg;
    registry;
    retriever;
    conversations;
    kbs;
    constructor(cfg, registry, retriever, conversations, kbs) {
        this.cfg = cfg;
        this.registry = registry;
        this.retriever = retriever;
        this.conversations = conversations;
        this.kbs = kbs;
    }
    /** Validate, resolve providers, persist user + assistant messages. Throws normal API errors (pre-stream). */
    async prepare(userId, conversationId, rawBody) {
        const body = sendMessageSchema.parse(rawBody);
        const conversation = await this.conversations.getOwned(userId, conversationId);
        const chat = this.registry.getChatModel(body.providerId, body.modelId);
        let kbId;
        let embedder;
        if (body.mode === 'knowledge') {
            kbId = oid(body.knowledgeBaseId, 'Knowledge base');
            const kb = await this.kbs.getOwned(userId, kbId);
            embedder = this.registry.getEmbeddingModel();
            assertKbCompatible(kb.embedding, embedder);
        }
        // Latest N previous messages (excluding the current one, which is not yet stored).
        const prev = await Message.find({ conversationId, userId, status: { $in: ['complete', 'partial'] }, content: { $ne: '' } })
            .sort({ _id: -1 })
            .limit(HISTORY_LIMIT)
            .lean();
        const history = prev.reverse().map((m) => ({ role: m.role, content: m.content }));
        const meta = {
            conversationId,
            userId,
            mode: body.mode,
            knowledgeBaseId: kbId ?? null,
            providerId: body.providerId,
            modelId: body.modelId,
        };
        await Message.create({ ...meta, role: 'user', content: body.content, status: 'complete' });
        const assistant = await Message.create({ ...meta, role: 'assistant', content: '', status: 'streaming' });
        await Conversation.updateOne({ _id: conversationId }, { $set: { updatedAt: new Date(), ...(conversation.title === 'New conversation' ? { title: body.content.slice(0, 60) } : {}) } });
        return { userId, question: body.content, mode: body.mode, chat, history, assistantId: assistant._id, kbId, embedder };
    }
    async retrieve(p, signal) {
        const [vector] = await p.embedder.embed([p.question], signal); // latest question only
        assertVectorDimensions([vector], p.embedder.dimensions);
        const hits = await this.retriever.search({
            userId: new Types.ObjectId(p.userId),
            knowledgeBaseId: p.kbId,
            vector,
            topK: TOP_K,
        });
        return hits
            .filter((h) => h.score >= this.cfg.ragMinScore)
            .map((h, i) => ({
            sourceId: `S${i + 1}`,
            documentId: h.documentId,
            documentName: h.documentName,
            chunkId: h.chunkId,
            page: h.page,
            content: h.content,
            score: Math.round(h.score * 1000) / 1000,
        }));
    }
    save(p, fields) {
        return Message.updateOne({ _id: p.assistantId }, { $set: fields });
    }
    /** Stream the answer. Never throws: failures become `error` events and are persisted. */
    async run(p, emit, signal) {
        let content = '';
        const messageId = String(p.assistantId);
        try {
            let system = GENERAL_SYSTEM_PROMPT;
            let retrieved = [];
            if (p.mode === 'knowledge') {
                retrieved = await this.retrieve(p, signal);
                if (signal.aborted)
                    return void (await this.save(p, { status: 'partial' }));
                if (retrieved.length === 0) {
                    // Nothing relevant: do not call the LLM, do not claim grounding, no citations.
                    emit({ event: 'delta', data: { text: NO_CONTEXT_MESSAGE } });
                    await this.save(p, { content: NO_CONTEXT_MESSAGE, status: 'complete', sources: [] });
                    emit({ event: 'done', data: { messageId, content: NO_CONTEXT_MESSAGE, sources: [] } });
                    return;
                }
                system = buildRagSystemPrompt(retrieved);
            }
            for await (const text of p.chat.stream({ system, messages: [...p.history, { role: 'user', content: p.question }], signal })) {
                if (signal.aborted)
                    break;
                content += text;
                emit({ event: 'delta', data: { text } });
            }
            if (signal.aborted) {
                // Client went away: keep what was generated as a partial message.
                await this.save(p, { content, status: 'partial' });
                return;
            }
            let finalText = content;
            let sources = [];
            if (p.mode === 'knowledge') {
                const result = validateCitations(content, retrieved);
                finalText = result.text;
                sources = result.cited;
                if (result.invalid.length)
                    logger.warn('Stripped invalid citations from model answer', { count: result.invalid.length });
            }
            await this.save(p, { content: finalText, status: 'complete', sources });
            emit({ event: 'done', data: { messageId, content: finalText, sources } });
        }
        catch (err) {
            if (signal.aborted) {
                await this.save(p, { content, status: 'partial' }).catch(() => undefined);
                return;
            }
            const known = err instanceof AppError;
            const code = known ? err.code : 'PROVIDER_ERROR';
            const message = known ? err.message : 'The AI provider returned an error. Please try again.';
            logger.error('Chat generation failed', { name: err?.name, status: err?.status, code });
            await this.save(p, { content, status: 'error', errorCode: code }).catch(() => undefined);
            emit({ event: 'error', data: { code, message, messageId } });
        }
    }
}
