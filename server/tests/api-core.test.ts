import mongoose from 'mongoose';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, createServices } from '../src/app';
import { DocumentChunk, DocumentModel, RefreshSession } from '../src/models';
import { ORIGIN, hdr, parseCookies, registerUser, startDb, stopDb, testConfig, waitFor } from './helpers';

let mongo: MongoMemoryServer;
const cfg = testConfig();
const services = createServices(cfg);
const app = createApp(cfg, services);

beforeAll(async () => {
  mongo = await startDb();
});
afterAll(async () => {
  await stopDb(mongo);
});

const DOC = 'The capital of Atlantis is Poseidonia, a city of silver towers.';

describe('auth', () => {
  it('registers, sets hardened cookies and returns the current user', async () => {
    const u = await registerUser(app);
    expect(u.res.status).toBe(201);
    expect(u.res.body.user.email).toBe(u.email);
    expect(JSON.stringify(u.res.body)).not.toMatch(/passwordHash/);

    const set = (u.res.headers['set-cookie'] as unknown as string[]).join('\n');
    expect(set).toMatch(/access_token=[^;]+;[^\n]*Path=\/;[^\n]*HttpOnly; SameSite=Lax/);
    expect(set).toMatch(/refresh_token=[^;]+;[^\n]*Path=\/api\/v1\/auth;[^\n]*HttpOnly; SameSite=Lax/);
    expect(set).toMatch(/csrf_token=[^;]+;[^\n]*Path=\/;/);
    expect(set.split('\n').find((c) => c.startsWith('csrf_token'))).not.toMatch(/HttpOnly/);
    expect(set).not.toMatch(/Secure/);

    const me = await u.agent.get('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(u.email);
  });

  it('validates input and rejects duplicates and bad credentials', async () => {
    const bad = await request(app).post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: 'nope', password: 'x', name: '' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');

    const u = await registerUser(app);
    const dup = await request(app).post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: u.email, password: 'password123', name: 'x' });
    expect(dup.status).toBe(409);

    const wrong = await request(app).post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: u.email, password: 'wrong-password' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');

    const ok = await request(app).post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: u.email, password: u.password });
    expect(ok.status).toBe(200);
  });

  it('stores argon2id hashes and only hashes of refresh tokens', async () => {
    const u = await registerUser(app);
    const user: any = await mongoose.connection.collection('users').findOne({ email: u.email });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    const sessions = await RefreshSession.find({ userId: user._id }).lean();
    expect(sessions).toHaveLength(1);
    expect(JSON.stringify(sessions)).not.toContain(u.refresh);
  });

  it('protects routes and enforces CSRF (origin + token) on state-changing requests', async () => {
    expect((await request(app).get('/api/v1/conversations')).status).toBe(401);
    const u = await registerUser(app);
    const noToken = await u.agent.post('/api/v1/conversations').set('Origin', ORIGIN).send({});
    expect(noToken.status).toBe(403);
    expect(noToken.body.error.code).toBe('CSRF_TOKEN');
    const badOrigin = await u.agent.post('/api/v1/conversations').set({ ...u.h, Origin: 'https://evil.example' }).send({});
    expect(badOrigin.status).toBe(403);
    expect(badOrigin.body.error.code).toBe('CSRF_ORIGIN');
    expect((await u.agent.post('/api/v1/conversations').set(u.h).send({})).status).toBe(201);
  });

  it('rotates refresh tokens and revokes the whole family on reuse', async () => {
    const u = await registerUser(app);
    const r1 = await request(app).post('/api/v1/auth/refresh').set(hdr(u.csrf)).set('Cookie', [`refresh_token=${u.refresh}`, `csrf_token=${u.csrf}`]);
    expect(r1.status).toBe(200);
    const c1 = parseCookies(r1);
    expect(c1.refresh_token).toBeTruthy();
    expect(c1.refresh_token).not.toBe(u.refresh);
    expect(c1.access_token).toBeTruthy();

    // The new token works and rotates again
    const r2 = await request(app).post('/api/v1/auth/refresh').set(hdr(c1.csrf_token)).set('Cookie', [`refresh_token=${c1.refresh_token}`, `csrf_token=${c1.csrf_token}`]);
    expect(r2.status).toBe(200);
    const c2 = parseCookies(r2);

    // Replaying the first (already used) token is detected...
    const reuse = await request(app).post('/api/v1/auth/refresh').set(hdr(u.csrf)).set('Cookie', [`refresh_token=${u.refresh}`, `csrf_token=${u.csrf}`]);
    expect(reuse.status).toBe(401);

    // ...and the entire family is revoked, including the latest valid token
    const after = await request(app).post('/api/v1/auth/refresh').set(hdr(c2.csrf_token)).set('Cookie', [`refresh_token=${c2.refresh_token}`, `csrf_token=${c2.csrf_token}`]);
    expect(after.status).toBe(401);
  });

  it('logs out: clears cookies and revokes the refresh session', async () => {
    const u = await registerUser(app);
    const out = await u.agent.post('/api/v1/auth/logout').set(u.h);
    expect(out.status).toBe(200);
    expect((out.headers['set-cookie'] as unknown as string[]).join('\n')).toMatch(/access_token=;/);
    const refresh = await request(app).post('/api/v1/auth/refresh').set(u.h).set('Cookie', [`refresh_token=${u.refresh}`, `csrf_token=${u.csrf}`]);
    expect(refresh.status).toBe(401);
    expect((await u.agent.get('/api/v1/auth/me')).status).toBe(401);
  });
});

