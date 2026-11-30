import type { ProviderInfo } from '../../../shared/contracts';
import type { Config } from '../config/env';
import { AppError } from '../utils/errors';
import { CATALOG, EMBEDDING_DIMENSIONS, type CatalogProvider } from './catalog';
import type { ChatModel, EmbeddingModel } from './types';
import { MockChatModel, MockEmbeddingModel } from './providers/mock';
import { OpenAIChatModel, OpenAIEmbeddingModel } from './providers/openai';
import { GeminiChatModel } from './providers/gemini';
import { AnthropicChatModel } from './providers/anthropic';
import { OpenRouterChatModel } from './providers/openrouter';

export interface ProviderFactories {
  chat(provider: CatalogProvider, modelId: string, config: Config): ChatModel;
  embedding(config: Config): EmbeddingModel;
}

export const defaultFactories: ProviderFactories = {
  chat(provider, modelId, config) {
    if (config.aiMode === 'mock') return new MockChatModel(provider.id, modelId);
    const key = config[provider.apiKeyEnv] as string;
    switch (provider.id) {
      case 'openai':
        return new OpenAIChatModel(key, modelId);
      case 'gemini':
        return new GeminiChatModel(key, modelId);
      case 'anthropic':
        return new AnthropicChatModel(key, modelId, Number(provider.options.anthropic.maxTokens));
      case 'openrouter':
        return new OpenRouterChatModel(key, modelId);
    }
  },
  embedding(config) {
    if (config.aiMode === 'mock') return new MockEmbeddingModel();
    return new OpenAIEmbeddingModel(config.openaiApiKey!, 'text-embedding-3-small', EMBEDDING_DIMENSIONS);
  },
};

export class ProviderRegistry {
  constructor(
    private config: Config,
    private factories: ProviderFactories = defaultFactories,
  ) {}

  private isAvailable(p: CatalogProvider): boolean {
    return this.config.aiMode === 'mock' || Boolean(this.config[p.apiKeyEnv]);
  }

  /** Public catalog: capability metadata + availability. Never includes keys. */
  list(): ProviderInfo[] {
    return CATALOG.map((p) => {
      const available = this.isAvailable(p);
      return {
        id: p.id,
        displayName: p.displayName,
        available,
        ...(available ? {} : { unavailableReason: `Set ${p.apiKeyEnvName} on the server to enable ${p.displayName}.` }),
        capabilities: p.capabilities,
        models: p.models,
      };
    });
  }

  getChatModel(providerId: string, modelId: string): ChatModel {
    const provider = CATALOG.find((p) => p.id === providerId);
    if (!provider || !provider.capabilities.chat) throw new AppError(400, 'UNKNOWN_PROVIDER', `Unknown chat provider "${providerId}"`);
    if (!provider.models.some((m) => m.id === modelId)) {
      throw new AppError(400, 'UNKNOWN_MODEL', `Model "${modelId}" is not supported by ${provider.displayName}`);
    }
    if (!this.isAvailable(provider)) {
      throw new AppError(503, 'PROVIDER_UNAVAILABLE', `${provider.displayName} is not configured. Set ${provider.apiKeyEnvName}.`);
    }
    return this.factories.chat(provider, modelId, this.config);
  }

  /** The single embedding model used for all knowledge bases. */
  getEmbeddingModel(): EmbeddingModel {
    if (this.config.aiMode !== 'mock' && !this.config.openaiApiKey) {
      throw new AppError(503, 'EMBEDDINGS_UNAVAILABLE', 'Embeddings require OPENAI_API_KEY to be configured on the server.');
    }
    const model = this.factories.embedding(this.config);
    if (model.dimensions !== EMBEDDING_DIMENSIONS) {
      throw new AppError(500, 'EMBEDDING_CONFIG_ERROR', `Embedding model must produce ${EMBEDDING_DIMENSIONS} dimensions`);
    }
    return model;
  }
}
