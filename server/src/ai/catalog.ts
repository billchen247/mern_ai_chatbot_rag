// Static provider/model catalog. The frontend never hardcodes this; it reads GET /api/v1/models.

export const EMBEDDING_DIMENSIONS = 1536;

export interface CatalogProvider {
  id: 'openai' | 'gemini' | 'anthropic' | 'openrouter';
  displayName: string;
  apiKeyEnv: 'openaiApiKey' | 'geminiApiKey' | 'anthropicApiKey' | 'openrouterApiKey';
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
    capabilities: {
      chat: true,
      streaming: true,
      embedding: false,
    },
    models: [
      {
        id: 'auto',
        displayName: 'Auto (Recommended)',
      },
      {
        id: 'gemini-4-neon',
        displayName: 'Gemini 4 Neon',
      },
      {
        id: 'gemini-4-hydrogen',
        displayName: 'Gemini 4 Hydrogen',
      },
      {
        id: 'gemini-4-carbon',
        displayName: 'Gemini 4 Carbon',
      },
      {
        id: 'gemini-4-argon',
        displayName: 'Gemini 4 Argon',
      },
      {
        id: 'gemini-3.8-flash',
        displayName: 'Gemini 3.8 Flash',
      },
      {
        id: 'gemini-3.5-flash-lite',
        displayName: 'Gemini 3.5 Flash-Lite',
      },
      {
        id: 'gemini-3.1-pro-preview',
        displayName: 'Gemini 3.1 Pro (Preview)',
      },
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
  {
    id: 'openrouter',
    displayName: 'OpenRouter',
    apiKeyEnv: 'openrouterApiKey',
    apiKeyEnvName: 'OPENROUTER_API_KEY',
    capabilities: { chat: true, streaming: true, embedding: false },
    models: [
      { id: 'openai/gpt-4o-mini', displayName: 'GPT-4o mini (OpenRouter)' },
      { id: 'anthropic/claude-sonnet-5-5', displayName: 'Claude Sonnet 5.5 (OpenRouter)' },
      { id: 'google/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash (OpenRouter)' },
      // Free models — https://openrouter.ai/collections/free-models
      { id: 'nvidia/nemotron-3-ultra-550b-a55b:free', displayName: 'Nemotron 3 Ultra (free)' },
      { id: 'baidu/ernie-5.5-flash-preview:free', displayName: 'ERNIE-5.5-Flash-Preview (free)' },
      { id: 'nvidia/nemotron-3.5-super-vl:free', displayName: 'Nemotron 3.5 Super VL (free)' },
      { id: 'perplexity/pplx-decider-v1.3:free', displayName: 'Decider V1.3 (free)' },
      { id: 'particle-ai/particle-1:free', displayName: 'Particle-1 (free)' },
      { id: 'nvidia/nemotron-3.5-lightning:free', displayName: 'Nemotron 3.5 Lightning (free)' },
      { id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', displayName: 'Nemotron 3 Nano Omni (free)' },
      { id: 'recursive/flint-v1.0:free', displayName: 'Flint (free)' },
      { id: 'liquid/lfm-3-1.7b:free', displayName: 'LFM3-1.7B (free)' },
      { id: 'perplexity/pplx-decider-flash-v1.3:free', displayName: 'Decider Flash V1.3 (free)' },
      { id: 'google/gemma-4-26b-a4b-it:free', displayName: 'Gemma 4 26B A4B (free)' },
      { id: 'google/gemma-4-31b-it:free', displayName: 'Gemma 4 31B (free)' },
    ],
    options: { openrouter: {} },
  },
];
