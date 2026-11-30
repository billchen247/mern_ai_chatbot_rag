// Shared API + streaming contracts (used by both server and client). No runtime deps.

export type ChatMode = 'general' | 'knowledge';
export type MessageStatus = 'streaming' | 'complete' | 'partial' | 'error';
export type DocumentStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface ApiErrorEnvelope {
  error: { code: string; message: string };
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

// ---- Streaming (SSE) -------------------------------------------------------
export interface SourceRef {
  sourceId: string; // "S1"
  documentId: string;
  documentName: string;
  chunkId: string;
  page: number | null;
  content: string;
  score: number;
}

export interface DeltaEventData {
  text: string;
}
export interface DoneEventData {
  messageId: string;
  /** Final answer after citation validation (invalid citations stripped). */
  content: string;
  /** Only sources actually cited (and valid) in the final answer. */
  sources: SourceRef[];
}
export interface ErrorEventData {
  code: string;
  message: string;
  messageId?: string;
}

export type StreamEvent =
  | { event: 'delta'; data: DeltaEventData }
  | { event: 'done'; data: DoneEventData }
  | { event: 'error'; data: ErrorEventData };

export const SSE_EVENT_NAMES = ['delta', 'done', 'error'] as const;

// ---- Requests --------------------------------------------------------------
export interface SendMessageRequest {
  content: string;
  providerId: string;
  modelId: string;
  mode: ChatMode;
  knowledgeBaseId?: string;
}

// ---- Entities --------------------------------------------------------------
export interface UserDto {
  id: string;
  email: string;
  name: string;
}

export interface ConversationDto {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface MessageDto {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  status: MessageStatus;
  mode: ChatMode;
  knowledgeBaseId: string | null;
  providerId: string | null;
  modelId: string | null;
  sources: SourceRef[];
  createdAt: string;
}

export interface KnowledgeBaseDto {
  id: string;
  name: string;
  description: string;
  documentCount: number;
  createdAt: string;
}

export interface DocumentDto {
  id: string;
  knowledgeBaseId: string;
  name: string;
  size: number;
  status: DocumentStatus;
  error: string | null;
  chunkCount: number;
  createdAt: string;
}

// ---- Model catalog ---------------------------------------------------------
export interface ModelInfo {
  id: string;
  displayName: string;
}
export interface ProviderInfo {
  id: string;
  displayName: string;
  available: boolean;
  unavailableReason?: string;
  capabilities: { chat: boolean; streaming: boolean; embedding: boolean };
  models: ModelInfo[];
}
