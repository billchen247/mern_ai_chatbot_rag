import OpenAI from 'openai';
export class OpenAIChatModel {
    modelId;
    providerId = 'openai';
    client;
    constructor(apiKey, modelId) {
        this.modelId = modelId;
        this.client = new OpenAI({ apiKey });
    }
    async *stream(req) {
        const stream = await this.client.chat.completions.create({
            model: this.modelId,
            stream: true,
            messages: [{ role: 'system', content: req.system }, ...req.messages],
        }, { signal: req.signal });
        for await (const chunk of stream) {
            const text = chunk.choices[0]?.delta?.content;
            if (text)
                yield text;
        }
    }
}
export class OpenAIEmbeddingModel {
    modelId;
    dimensions;
    providerId = 'openai';
    client;
    constructor(apiKey, modelId, dimensions) {
        this.modelId = modelId;
        this.dimensions = dimensions;
        this.client = new OpenAI({ apiKey });
    }
    async embed(texts, signal) {
        const res = await this.client.embeddings.create({ model: this.modelId, input: texts, dimensions: this.dimensions }, { signal });
        return res.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
    }
}
