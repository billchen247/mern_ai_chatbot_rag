import { DocumentChunk } from '../models';
import { relevanceFromAtlasScore, relevanceFromCosine, cosineSimilarity } from './similarity';
export const ATLAS_INDEX_NAME = 'chunk_vector_index';
const toScored = (c, score) => ({
    chunkId: String(c._id),
    documentId: String(c.documentId),
    documentName: c.documentName,
    page: c.page ?? null,
    content: c.content,
    score,
});
/** Local/dev/test retriever: brute-force cosine over stored vectors. */
export class LocalRetriever {
    async search({ userId, knowledgeBaseId, vector, topK }) {
        const chunks = await DocumentChunk.find({ userId, knowledgeBaseId }).select('+embedding').lean();
        return chunks
            .map((c) => toScored(c, relevanceFromCosine(cosineSimilarity(vector, c.embedding))))
            .sort((a, b) => b.score - a.score)
            .slice(0, topK);
    }
}
/** Production retriever: MongoDB Atlas Vector Search ($vectorSearch). */
export class AtlasRetriever {
    async search({ userId, knowledgeBaseId, vector, topK }) {
        const rows = await DocumentChunk.aggregate([
            {
                $vectorSearch: {
                    index: ATLAS_INDEX_NAME,
                    path: 'embedding',
                    queryVector: vector,
                    numCandidates: Math.max(100, topK * 20),
                    limit: topK,
                    filter: { userId, knowledgeBaseId },
                },
            },
            { $project: { embedding: 0, vsScore: { $meta: 'vectorSearchScore' }, documentId: 1, documentName: 1, page: 1, content: 1 } },
        ]);
        return rows.map((r) => toScored(r, relevanceFromAtlasScore(r.vsScore)));
    }
}