describe('conversations', () => {
  it('supports CRUD and cursor pagination', async () => {
    const u = await registerUser(app);
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await u.agent.post('/api/v1/conversations').set(u.h).send({ title: `Chat ${i}` });
      expect(r.status).toBe(201);
      ids.push(r.body.conversation.id);
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const r: request.Response = await u.agent.get('/api/v1/conversations').query({ limit: 2, ...(cursor ? { cursor } : {}) });
      expect(r.status).toBe(200);
      seen.push(...r.body.items.map((c: any) => c.id));
      cursor = r.body.nextCursor;
      pages++;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toEqual([...ids].reverse()); // stable newest-first ordering, no dupes

    const id = ids[0];
    const renamed = await u.agent.patch(`/api/v1/conversations/${id}`).set(u.h).send({ title: 'Renamed' });
    expect(renamed.body.conversation.title).toBe('Renamed');
    expect((await u.agent.patch(`/api/v1/conversations/${id}`).set(u.h).send({ title: '' })).status).toBe(400);
    expect((await u.agent.delete(`/api/v1/conversations/${id}`).set(u.h)).status).toBe(204);
    expect((await u.agent.get(`/api/v1/conversations/${id}`)).status).toBe(404);
  });

  it("isolates users' data", async () => {
    const a = await registerUser(app);
    const b = await registerUser(app);
    const conv = (await a.agent.post('/api/v1/conversations').set(a.h).send({})).body.conversation;
    expect((await b.agent.get(`/api/v1/conversations/${conv.id}`)).status).toBe(404);
    expect((await b.agent.patch(`/api/v1/conversations/${conv.id}`).set(b.h).send({ title: 'x' })).status).toBe(404);
    expect((await b.agent.delete(`/api/v1/conversations/${conv.id}`).set(b.h)).status).toBe(404);
    expect((await b.agent.get(`/api/v1/conversations/${conv.id}/messages`)).status).toBe(404);
    expect((await b.agent.get('/api/v1/conversations')).body.items).toHaveLength(0);
    expect((await a.agent.get(`/api/v1/conversations/${conv.id}`)).status).toBe(200);
  });
});

