import type { StreamEvent } from '../../../shared/contracts';

/**
 * Incremental SSE parser. Feed arbitrary text chunks; get back complete events.
 * Handles partial chunks, CRLF, multiple events per chunk, multi-line data and comments.
 */
export class SseParser {
  private buffer = '';

  push(chunk: string): { event: string; data: string }[] {
    this.buffer += chunk.replace(/\r\n?/g, '\n');
    const out: { event: string; data: string }[] = [];
    let idx: number;
    while ((idx = this.buffer.indexOf('\n\n')) !== -1) {
      const block = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + 2);
      const parsed = parseBlock(block);
      if (parsed) out.push(parsed);
    }
    return out;
  }

  /** Flush a final event that was not terminated by a blank line. */
  flush(): { event: string; data: string }[] {
    const rest = this.buffer.trim();
    this.buffer = '';
    const parsed = rest ? parseBlock(rest) : null;
    return parsed ? [parsed] : [];
  }
}

function parseBlock(block: string): { event: string; data: string } | null {
  let event = 'message';
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (!line || line.startsWith(':')) continue;
    const i = line.indexOf(':');
    const field = i === -1 ? line : line.slice(0, i);
    const value = i === -1 ? '' : line.slice(i + 1).replace(/^ /, '');
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
  }
  return data.length ? { event, data: data.join('\n') } : null;
}

function toStreamEvent(raw: { event: string; data: string }): StreamEvent | null {
  if (raw.event !== 'delta' && raw.event !== 'done' && raw.event !== 'error') return null;
  try {
    return { event: raw.event, data: JSON.parse(raw.data) } as StreamEvent;
  } catch {
    return null;
  }
}

/** Async-iterate typed stream events from a fetch() response body. */
export async function* readStreamEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parser = new SseParser();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      for (const raw of parser.push(decoder.decode(value, { stream: true }))) {
        const e = toStreamEvent(raw);
        if (e) yield e;
      }
    }
    for (const raw of [...parser.push(decoder.decode()), ...parser.flush()]) {
      const e = toStreamEvent(raw);
      if (e) yield e;
    }
  } finally {
    reader.releaseLock();
  }
}
