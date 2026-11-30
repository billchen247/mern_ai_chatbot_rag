import path from 'node:path';
import { fileURLToPath } from 'node:url';

export class ConfigError extends Error {}

export interface Config {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  mongodbUri: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  accessTtlSec: number;
  refreshTtlSec: number;
  aiMode: 'live' | 'mock';
  openaiApiKey?: string;
  geminiApiKey?: string;
  anthropicApiKey?: string;
  openrouterApiKey?: string;
  trustedOrigins: string[];
  cookieSecure: boolean;
  rateLimitMax: number;
  ragMinScore: number;
  vectorSearch: 'atlas' | 'local';
  staticDir: string;
}

export function parseDuration(value: string): number {
  const m = value.trim().match(/^(\d+)\s*([smhd]?)$/);
  if (!m) throw new ConfigError(`Invalid duration "${value}" (use e.g. 15m, 7d, 3600s)`);
  const n = Number(m[1]);
  const mult = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[m[2] as '' | 's' | 'm' | 'h' | 'd'];
  return n * mult;
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nodeEnv = (env.NODE_ENV ?? 'development') as Config['nodeEnv'];
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    throw new ConfigError(`NODE_ENV must be development, test or production (got "${nodeEnv}")`);
  }
  const aiMode = (env.AI_MODE ?? 'live') as Config['aiMode'];
  if (!['live', 'mock'].includes(aiMode)) throw new ConfigError('AI_MODE must be "live" or "mock"');
  if (aiMode === 'mock' && nodeEnv === 'production') {
    throw new ConfigError('AI_MODE=mock is not allowed when NODE_ENV=production. Configure real provider API keys.');
  }
  const prod = nodeEnv === 'production';
  const minSecret = prod ? 32 : 16;
  const need = (name: string): string => {
    const v = env[name];
    if (!v) throw new ConfigError(`Missing required environment variable ${name}`);
    return v;
  };
  const jwtAccessSecret = need('JWT_ACCESS_SECRET');
  const jwtRefreshSecret = need('JWT_REFRESH_SECRET');
  if (jwtAccessSecret.length < minSecret || jwtRefreshSecret.length < minSecret) {
    throw new ConfigError(`JWT secrets must be at least ${minSecret} characters`);
  }
  if (jwtAccessSecret === jwtRefreshSecret) throw new ConfigError('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ');
  const mongodbUri = prod ? need('MONGODB_URI') : (env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/mern_ai_chatbot');

  const port = Number(env.PORT ?? 3000);
  const ragMinScore = Number(env.RAG_MIN_SCORE ?? 0.35);
  if (!Number.isFinite(port) || !Number.isFinite(ragMinScore)) throw new ConfigError('PORT / RAG_MIN_SCORE must be numbers');
  const vectorSearch = (env.VECTOR_SEARCH ?? (prod ? 'atlas' : 'local')) as Config['vectorSearch'];
  if (!['atlas', 'local'].includes(vectorSearch)) throw new ConfigError('VECTOR_SEARCH must be "atlas" or "local"');

  return {
    nodeEnv,
    port,
    mongodbUri,
    jwtAccessSecret,
    jwtRefreshSecret,
    accessTtlSec: parseDuration(env.ACCESS_TOKEN_TTL ?? env.ACCESS_TOKEN_EXPIRES_IN ?? '15m'),
    refreshTtlSec: parseDuration(env.REFRESH_TOKEN_TTL ?? env.REFRESH_TOKEN_EXPIRES_IN ?? '7d'),
    aiMode,
    openaiApiKey: env.OPENAI_API_KEY || undefined,
    geminiApiKey: env.GEMINI_API_KEY || undefined,
    anthropicApiKey: env.ANTHROPIC_API_KEY || undefined,
    openrouterApiKey: env.OPENROUTER_API_KEY || undefined,
    trustedOrigins: (env.CLIENT_ORIGIN ?? 'http://localhost:5173')
      .split(',')
      .map((s) => s.trim().replace(/\/$/, ''))
      .filter(Boolean),
    cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : prod,
    rateLimitMax: Number(env.AUTH_RATE_LIMIT_MAX ?? 20),
    ragMinScore,
    vectorSearch,
    staticDir: env.STATIC_DIR ? path.resolve(env.STATIC_DIR) : path.join(rootDir, 'client/dist'),
  };
}