describe('knowledge bases and documents', () => {
  it('supports CRUD, async document processing and cascading deletes', async () => {
    const u = await registerUser(app);
    const kb = (await u.agent.post('/api/v1/knowledge-bases').set(u.h).send({ name: 'Atlas KB', description: 'd' })).body.knowledgeBase;
    expect(kb.name).toBe('Atlas KB');
    expect((await u.agent.patch(`/api/v1/knowledge-bases/${kb.id}`).set(u.h).send({ name: 'Renamed KB' })).body.knowledgeBase.name).toBe('Renamed KB');

    const up = await u.agent.post(`/api/v1/knowledge-bases/${kb.id}/documents`).set(u.h).attach('files', Buffer.from(DOC), 'atlantis.txt');
    expect(up.status).toBe(202);
    expect(up.body.documents[0]).toMatchObject({ name: 'atlantis.txt', status: expect.stringMatching(/pending|processing|completed/) });
    const docId = up.body.documents[0].id;

    const done = await waitFor(async () => {
      const r = await u.agent.get(`/api/v1/knowledge-bases/${kb.id}/documents`);
      return r.body.items[0].status === 'completed' ? r.body.items[0] : false;
    });
    expect(done.chunkCount).toBeGreaterThan(0);
    const chunk: any = await DocumentChunk.findOne({ documentId: docId }).select('+embedding').lean();
    expect(chunk.embedding).toHaveLength(1536);
    expect((await u.agent.get(`/api/v1/knowledge-bases/${kb.id}`)).body.knowledgeBase.documentCount).toBe(1);

    // delete document -> chunks gone
    expect((await u.agent.delete(`/api/v1/knowledge-bases/${kb.id}/documents/${docId}`).set(u.h)).status).toBe(204);
    expect(await DocumentChunk.countDocuments({ documentId: docId })).toBe(0);

    // delete KB -> documents + chunks gone
    await u.agent.post(`/api/v1/knowledge-bases/${kb.id}/documents`).set(u.h).attach('files', Buffer.from(DOC), 'again.md');
    await services.documents.idle();
    expect(await DocumentChunk.countDocuments({ knowledgeBaseId: kb.id })).toBeGreaterThan(0);
    expect((await u.agent.delete(`/api/v1/knowledge-bases/${kb.id}`).set(u.h)).status).toBe(204);
    expect(await DocumentChunk.countDocuments({ knowledgeBaseId: kb.id })).toBe(0);
    expect(await DocumentModel.countDocuments({ knowledgeBaseId: kb.id })).toBe(0);
  });

  it('validates uploads (type, count, size, emptiness)', async () => {
    const u = await registerUser(app);
    const kb = (await u.agent.post('/api/v1/knowledge-bases').set(u.h).send({ name: 'KB' })).body.knowledgeBase;
    const url = `/api/v1/knowledge-bases/${kb.id}/documents`;

    const exe = await u.agent.post(url).set(u.h).attach('files', Buffer.from('MZ'), 'virus.exe');
    expect(exe.status).toBe(415);
    expect(exe.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');

    expect((await u.agent.post(url).set(u.h)).status).toBe(400);

    let many = u.agent.post(url).set(u.h);
    for (let i = 0; i < 11; i++) many = many.attach('files', Buffer.from('hello'), `f${i}.txt`);
    expect((await many).status).toBe(400);

    const big = await u.agent.post(url).set(u.h).attach('files', Buffer.alloc(10 * 1024 * 1024 + 1, 'a'), 'big.txt');
    expect(big.status).toBe(413);
    expect(big.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('marks unextractable documents as failed', async () => {
    const u = await registerUser(app);
    const kb = (await u.agent.post('/api/v1/knowledge-bases').set(u.h).send({ name: 'KB' })).body.knowledgeBase;
    await u.agent.post(`/api/v1/knowledge-bases/${kb.id}/documents`).set(u.h).attach('files', Buffer.from('   \n  '), 'blank.txt');
    const failed = await waitFor(async () => {
      const r = await u.agent.get(`/api/v1/knowledge-bases/${kb.id}/documents`);
      return r.body.items[0].status === 'failed' ? r.body.items[0] : false;
    });
    expect(failed.error).toMatch(/No extractable text/);
  });

  it('recovers documents interrupted by a restart', async () => {
    const u = await registerUser(app);
    const kb = (await u.agent.post('/api/v1/knowledge-bases').set(u.h).send({ name: 'KB' })).body.knowledgeBase;
    const stuck = await DocumentModel.create({ userId: new mongoose.Types.ObjectId(), knowledgeBaseId: kb.id, name: 's.txt', status: 'processing' });
    expect(await services.documents.recoverInterrupted()).toBeGreaterThanOrEqual(1);
    const doc: any = await DocumentModel.findById(stuck._id).lean();
    expect(doc.status).toBe('failed');
    expect(doc.error).toMatch(/restart/);
  });

  it("does not expose or affect another user's knowledge bases", async () => {
    const a = await registerUser(app);
    const b = await registerUser(app);
    const kb = (await a.agent.post('/api/v1/knowledge-bases').set(a.h).send({ name: 'Private' })).body.knowledgeBase;
    await a.agent.post(`/api/v1/knowledge-bases/${kb.id}/documents`).set(a.h).attach('files', Buffer.from(DOC), 'a.txt');
    await services.documents.idle();

    expect((await b.agent.get(`/api/v1/knowledge-bases/${kb.id}`)).status).toBe(404);
    expect((await b.agent.get(`/api/v1/knowledge-bases/${kb.id}/documents`)).status).toBe(404);
    expect((await b.agent.post(`/api/v1/knowledge-bases/${kb.id}/documents`).set(b.h).attach('files', Buffer.from('x'), 'x.txt')).status).toBe(404);
    expect((await b.agent.delete(`/api/v1/knowledge-bases/${kb.id}`).set(b.h)).status).toBe(404);
    expect((await b.agent.get('/api/v1/knowledge-bases')).body.items).toHaveLength(0);
    expect((await a.agent.get(`/api/v1/knowledge-bases/${kb.id}`)).body.knowledgeBase.documentCount).toBe(1);
  });
});

describe('api conventions', () => {
  it('returns the JSON error envelope for unknown API routes and 404 ids', async () => {
    const r = await request(app).get('/api/v1/nope');
    expect(r.status).toBe(404);
    expect(r.body).toEqual({ error: { code: 'NOT_FOUND', message: expect.any(String) } });
    const u = await registerUser(app);
    expect((await u.agent.get('/api/v1/conversations/not-an-id')).status).toBe(404);
  });

  it('serves a health check', async () => {
    expect((await request(app).get('/api/v1/health')).body).toEqual({ status: 'ok' });
  });
});
