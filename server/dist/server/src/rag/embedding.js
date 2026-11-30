import { EMBEDDING_DIMENSIONS } from '../ai/catalog';
import { AppError } from '../utils/errors';
export const EMBEDDING_BATCH_SIZE = 100;
export function embeddingConfigOf(model) {
    return { provider: model.providerId, model: model.modelId, dimensions: model.dimensions };
}
export function assertVectorDimensions(vectors, expected = EMBEDDING_DIMENSIONS) {
    for (const v of vectors) {
        if (v.length !== expected) {
            throw new AppError(500, 'EMBEDDING_DIMENSION_MISMATCH', `Expected ${expected}-dimension vectors, got ${v.length}`);
        }
    }
}
/** A knowledge base can only be used with the embedding configuration it was built with. */
export function assertKbCompatible(kb, model) {
    if (kb.provider !== model.providerId || kb.model !== model.modelId || kb.dimensions !== model.dimensions) {
        throw new AppError(409, 'INCOMPATIBLE_EMBEDDING', `Knowledge base was built with ${kb.provider}/${kb.model} (${kb.dimensions}d) but the server uses ${model.providerId}/${model.modelId} (${model.dimensions}d). Re-create the knowledge base.`);
    }
}
export async function embedBatched(model, texts, signal, batchSize = EMBEDDING_BATCH_SIZE) {
    const out = [];
    for (let i = 0; i < texts.length; i += batchSize) {
        const batch = texts.slice(i, i + batchSize);
        const vectors = await model.embed(batch, signal);
        if (vectors.length !== batch.length)
            throw new AppError(502, 'EMBEDDING_ERROR', 'Embedding count mismatch');
        assertVectorDimensions(vectors, model.dimensions);
        out.push(...vectors);
    }
    return out;
}
