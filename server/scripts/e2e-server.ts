// Test server for Playwright: isolated in-memory MongoDB + mock AI, serves client/dist same-origin.
import { MongoMemoryServer } from 'mongodb-memory-server';
import { loadConfig } from '../src/config/env';
import { startServer } from '../src/server';

const port = process.env.E2E_PORT ?? '3100';
const mongo = await MongoMemoryServer.create();

const cfg = loadConfig({
  NODE_ENV: 'test',
  AI_MODE: 'mock',
  PORT: port,
  MONGODB_URI: mongo.getUri('e2e'),
  CLIENT_ORIGIN: `http://localhost:${port}`,
  JWT_ACCESS_SECRET: 'e2e-access-secret-0123456789abcdef',
  JWT_REFRESH_SECRET: 'e2e-refresh-secret-0123456789abcdef',
  RAG_MIN_SCORE: '0.2',
  AUTH_RATE_LIMIT_MAX: '1000',
} as NodeJS.ProcessEnv);

const running = await startServer(cfg);
const stop = async () => {
  await running.close();
  await mongo.stop();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
