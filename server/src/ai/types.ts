export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  system: string;
  messages: ChatTurn[];
  signal?: AbortSignal;
}

/** Chat capability. Streams normalized text deltas (provider formats never leak out). */
export interface ChatModel {
  readonly providerId: string;
  readonly modelId: string;
  stream(req: ChatRequest): AsyncIterable<string>;
}

/** Embedding capability, deliberately separate from ChatModel. */
export interface EmbeddingModel {
  readonly providerId: string;
  readonly modelId: string;
  readonly dimensions: number;
  embed(texts: string[], signal?: AbortSignal): Promise<number[][]>;
}
