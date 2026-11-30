import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MockChatModel } from '../src/ai/providers/mock';
import { ProviderRegistry, defaultFactories } from '../src/ai/registry';
import type { ChatRequest } from '../src/ai/types';
import { createApp, createServices } from '../src/app';
import { Message } from '../src/models';
import { NO_CONTEXT_MESSAGE } from '../src/rag/prompt';
import { ORIGIN, parseSse, registerUser, sseBody, startDb, stopDb, testConfig, waitFor } from './helpers';

let mongo: MongoMemoryServer;
const cfg = testConfig();
const captured: ChatRequest[] = [];
const registry = new ProviderRegistry(cfg, {
  ...defaultFactories,
  chat: (provider, modelId) => {
    const inner = new MockChatModel(provider.id, modelId);
    return { providerId: provider.id, modelId, stream: (req) => (captured.push(req), inner.stream(req)) };
  },
});
const services = createServices(cfg, { registry });
const app = createApp(cfg, services);

beforeAll(async () => {
  mongo = await startDb();
});
afterAll(async () => {
  await stopDb(mongo);
});

type User = Awaited<ReturnType<typeof registerUser>>;

async function newConversation(u: User) {
  return (await u.agent.post('/api/v1/conversations').set(u.h).send({})).body.conversation.id as string;
}

async function send(u: User, conversationId: string, body: Record<string, unknown>) {
  const res = await u.agent
    .post(`/api/v1/conversations/${conversationId}/messages`)
    .set(u.h)
    .buffer(true)
    .parse(sseBody)
    .send({ providerId: 'openai', modelId: 'gpt-4o-mini', mode: 'general', ...body });
  return { res, events: res.status === 200 ? parseSse(res.body as string) : [] };
}

async function knowledgeBaseWith(u: User, text: string) {
  const kb = (await u.agent.post('/api/v1/knowledge-bases').set(u.h).send({ name: 'KB' })).body.knowledgeBase;
  await u.agent.post(`/api/v1/knowledge-bases/${kb.id}/documents`).set(u.h).attach('files', Buffer.from(text), 'atlantis.txt');
  await services.documents.idle();
  return kb.id as string;
}

const DOC = 'The capital of Atlantis is Poseidonia, a city of silver towers.';

describe('model catalog', () => {
  it('lists providers with capabilities and never exposes keys', async () => {
    const u = await registerUser(app);
    const r = await u.agent.get('/api/v1/models');
    expect(r.status).toBe(200);
    const ids = r.body.providers.map((p: any) => p.id);
    expect(ids).toEqual(expect.arrayContaining(['openai', 'gemini', 'anthropic', 'openrouter']));
    expect(r.body.providers[0]).toMatchObject({ available: true, capabilities: { chat: true, streaming: true } });
  });

  it('reports unconfigured providers as unavailable and refuses to chat with them', async () => {
    const liveCfg = testConfig({ AI_MODE: 'live', OPENAI_API_KEY: 'sk-secret-test-key' });
    const liveApp = createApp(liveCfg);
    const u = await registerUser(liveApp);
    const models = (await u.agent.get('/api/v1/models')).body.providers;
    expect(models.find((p: any) => p.id === 'openai').available).toBe(true);
    const gemini = models.find((p: any) => p.id === 'gemini');
    expect(gemini.available).toBe(false);
    expect(gemini.unavailableReason).toMatch(/GEMINI_API_KEY/);
    expect(JSON.stringify(models)).not.toContain('sk-secret-test-key');

    const conv = (await u.agent.post('/api/v1/conversations').set(u.h).send({})).body.conversation.id;
    const r = await u.agent.post(`/api/v1/conversations/${conv}/messages`).set(u.h).send({ content: 'hi', providerId: 'gemini', modelId: 'gemini-3.8-flash', mode: 'general' });
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe('PROVIDER_UNAVAILABLE');
  });
});

