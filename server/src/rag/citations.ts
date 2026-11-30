import type { SourceRef } from '../../../shared/contracts';

export interface CitationResult {
  text: string;
  cited: SourceRef[];
  invalid: string[];
}

/**
 * Validate [S#] citations against the retrieved source set.
 * Invalid citations are stripped; only cited, valid sources are returned (in order of first citation).
 */
export function validateCitations(answer: string, retrieved: SourceRef[]): CitationResult {
  const byId = new Map(retrieved.map((s) => [s.sourceId, s]));
  const cited = new Map<string, SourceRef>();
  const invalid: string[] = [];
  const text = answer
    .replace(/[ \t]*\[S\d+\]/g, (match) => {
      const id = match.trim().slice(1, -1);
      const src = byId.get(id);
      if (!src) {
        invalid.push(id);
        return '';
      }
      cited.set(id, src);
      return match;
    })
    .replace(/[ \t]+([.,;:!?])/g, '$1');
  return { text, cited: [...cited.values()], invalid };
}
