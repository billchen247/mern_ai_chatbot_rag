import { Types } from 'mongoose';
import { z } from 'zod';
import type { SourceRef, StreamEvent } from '../../../shared/contracts';
import type { ChatModel, ChatTurn, EmbeddingModel } from '../ai/types';
import type { ProviderRegistry } from '../ai/registry';
import type { Config } from '../config/env';
import { Conversation, Message } from '../models';
import { validateCitations } from '../rag/citations';
import { assertKbCompatible, assertVectorDimensions } from '../rag/embedding';
import { GENERAL_SYSTEM_PROMPT, NO_CONTEXT_MESSAGE, buildRagSystemPrompt } from '../rag/prompt';
import type { Retriever } from '../rag/retriever';
import { AppError, logger, oid } from '../utils/errors';
import type { ConversationService } from './conversationService';
import type { KnowledgeBaseService } from './knowledgeBaseService';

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

export interface PreparedChat {
  userId: string;
  question: string;
  mode: 'general' | 'knowledge';
  chat: ChatModel;
  history: ChatTurn[];
  assistantId: Types.ObjectId;
  kbId?: Types.ObjectId;
  embedder?: EmbeddingModel;
}

type Emit = (e: StreamEvent) => void;

export class ChatService {
  constructor(
    private cfg: Config,
    private registry: ProviderRegistry,
    private retriever: Retriever,
    private conversations: ConversationService,
    private kbs: KnowledgeBaseService,
  ) {}

  /** Validate, resolve providers, persist user + assistant messages. Throws normal API errors (pre-stream). */
  async prepare(userId: string, conversationId: Types.ObjectId, rawBody: unknown): Promise<PreparedChat> {
    const body = sendMessageSchema.parse(rawBody);
    const conversation = await this.conversations.getOwned(userId, conversationId);
    const chat = this.registry.getChatModel(body.providerId, body.modelId);

    let kbId: Types.ObjectId | undefined;
    let embedder: EmbeddingModel | undefined;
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
    const history: ChatTurn[] = prev.reverse().map((m: any) => ({ role: m.role, content: m.content }));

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
    await Conversation.updateOne(
      { _id: conversationId },
      { $set: { updatedAt: new Date(), ...(conversation.title === 'New conversation' ? { title: body.content.slice(0, 60) } : {}) } },
    );
    return { userId, question: body.content, mode: body.mode, chat, history, assistantId: assistant._id, kbId, embedder };
  }

  private async retrieve(p: PreparedChat, signal: AbortSignal): Promise<SourceRef[]> {
    const [vector] = await p.embedder!.embed([p.question], signal); // latest question only
    assertVectorDimensions([vector], p.embedder!.dimensions);
    const hits = await this.retriever.search({
      userId: new Types.ObjectId(p.userId),
      knowledgeBaseId: p.kbId!,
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

  private save(p: PreparedChat, fields: Record<string, unknown>) {
    return Message.updateOne({ _id: p.assistantId }, { $set: fields });
  }

  /** Stream the answer. Never throws: failures become `error` events and are persisted. */
  async run(p: PreparedChat, emit: Emit, signal: AbortSignal): Promise<void> {
    let content = '';
    const messageId = String(p.assistantId);
    try {
      let system = GENERAL_SYSTEM_PROMPT;
      let retrieved: SourceRef[] = [];
      if (p.mode === 'knowledge') {
        retrieved = await this.retrieve(p, signal);
        if (signal.aborted) return void (await this.save(p, { status: 'partial' }));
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
        if (signal.aborted) break;
        content += text;
        emit({ event: 'delta', data: { text } });
      }

      if (signal.aborted) {
        // Client went away: keep what was generated as a partial message.
        await this.save(p, { content, status: 'partial' });
        return;
      }

      let finalText = content;
      let sources: SourceRef[] = [];
      if (p.mode === 'knowledge') {
        const result = validateCitations(content, retrieved);
        finalText = result.text;
        sources = result.cited;
        if (result.invalid.length) logger.warn('Stripped invalid citations from model answer', { count: result.invalid.length });
      }
      await this.save(p, { content: finalText, status: 'complete', sources });
      emit({ event: 'done', data: { messageId, content: finalText, sources } });
    } catch (err: any) {
      if (signal.aborted) {
        await this.save(p, { content, status: 'partial' }).catch(() => undefined);
        return;
      }
      const known = err instanceof AppError;
      const code = known ? err.code : 'PROVIDER_ERROR';
      const message = known ? err.message : 'The AI provider returned an error. Please try again.';
      logger.error('Chat generation failed', { name: err?.name, status: err?.status, code, message: err?.message });
      await this.save(p, { content, status: 'error', errorCode: code }).catch(() => undefined);
      emit({ event: 'error', data: { code, message, messageId } });
    }
  }
}
