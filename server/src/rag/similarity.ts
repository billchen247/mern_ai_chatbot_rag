export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) throw new Error(`Vector length mismatch: ${a.length} vs ${b.length}`);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/**
 * Normalized relevance contract (both retrievers): cosine similarity clamped to [0, 1].
 * Atlas Vector Search "cosine" scores are (1 + cos) / 2, so we map them back with 2s - 1.
 */
export function relevanceFromCosine(cos: number): number {
  return Math.min(1, Math.max(0, cos));
}
export function relevanceFromAtlasScore(score: number): number {
  return relevanceFromCosine(2 * score - 1);
}
