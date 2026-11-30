import { EMBEDDING_DIMENSIONS } from '../ai/catalog';
import type { EmbeddingModel } from '../ai/types';
import { AppError } from '../utils/errors';

export const EMBEDDING_BATCH_SIZE = 100;

export interface KbEmbeddingConfig {
  provider: string;
  model: string;
  dimensions: number;
}

export function embeddingConfigOf(model: EmbeddingModel): KbEmbeddingConfig {
  return { provider: model.providerId, model: model.modelId, dimensions: model.dimensions };
}

export function assertVectorDimensions(vectors: number[][], expected = EMBEDDING_DIMENSIONS): void {
  for (const v of vectors) {
    if (v.length !== expected) {
      throw new AppError(500, 'EMBEDDING_DIMENSION_MISMATCH', `Expected ${expected}-dimension vectors, got ${v.length}`);
    }
  }
}

/** A knowledge base can only be used with the embedding configuration it was built with. */
export function assertKbCompatible(kb: KbEmbeddingConfig, model: EmbeddingModel): void {
  if (kb.provider !== model.providerId || kb.model !== model.modelId || kb.dimensions !== model.dimensions) {
    throw new AppError(
      409,
      'INCOMPATIBLE_EMBEDDING',
      `Knowledge base was built with ${kb.provider}/${kb.model} (${kb.dimensions}d) but the server uses ${model.providerId}/${model.modelId} (${model.dimensions}d). Re-create the knowledge base.`,
    );
  }
}

export async function embedBatched(
  model: EmbeddingModel,
  texts: string[],
  signal?: AbortSignal,
  batchSize = EMBEDDING_BATCH_SIZE,
): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const vectors = await model.embed(batch, signal);
    if (vectors.length !== batch.length) throw new AppError(502, 'EMBEDDING_ERROR', 'Embedding count mismatch');
    assertVectorDimensions(vectors, model.dimensions);
    out.push(...vectors);
  }
  return out;
}
