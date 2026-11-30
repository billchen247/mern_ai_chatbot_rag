import Anthropic from '@anthropic-ai/sdk';
import type { ChatModel, ChatRequest } from '../types';

/** Chat only — Anthropic has no embeddings API, none is implemented. */
export class AnthropicChatModel implements ChatModel {
  readonly providerId = 'anthropic';
  private client: Anthropic;
  constructor(
    apiKey: string,
    readonly modelId: string,
    private maxTokens: number,
  ) {
    this.client = new Anthropic({ apiKey });
  }

  async *stream(req: ChatRequest): AsyncIterable<string> {
    const stream = await this.client.messages.create(
      {
        model: this.modelId,
        max_tokens: this.maxTokens,
        system: req.system,
        messages: req.messages,
        stream: true,
      },
      { signal: req.signal },
    );
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') yield event.delta.text;
    }
  }
}
