import { describe, expect, it } from 'vitest';
import { ProviderRegistry } from '../../src/ai/registry';
import { ConfigError, loadConfig } from '../../src/config/env';

const base = {
  NODE_ENV: 'test',
  JWT_ACCESS_SECRET: 'access-secret-0123456789',
  JWT_REFRESH_SECRET: 'refresh-secret-0123456789',
};

describe('provider registry', () => {
  it('marks providers without API keys as unavailable with a configuration message', () => {
    const reg = new ProviderRegistry(loadConfig({ ...base, OPENAI_API_KEY: 'sk-test' }));
    const list = reg.list();
    const openai = list.find((p) => p.id === 'openai')!;
    const gemini = list.find((p) => p.id === 'gemini')!;
    expect(openai.available).toBe(true);
    expect(openai.capabilities).toEqual({ chat: true, streaming: true, embedding: true });
    expect(gemini.available).toBe(false);
    expect(gemini.unavailableReason).toContain('GEMINI_API_KEY');
    expect(JSON.stringify(list)).not.toContain('sk-test');
  });

  it('exposes Anthropic as chat-only', () => {
    const a = new ProviderRegistry(loadConfig({ ...base, ANTHROPIC_API_KEY: 'k' })).list().find((p) => p.id === 'anthropic')!;
    expect(a.available).toBe(true);
    expect(a.capabilities.embedding).toBe(false);
  });

  it('exposes OpenRouter as chat-only and resolves it when keyed', () => {
    const reg = new ProviderRegistry(loadConfig({ ...base, OPENROUTER_API_KEY: 'k' }));
    const o = reg.list().find((p) => p.id === 'openrouter')!;
    expect(o.available).toBe(true);
    expect(o.capabilities.embedding).toBe(false);
    expect(reg.getChatModel('openrouter', 'openai/gpt-4o-mini').providerId).toBe('openrouter');
  });

  it('rejects unknown models and unavailable providers', () => {
    const reg = new ProviderRegistry(loadConfig({ ...base }));
    expect(() => reg.getChatModel('nope', 'x')).toThrow(/Unknown chat provider/);
    expect(() => reg.getChatModel('openai', 'nope')).toThrow(/not supported/);
    expect(() => reg.getChatModel('openai', 'gpt-4o-mini')).toThrow(/OPENAI_API_KEY/);
    expect(() => reg.getEmbeddingModel()).toThrow(/OPENAI_API_KEY/);
  });

  it('resolves chat and 1536-d embedding models in mock mode', () => {
    const reg = new ProviderRegistry(loadConfig({ ...base, AI_MODE: 'mock' }));
    expect(reg.list().every((p) => p.available)).toBe(true);
    expect(reg.getChatModel('gemini', 'gemini-3.8-flash').providerId).toBe('gemini');
    expect(reg.getEmbeddingModel().dimensions).toBe(1536);
  });
});

describe('config', () => {
  it('fails at startup when AI_MODE=mock in production', () => {
    expect(() =>
      loadConfig({ ...base, NODE_ENV: 'production', AI_MODE: 'mock', MONGODB_URI: 'mongodb://x', JWT_ACCESS_SECRET: 'a'.repeat(40), JWT_REFRESH_SECRET: 'b'.repeat(40) }),
    ).toThrow(ConfigError);
  });
  it('requires strong distinct secrets and parses TTLs', () => {
    expect(() => loadConfig({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(/at least/);
    const c = loadConfig({ ...base });
    expect(c.accessTtlSec).toBe(900);
    expect(c.refreshTtlSec).toBe(7 * 86400);
    expect(c.cookieSecure).toBe(false);
    expect(loadConfig({ ...base, NODE_ENV: 'production', MONGODB_URI: 'mongodb://x', JWT_ACCESS_SECRET: 'a'.repeat(40), JWT_REFRESH_SECRET: 'b'.repeat(40) }).cookieSecure).toBe(true);
  });
});
