import { EMBEDDING_DIMENSIONS } from '../catalog';
const STOP = new Set('a an the is are was were be of to in on at for and or what which who how why does do did this that it its with as by from about tell me my your'.split(' '));
function tokenize(text) {
    return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => !STOP.has(t)).map((t) => (t.length > 3 ? t.replace(/s$/, '') : t));
}
function fnv1a(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h;
}
/** Deterministic bag-of-words hashing embedding, L2-normalised, exactly 1536 dims. */
export function mockEmbed(text) {
    const v = new Array(EMBEDDING_DIMENSIONS).fill(0);
    for (const t of tokenize(text))
        v[fnv1a(t) % EMBEDDING_DIMENSIONS] += 1;
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    if (norm === 0) {
        v[0] = 1;
        return v;
    }
    return v.map((x) => x / norm);
}
export class MockEmbeddingModel {
    providerId = 'mock';
    modelId = 'mock-embedding';
    dimensions = EMBEDDING_DIMENSIONS;
    async embed(texts) {
        return texts.map(mockEmbed);
    }
}
function sleep(ms, signal) {
    return new Promise((resolve) => {
        if (signal?.aborted)
            return resolve();
        const t = setTimeout(resolve, ms);
        signal?.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true });
    });
}
/**
 * Deterministic mock chat model. Triggers (in the last user message):
 *  - "__error__"        -> throws a provider error
 *  - "__invalid_cite__" -> answer includes a fabricated [S99] citation
 *  - "__slow__"         -> long, slow stream (for abort tests)
 * With RAG context in the system prompt it answers from source S1 and cites [S1].
 */
export class MockChatModel {
    providerId;
    modelId;
    constructor(providerId, modelId) {
        this.providerId = providerId;
        this.modelId = modelId;
    }
    async *stream(req) {
        const last = req.messages[req.messages.length - 1]?.content ?? '';
        if (last.includes('__error__'))
            throw new Error('mock provider failure');
        let text;
        let delay = 2;
        if (last.includes('__slow__')) {
            text = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
            delay = 25;
        }
        else {
            const src = req.system.match(/<source id="S1"[^>]*>\n([\s\S]*?)\n<\/source>/);
            if (src) {
                const snippet = src[1].replace(/\s+/g, ' ').slice(0, 160);
                text = `According to the knowledge base: ${snippet} [S1]`;
                if (last.includes('__invalid_cite__'))
                    text += ' Also see [S99].';
            }
            else {
                text = `Mock reply (${this.providerId}/${this.modelId}): ${last}`;
            }
        }
        const words = text.split(/(\s+)/).filter(Boolean);
        for (const w of words) {
            if (req.signal?.aborted)
                return;
            await sleep(delay, req.signal);
            if (req.signal?.aborted)
                return;
            yield w;
        }
    }
}
