import { Types } from 'mongoose';
import { DocumentChunk, DocumentModel, KnowledgeBase } from '../models';
import { embeddingConfigOf } from '../rag/embedding';
import { notFound } from '../utils/errors';
import { toDocumentDto, toKnowledgeBaseDto } from './dto';
export class KnowledgeBaseService {
    registry;
    constructor(registry) {
        this.registry = registry;
    }
    async list(userId) {
        const kbs = await KnowledgeBase.find({ userId }).sort({ createdAt: -1, _id: -1 }).lean();
        const counts = await DocumentModel.aggregate([
            { $match: { userId: new Types.ObjectId(userId) } },
            { $group: { _id: '$knowledgeBaseId', n: { $sum: 1 } } },
        ]);
        const byKb = new Map(counts.map((c) => [String(c._id), c.n]));
        return kbs.map((kb) => toKnowledgeBaseDto(kb, byKb.get(String(kb._id)) ?? 0));
    }
    async create(userId, name, description = '') {
        // Embedding config is recorded now so all vectors in this KB stay compatible.
        let embedding = { provider: 'openai', model: 'text-embedding-3-small', dimensions: 1536 };
        try {
            embedding = embeddingConfigOf(this.registry.getEmbeddingModel());
        }
        catch {
            /* provider not configured yet: record the default; uploads will fail with a clear message */
        }
        const kb = await KnowledgeBase.create({ userId, name, description, embedding });
        return toKnowledgeBaseDto(kb, 0);
    }
    async getOwned(userId, id) {
        const kb = await KnowledgeBase.findOne({ _id: id, userId }).lean();
        if (!kb)
            throw notFound('Knowledge base');
        return kb;
    }
    async get(userId, id) {
        const kb = await this.getOwned(userId, id);
        return toKnowledgeBaseDto(kb, await DocumentModel.countDocuments({ knowledgeBaseId: id, userId }));
    }
    async update(userId, id, patch) {
        const kb = await KnowledgeBase.findOneAndUpdate({ _id: id, userId }, patch, { returnDocument: 'after' }).lean();
        if (!kb)
            throw notFound('Knowledge base');
        return toKnowledgeBaseDto(kb, await DocumentModel.countDocuments({ knowledgeBaseId: id, userId }));
    }
    async remove(userId, id) {
        const kb = await KnowledgeBase.findOneAndDelete({ _id: id, userId });
        if (!kb)
            throw notFound('Knowledge base');
        await DocumentChunk.deleteMany({ knowledgeBaseId: id, userId });
        await DocumentModel.deleteMany({ knowledgeBaseId: id, userId });
    }
    async listDocuments(userId, kbId) {
        await this.getOwned(userId, kbId);
        const docs = await DocumentModel.find({ knowledgeBaseId: kbId, userId }).sort({ createdAt: -1, _id: -1 }).lean();
        return docs.map(toDocumentDto);
    }
    async removeDocument(userId, kbId, docId) {
        const doc = await DocumentModel.findOneAndDelete({ _id: docId, knowledgeBaseId: kbId, userId });
        if (!doc)
            throw notFound('Document');
        await DocumentChunk.deleteMany({ documentId: docId, userId });
    }
}