describe('general chat streaming', () => {
  it('streams delta events then done, and persists both messages', async () => {
    const u = await registerUser(app);
    const conv = await newConversation(u);
    const { res, events } = await send(u, conv, { content: 'Hello there' });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/event-stream/);

    const names = events.map((e) => e.event);
    expect(new Set(names)).toEqual(new Set(['delta', 'done']));
    expect(names[names.length - 1]).toBe('done');
    const text = events.filter((e) => e.event === 'delta').map((e) => e.data.text).join('');
    expect(text).toContain('Hello there');
    const done = events[events.length - 1].data;
    expect(done.content).toBe(text);
    expect(done.sources).toEqual([]);

    const msgs = (await u.agent.get(`/api/v1/conversations/${conv}/messages`)).body;
    expect(msgs.items.map((m: any) => [m.role, m.status])).toEqual([['user', 'complete'], ['assistant', 'complete']]);
    expect(msgs.items[0]).toMatchObject({ mode: 'general', providerId: 'openai', modelId: 'gpt-4o-mini', knowledgeBaseId: null });
    expect(msgs.items[1].id).toBe(done.messageId);
    // Conversation auto-titled from first message
    expect((await u.agent.get(`/api/v1/conversations/${conv}`)).body.conversation.title).toBe('Hello there');
  });

  it('validates the request body before streaming', async () => {
    const u = await registerUser(app);
    const conv = await newConversation(u);
    const empty = await send(u, conv, { content: '   ' });
    expect(empty.res.status).toBe(400);
    const noKb = await u.agent.post(`/api/v1/conversations/${conv}/messages`).set(u.h).send({ content: 'x', providerId: 'openai', modelId: 'gpt-4o-mini', mode: 'knowledge' });
    expect(noKb.status).toBe(400);
    expect(noKb.body.error.code).toBe('VALIDATION_ERROR');
    const badModel = await u.agent.post(`/api/v1/conversations/${conv}/messages`).set(u.h).send({ content: 'x', providerId: 'openai', modelId: 'gpt-0', mode: 'general' });
    expect(badModel.status).toBe(400);
    expect(badModel.body.error.code).toBe('UNKNOWN_MODEL');
  });

  it('requires CSRF protection and ownership on the streaming endpoint', async () => {
    const a = await registerUser(app);
    const b = await registerUser(app);
    const conv = await newConversation(a);
    const body = { content: 'hi', providerId: 'openai', modelId: 'gpt-4o-mini', mode: 'general' };
    expect((await a.agent.post(`/api/v1/conversations/${conv}/messages`).set('Origin', ORIGIN).send(body)).status).toBe(403);
    expect((await b.agent.post(`/api/v1/conversations/${conv}/messages`).set(b.h).send(body)).status).toBe(404);
    expect((await request(app).post(`/api/v1/conversations/${conv}/messages`).set('Origin', ORIGIN).send(body)).status).toBe(403);
  });

  it('includes only the latest 10 previous messages as context', async () => {
    const u = await registerUser(app);
    const conv = await newConversation(u);
    for (let i = 1; i <= 7; i++) await send(u, conv, { content: `question ${i}` }); // 14 stored messages
    captured.length = 0;
    await send(u, conv, { content: 'final question' });
    const req = captured[0];
    expect(req.messages).toHaveLength(11); // 10 history + current
    expect(req.messages[10]).toEqual({ role: 'user', content: 'final question' });
    expect(req.messages[0].content).toBe('question 3'); // oldest 4 truncated
    expect(req.messages.filter((m) => m.content === 'final question')).toHaveLength(1); // current not duplicated
    expect(req.system).not.toContain('question'); // system prompt kept separate from history
  });

  it('emits a safe error event and persists the failure', async () => {
    const u = await registerUser(app);
    const conv = await newConversation(u);
    const { res, events } = await send(u, conv, { content: 'trigger __error__' });
    expect(res.status).toBe(200);
    const err = events.find((e) => e.event === 'error')!;
    expect(err.data.code).toBe('PROVIDER_ERROR');
    expect(JSON.stringify(err)).not.toMatch(/mock provider failure|stack|at /);
    expect(events.some((e) => e.event === 'done')).toBe(false);
    const msgs = (await u.agent.get(`/api/v1/conversations/${conv}/messages`)).body.items;
    expect(msgs[1].status).toBe('error');
  });

  it('saves partial content when the client aborts mid-stream', async () => {
    const u = await registerUser(app);
    const conv = await newConversation(u);
    const server = http.createServer(app).listen(0);
    try {
      const port = (server.address() as AddressInfo).port;
      const cookie = (u.res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
      const payload = JSON.stringify({ content: '__slow__ please', providerId: 'openai', modelId: 'gpt-4o-mini', mode: 'general' });
      await new Promise<void>((resolve, reject) => {
        const req = http.request(
          { port, method: 'POST', path: `/api/v1/conversations/${conv}/messages`, headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: ORIGIN, 'X-CSRF-Token': u.csrf } },
          (res) => {
            let got = '';
            res.on('data', (c) => {
              got += c;
              if ((got.match(/event: delta/g) ?? []).length >= 3) {
                req.destroy(); // client disconnect
                resolve();
              }
            });
          },
        );
        req.on('error', () => undefined);
        req.on('close', () => resolve());
        req.setTimeout(10_000, () => reject(new Error('timeout')));
        req.end(payload);
      });
      const partial: any = await waitFor(async () => {
        const m: any = await Message.findOne({ role: 'assistant', conversationId: conv }).lean();
        return m && m.status === 'partial' ? m : false;
      });
      expect(partial.content.length).toBeGreaterThan(0);
      expect(partial.content.length).toBeLessThan(200 * 8); // generation stopped early
    } finally {
      server.close();
    }
  });
});

