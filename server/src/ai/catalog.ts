// Static provider/model catalog. The frontend never hardcodes this; it reads GET /api/v1/models.

export const EMBEDDING_DIMENSIONS = 1536;

export interface CatalogProvider {
  id: 'openai' | 'gemini' | 'anthropic';
  displayName: string;
  apiKeyEnv: 'openaiApiKey' | 'geminiApiKey' | 'anthropicApiKey';
  apiKeyEnvName: string;
  capabilities: { chat: boolean; streaming: boolean; embedding: boolean };
  models: { id: string; displayName: string }[];
  /** Provider-specific options, namespaced by provider id. */
  options: Record<string, Record<string, unknown>>;
}

export const CATALOG: CatalogProvider[] = [
  {
    id: 'openai',
    displayName: 'OpenAI',
    apiKeyEnv: 'openaiApiKey',
    apiKeyEnvName: 'OPENAI_API_KEY',
    capabilities: { chat: true, streaming: true, embedding: true },
    models: [
      { id: 'gpt-4o-mini', displayName: 'GPT-4o mini' },
      { id: 'gpt-4o', displayName: 'GPT-4o' },
    ],
    options: { openai: { embeddingModel: 'text-embedding-3-small', embeddingDimensions: EMBEDDING_DIMENSIONS } },
  },
  {
    id: 'gemini',
    displayName: 'Google Gemini',
    apiKeyEnv: 'geminiApiKey',
    apiKeyEnvName: 'GEMINI_API_KEY',
    capabilities: { chat: true, streaming: true, embedding: false },
    models: [
      { id: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash' },
      { id: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro' },
    ],
    options: { gemini: {} },
  },
  {
    id: 'anthropic',
    displayName: 'Anthropic Claude',
    apiKeyEnv: 'anthropicApiKey',
    apiKeyEnvName: 'ANTHROPIC_API_KEY',
    capabilities: { chat: true, streaming: true, embedding: false },
    models: [
      { id: 'claude-sonnet-5-5', displayName: 'Claude Sonnet 5.5' },
      { id: 'claude-haiku-5-5', displayName: 'Claude Haiku 5.5' },
    ],
    options: { anthropic: { maxTokens: 4096 } },
  },
];
