import { vi } from 'vitest';

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export function sseResponse(chunks: string[]) {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        chunks.forEach((s) => c.enqueue(enc.encode(s)));
        c.close();
      },
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
  );
}

type Handler = (url: string, init: RequestInit) => Response | Promise<Response> | undefined;

/** Stub global fetch with a list of handlers; the first that returns a response wins. */
export function stubFetch(...handlers: Handler[]) {
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    for (const h of handlers) {
      const r = await h(url, init);
      if (r) return r;
    }
    return json({ error: { code: 'NOT_FOUND', message: `unmocked ${init.method ?? 'GET'} ${url}` } }, 404);
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}