describe('knowledge-base chat (RAG)', () => {
  it('retrieves, answers with validated citations and persists source metadata', async () => {
    const u = await registerUser(app);
    const kbId = await knowledgeBaseWith(u, DOC);
    const conv = await newConversation(u);
    const { events } = await send(u, conv, { content: 'What is the capital of Atlantis?', mode: 'knowledge', knowledgeBaseId: kbId, providerId: 'gemini', modelId: 'gemini-3.8-flash' });

    const done = events.find((e) => e.event === 'done')!.data;
    expect(done.content).toContain('[S1]');
    expect(done.sources).toHaveLength(1);
    expect(done.sources[0]).toMatchObject({ sourceId: 'S1', documentName: 'atlantis.txt', page: null });
    expect(done.sources[0].documentId).toBeTruthy();
    expect(done.sources[0].chunkId).toBeTruthy();
    expect(done.sources[0].content).toContain('Poseidonia');
    expect(done.sources[0].score).toBeGreaterThanOrEqual(0.2);

    // The RAG prompt was passed to the model separately from the question
    const sys = captured[captured.length - 1].system;
    expect(sys).toContain('<source id="S1"');
    expect(captured[captured.length - 1].messages.at(-1)?.content).toBe('What is the capital of Atlantis?');

    // Citations survive in history, with per-message mode / KB metadata
    const items = (await u.agent.get(`/api/v1/conversations/${conv}/messages`)).body.items;
    expect(items[0]).toMatchObject({ mode: 'knowledge', knowledgeBaseId: kbId });
    expect(items[1].sources).toHaveLength(1);
    expect(items[1].sources[0].content).toContain('Poseidonia');
  });

  it('strips fabricated citations and returns only validated sources', async () => {
    const u = await registerUser(app);
    const kbId = await knowledgeBaseWith(u, DOC);
    const conv = await newConversation(u);
    const { events } = await send(u, conv, { content: 'capital of Atlantis __invalid_cite__', mode: 'knowledge', knowledgeBaseId: kbId });
    const streamed = events.filter((e) => e.event === 'delta').map((e) => e.data.text).join('');
    expect(streamed).toContain('[S99]'); // raw stream is unvalidated...
    const done = events.find((e) => e.event === 'done')!.data;
    expect(done.content).not.toContain('[S99]'); // ...the final answer is not
    expect(done.sources.map((s: any) => s.sourceId)).toEqual(['S1']);
    const stored = (await u.agent.get(`/api/v1/conversations/${conv}/messages`)).body.items[1];
    expect(stored.content).not.toContain('[S99]');
  });

  it('declines without citations when nothing relevant is retrieved', async () => {
    const u = await registerUser(app);
    const kbId = await knowledgeBaseWith(u, DOC);
    const conv = await newConversation(u);
    captured.length = 0;
    const { events } = await send(u, conv, { content: 'How do I bake sourdough bread?', mode: 'knowledge', knowledgeBaseId: kbId });
    const done = events.find((e) => e.event === 'done')!.data;
    expect(done.content).toBe(NO_CONTEXT_MESSAGE);
    expect(done.sources).toEqual([]);
    expect(captured).toHaveLength(0); // LLM never called, nothing claimed as grounded
  });

  it("rejects another user's knowledge base and isolates retrieval", async () => {
    const a = await registerUser(app);
    const b = await registerUser(app);
    const kbId = await knowledgeBaseWith(a, DOC);
    const conv = await newConversation(b);
    const r = await send(b, conv, { content: 'capital of Atlantis', mode: 'knowledge', knowledgeBaseId: kbId });
    expect(r.res.status).toBe(404);
  });
});
