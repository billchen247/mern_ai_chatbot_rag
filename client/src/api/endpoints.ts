import type {
  ConversationDto,
  DocumentDto,
  KnowledgeBaseDto,
  MessageDto,
  Page,
  ProviderInfo,
  SendMessageRequest,
  StreamEvent,
  UserDto,
} from '../../../shared/contracts';
import { apiFetch, request, toApiError } from './http';
import { readStreamEvents } from './sse';

export const authApi = {
  register: (b: { email: string; password: string; name: string }) => request<{ user: UserDto }>('/auth/register', { method: 'POST', json: b }),
  login: (b: { email: string; password: string }) => request<{ user: UserDto }>('/auth/login', { method: 'POST', json: b }),
  logout: () => request<{ ok: true }>('/auth/logout', { method: 'POST' }),
  me: () => request<{ user: UserDto }>('/auth/me'),
};

export const modelsApi = {
  list: () => request<{ providers: ProviderInfo[] }>('/models').then((r) => r.providers),
};

export const conversationsApi = {
  list: () => request<Page<ConversationDto>>('/conversations?limit=100'),
  create: () => request<{ conversation: ConversationDto }>('/conversations', { method: 'POST', json: {} }).then((r) => r.conversation),
  rename: (id: string, title: string) =>
    request<{ conversation: ConversationDto }>(`/conversations/${id}`, { method: 'PATCH', json: { title } }).then((r) => r.conversation),
  remove: (id: string) => request<void>(`/conversations/${id}`, { method: 'DELETE' }),
  messages: (id: string) => request<Page<MessageDto>>(`/conversations/${id}/messages?limit=100`),
};

export const knowledgeApi = {
  list: () => request<{ items: KnowledgeBaseDto[] }>('/knowledge-bases').then((r) => r.items),
  create: (name: string, description?: string) =>
    request<{ knowledgeBase: KnowledgeBaseDto }>('/knowledge-bases', { method: 'POST', json: { name, description } }).then((r) => r.knowledgeBase),
  rename: (id: string, name: string) =>
    request<{ knowledgeBase: KnowledgeBaseDto }>(`/knowledge-bases/${id}`, { method: 'PATCH', json: { name } }).then((r) => r.knowledgeBase),
  remove: (id: string) => request<void>(`/knowledge-bases/${id}`, { method: 'DELETE' }),
  documents: (id: string) => request<{ items: DocumentDto[] }>(`/knowledge-bases/${id}/documents`).then((r) => r.items),
  upload: (id: string, files: File[]) => {
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    return request<{ documents: DocumentDto[] }>(`/knowledge-bases/${id}/documents`, { method: 'POST', body: form }).then((r) => r.documents);
  },
  removeDocument: (kbId: string, docId: string) => request<void>(`/knowledge-bases/${kbId}/documents/${docId}`, { method: 'DELETE' }),
};

/** POST the message and stream normalized events (fetch + SSE parsing; no EventSource). */
export async function* streamMessage(conversationId: string, body: SendMessageRequest, signal?: AbortSignal): AsyncGenerator<StreamEvent> {
  const res = await apiFetch(`/conversations/${conversationId}/messages`, { method: 'POST', json: body, signal });
  if (!res.ok) throw await toApiError(res);
  if (!res.body) throw new Error('Streaming is not supported by this browser');
  yield* readStreamEvents(res.body);
}
