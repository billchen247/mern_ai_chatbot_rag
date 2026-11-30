import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import type { Express } from 'express';
import { loadConfig } from '../src/config/env';

export const ORIGIN = 'http://localhost:5173';

export function testConfig(over: Record<string, string> = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    AI_MODE: 'mock',
    CLIENT_ORIGIN: ORIGIN,
    JWT_ACCESS_SECRET: 'test-access-secret-0123456789',
    JWT_REFRESH_SECRET: 'test-refresh-secret-0123456789',
    RAG_MIN_SCORE: '0.2',
    AUTH_RATE_LIMIT_MAX: '1000',
    ...over,
  } as NodeJS.ProcessEnv);
}

export async function startDb() {
  const mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri('test'));
  return mongo;
}
export async function stopDb(mongo: MongoMemoryServer) {
  await mongoose.disconnect();
  await mongo.stop();
}

export function parseCookies(res: request.Response): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of (res.headers['set-cookie'] as unknown as string[] | undefined) ?? []) {
    const [pair] = c.split(';');
    const i = pair.indexOf('=');
    out[pair.slice(0, i)] = pair.slice(i + 1);
  }
  return out;
}

export const hdr = (csrf: string) => ({ Origin: ORIGIN, 'X-CSRF-Token': csrf });

let counter = 0;
export async function registerUser(app: Express, email = `user${++counter}-${Date.now()}@example.com`, password = 'password123') {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email, password, name: 'Test User' });
  const cookies = parseCookies(res);
  return { agent, res, email, password, csrf: cookies.csrf_token, refresh: cookies.refresh_token, h: hdr(cookies.csrf_token) };
}

export type SseEvent = { event: string; data: any };
export function parseSse(raw: string): SseEvent[] {
  return raw
    .split('\n\n')
    .filter((b) => b.trim())
    .map((block) => {
      const event = block.match(/^event: (.*)$/m)?.[1] ?? 'message';
      const data = block.match(/^data: (.*)$/m)?.[1] ?? 'null';
      return { event, data: JSON.parse(data) };
    });
}

/** Collect a text/event-stream response body as a string. */
export const sseBody = (res: any, cb: (err: Error | null, body?: string) => void) => {
  let data = '';
  res.setEncoding('utf8');
  res.on('data', (c: string) => (data += c));
  res.on('end', () => cb(null, data));
};

export async function waitFor<T>(fn: () => Promise<T | undefined | false>, timeoutMs = 10_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
}
