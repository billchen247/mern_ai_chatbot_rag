import { GoogleGenAI } from '@google/genai';
import type { ChatModel, ChatRequest } from '../types';

export class GeminiChatModel implements ChatModel {
  readonly providerId = 'gemini';
  private client: GoogleGenAI;
  constructor(apiKey: string, readonly modelId: string) {
    this.client = new GoogleGenAI({ apiKey });
  }

  async *stream(req: ChatRequest): AsyncIterable<string> {
    const stream = await this.client.models.generateContentStream({
      model: this.modelId,
      contents: req.messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      config: { systemInstruction: req.system, abortSignal: req.signal },
    });
    for await (const chunk of stream) {
      if (chunk.text) yield chunk.text;
    }
  }
}
