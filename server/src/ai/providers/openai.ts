import OpenAI from 'openai';
import type { ChatModel, ChatRequest, EmbeddingModel } from '../types';

export class OpenAIChatModel implements ChatModel {
  readonly providerId = 'openai';
  private client: OpenAI;
  constructor(apiKey: string, readonly modelId: string) {
    this.client = new OpenAI({ apiKey });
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

export class OpenAIEmbeddingModel implements EmbeddingModel {
  readonly providerId = 'openai';
  private client: OpenAI;
  constructor(
    apiKey: string,
    readonly modelId: string,
    readonly dimensions: number,
  ) {
    this.client = new OpenAI({ apiKey });
  }

  async embed(texts: string[], signal?: AbortSignal): Promise<number[][]> {
    const res = await this.client.embeddings.create(
      { model: this.modelId, input: texts, dimensions: this.dimensions },
      { signal },
    );
    return res.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
  }
}
