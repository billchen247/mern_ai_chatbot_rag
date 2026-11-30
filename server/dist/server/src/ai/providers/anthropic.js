import Anthropic from '@anthropic-ai/sdk';
/** Chat only — Anthropic has no embeddings API, none is implemented. */
export class AnthropicChatModel {
    modelId;
    maxTokens;
    providerId = 'anthropic';
    client;
    constructor(apiKey, modelId, maxTokens) {
        this.modelId = modelId;
        this.maxTokens = maxTokens;
        this.client = new Anthropic({ apiKey });
    }
    async *stream(req) {
        const stream = await this.client.messages.create({
            model: this.modelId,
            max_tokens: this.maxTokens,
            system: req.system,
            messages: req.messages,
            stream: true,
        }, { signal: req.signal });
        for await (const event of stream) {
            if (event.type === 'content_block_delta' && event.delta.type === 'text_delta')
                yield event.delta.text;
        }
    }
}
