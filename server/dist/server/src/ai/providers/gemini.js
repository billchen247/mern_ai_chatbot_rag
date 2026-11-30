import { GoogleGenAI } from '@google/genai';
export class GeminiChatModel {
    modelId;
    providerId = 'gemini';
    client;
    constructor(apiKey, modelId) {
        this.modelId = modelId;
        this.client = new GoogleGenAI({ apiKey });
    }
    async *stream(req) {
        const stream = await this.client.models.generateContentStream({
            model: this.modelId,
            contents: req.messages.map((m) => ({
                role: m.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: m.content }],
            })),
            config: { systemInstruction: req.system, abortSignal: req.signal },
        });
        for await (const chunk of stream) {
            if (chunk.text)
                yield chunk.text;
        }
    }
}
