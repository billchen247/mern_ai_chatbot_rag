import { describe, expect, it } from 'vitest';
import { SseParser, readStreamEvents } from '../src/api/sse';
import { sseResponse } from './helpers';

describe('SseParser', () => {
  it('handles events split across chunks and multiple events per chunk', () => {
    const p = new SseParser();
    expect(p.push('event: delta\nda')).toEqual([]);
    expect(p.push('ta: {"text":"Hel"}\n\nevent: delta\ndata: {"text":"lo"}\n\n')).toEqual([
      { event: 'delta', data: '{"text":"Hel"}' },
      { event: 'delta', data: '{"text":"lo"}' },
    ]);
  });
  it('supports CRLF, comments, multi-line data and trailing flush', () => {
    const p = new SseParser();
    expect(p.push(': ping\r\n\r\nevent: done\r\ndata: a\r\ndata: b\r\n\r\n')).toEqual([{ event: 'done', data: 'a\nb' }]);
    p.push('event: error\ndata: {}');
    expect(p.flush()).toEqual([{ event: 'error', data: '{}' }]);
  });
});

describe('readStreamEvents', () => {
  it('yields typed events and ignores unknown ones', async () => {
    const res = sseResponse(['event: delta\ndata: {"text":"a"}\n\nevent: weird\ndata: 1\n\nevent: do', 'ne\ndata: {"messageId":"m","content":"a","sources":[]}\n\n']);
    const out = [];
    for await (const e of readStreamEvents(res.body!)) out.push(e.event);
    expect(out).toEqual(['delta', 'done']);
  });
});
