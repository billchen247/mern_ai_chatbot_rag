import { AppError } from '../utils/errors';
import { CATALOG, EMBEDDING_DIMENSIONS } from './catalog';
import { MockChatModel, MockEmbeddingModel } from './providers/mock';
import { OpenAIChatModel, OpenAIEmbeddingModel } from './providers/openai';
import { GeminiChatModel } from './providers/gemini';
import { AnthropicChatModel } from './providers/anthropic';
export const defaultFactories = {
    chat(provider, modelId, config) {
        if (config.aiMode === 'mock')
            return new MockChatModel(provider.id, modelId);
        const key = config[provider.apiKeyEnv];
        switch (provider.id) {
            case 'openai':
                return new OpenAIChatModel(key, modelId);
            case 'gemini':
                return new GeminiChatModel(key, modelId);
            case 'anthropic':
                return new AnthropicChatModel(key, modelId, Number(provider.options.anthropic.maxTokens));
        }
    },
    embedding(config) {
        if (config.aiMode === 'mock')
            return new MockEmbeddingModel();
        return new OpenAIEmbeddingModel(config.openaiApiKey, 'text-embedding-3-small', EMBEDDING_DIMENSIONS);
    },
};
export class ProviderRegistry {
    config;
    factories;
    constructor(config, factories = defaultFactories) {
        this.config = config;
        this.factories = factories;
    }
    isAvailable(p) {
        return this.config.aiMode === 'mock' || Boolean(this.config[p.apiKeyEnv]);
    }
    /** Public catalog: capability metadata + availability. Never includes keys. */
    list() {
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
    getChatModel(providerId, modelId) {
        const provider = CATALOG.find((p) => p.id === providerId);
        if (!provider || !provider.capabilities.chat)
            throw new AppError(400, 'UNKNOWN_PROVIDER', `Unknown chat provider "${providerId}"`);
        if (!provider.models.some((m) => m.id === modelId)) {
            throw new AppError(400, 'UNKNOWN_MODEL', `Model "${modelId}" is not supported by ${provider.displayName}`);
        }
        if (!this.isAvailable(provider)) {
            throw new AppError(503, 'PROVIDER_UNAVAILABLE', `${provider.displayName} is not configured. Set ${provider.apiKeyEnvName}.`);
        }
        return this.factories.chat(provider, modelId, this.config);
    }
    /** The single embedding model used for all knowledge bases. */
    getEmbeddingModel() {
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
