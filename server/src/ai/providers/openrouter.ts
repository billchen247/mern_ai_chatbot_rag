import OpenAI from 'openai';
import type { ChatModel, ChatRequest } from '../types';

export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';

/** OpenRouter exposes an OpenAI-compatible API, so the OpenAI SDK is reused with a different base URL. */
export class OpenRouterChatModel implements ChatModel {
  readonly providerId = 'openrouter';
  private client: OpenAI;
  constructor(apiKey: string, readonly modelId: string) {
    this.client = new OpenAI({ apiKey, baseURL: OPENROUTER_BASE_URL });
  }

  async *stream(req: ChatRequest): AsyncIterable<string> {
    const stream = await this.client.chat.completions.create(
      {
        model: this.modelId,
        stream: true,
        messages: [{ role: 'system', content: req.system }, ...req.messages],
      },
      { signal: req.signal },
    );
    for await (const chunk of stream) {
      const text = chunk.choices[0]?.delta?.content;
      if (text) yield text;
    }
  }
}
