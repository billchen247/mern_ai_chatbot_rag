export const CHUNK_SIZE = 800;
export const CHUNK_OVERLAP = 120;
export function normalizeText(text) {
    return text
        .replaceAll('\u0000', '')
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t\f\v]+/g, ' ')
        .replace(/ ?\n ?/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}
/** Split text into ~size-char chunks with overlap, preferring paragraph/sentence/word boundaries. */
export function chunkText(text, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP) {
    if (overlap >= size)
        throw new Error('overlap must be smaller than chunk size');
    const t = normalizeText(text);
    if (!t)
        return [];
    const chunks = [];
    let start = 0;
    while (start < t.length) {
        let end = Math.min(start + size, t.length);
        if (end < t.length) {
            const window = t.slice(start, end);
            const minBreak = Math.floor(size * 0.6);
            const candidates = [window.lastIndexOf('\n\n'), window.lastIndexOf('. '), window.lastIndexOf('\n'), window.lastIndexOf(' ')];
            const cut = candidates.find((i) => i >= minBreak);
            if (cut !== undefined)
                end = start + cut + 1;
        }
        const piece = t.slice(start, end).trim();
        if (piece)
            chunks.push(piece);
        if (end >= t.length)
            break;
        start = Math.max(end - overlap, start + 1);
    }
    return chunks;
}
/** Chunk page-by-page so every chunk keeps its source page number. */
export function chunkPages(pages, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP) {
    return pages.flatMap((p) => chunkText(p.text, size, overlap).map((content) => ({ content, page: p.page })));
}
