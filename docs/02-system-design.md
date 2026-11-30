# System Design

Covers the main runtime flows, **how realtime streaming works (SSE, not WebSocket)**, **how multiple AI providers are supported**, and **how RAG works**.

## 1. Requirements

**Functional**: register/login; multi-conversation chat with streaming; choose provider + model per message; create knowledge bases, upload PDF/DOCX/TXT/MD; ask questions grounded in a KB with source citations.

**Non-functional**: user data isolation, token-by-token latency, cancel mid-stream without losing text, graceful provider failure, deployable as one free-tier service.

**Known limits** (by design): single-node, in-process job queue, no resumable streams, one embedding model for the whole server.

## 2. Authentication flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Express
  participant DB as MongoDB
  B->>S: POST /auth/login (Origin check, rate limit)
  S->>DB: verify Argon2id hash, create RefreshSession(family)
  S-->>B: Set-Cookie access_token, refresh_token, csrf_token
  B->>S: any request (cookie + X-CSRF-Token on writes)
  S-->>B: 401 when access expired
  B->>S: POST /auth/refresh (deduped across callers)
  S->>DB: atomically claim old jti, insert new session
  S-->>B: new cookies, client retries original request once
```

`apiFetch` (client/src/api/http.ts) performs one transparent refresh-and-retry on 401, with concurrent refreshes deduplicated into a single promise.

## 3. Realtime streaming: SSE, not WebSocket

**This project does not use WebSockets** (no `ws`/`socket.io` anywhere). Token streaming is done with **Server-Sent Events semantics over a normal `POST` response**.

### Why SSE fits here
- Traffic is one-directional during generation (server → client). The client's only "upstream" action is *stop*, which maps to closing the HTTP request.
- It reuses everything HTTP already gives us: cookie auth, CSRF headers, helmet, error envelopes, proxy/CDN support, and no connection-affinity requirements for horizontal scaling.
- `EventSource` only supports `GET` without custom headers, so the client uses `fetch()` + a hand-written parser to POST a body and send `X-CSRF-Token`.

### Wire protocol
`POST /api/v1/conversations/:id/messages` responds `200` with:

```
Content-Type: text/event-stream; charset=utf-8
Cache-Control: no-cache, no-transform
Connection: keep-alive
X-Accel-Buffering: no          (disable nginx-style buffering)
```

and emits exactly three event types (defined in `shared/contracts.ts`):

| event | data | meaning |
|---|---|---|
| `delta` | `{ text }` | next text fragment |
| `done` | `{ messageId, content, sources[] }` | final text after citation validation + only the cited sources |
| `error` | `{ code, message, messageId? }` | generation failed mid-stream |

Validation, auth, provider lookup and 4xx/5xx errors happen **before** headers are flushed (`chat.prepare`), so they are ordinary JSON error responses; only runtime generation errors use the `error` event.

### Flow

```mermaid
sequenceDiagram
  participant UI as useChat hook
  participant API as conversationController.send
  participant CS as ChatService
  participant P as ChatModel (adapter)
  participant DB as MongoDB
  UI->>API: POST /messages {content, providerId, modelId, mode, kbId?}
  API->>CS: prepare() validate, resolve provider, persist user msg + assistant(status=streaming)
  CS->>DB: insert 2 messages
  API-->>UI: 200 text/event-stream (flushHeaders)
  loop for each chunk
    CS->>P: stream({system, messages, signal})
    P-->>CS: text delta
    CS-->>API: emit delta
    API-->>UI: event: delta
  end
  CS->>DB: save content, status=complete, sources
  API-->>UI: event: done
  Note over UI,API: Stop button → AbortController.abort() → res 'close' → server aborts provider call → message saved as 'partial'
```

### Server side (`conversationController.send`)
- Creates an `AbortController` tied to `res.on('close')`: if the socket closes before the response finished, the abort signal propagates into the provider SDK call (`signal`), cancelling the upstream request and avoiding wasted tokens.
- `emit()` writes `event: …\ndata: <json>\n\n` and is a no-op once aborted.

### Client side (`client/src/api/sse.ts`, `hooks/useChat.ts`)
- `readStreamEvents(res.body)` reads the `ReadableStream`, decodes with `TextDecoder({stream:true})` and feeds `SseParser`, which handles partial chunks, CRLF, several events per chunk, multi-line `data:` and `:` comments, then yields typed `StreamEvent`s.
- `useChat` optimistically appends a user message and an empty assistant message (`status:'streaming'`), appends each `delta`, and on `done` swaps in the server's final text, real message id and sources.
- `stop()` aborts the fetch; the message is marked `partial` locally and server-side.

### Message status lifecycle

```mermaid
stateDiagram-v2
  [*] --> streaming: prepare()
  streaming --> complete: done
  streaming --> partial: client abort / disconnect
  streaming --> error: provider or retrieval failure
```

Aborted/failed messages keep whatever text was generated; `partial` and `complete` messages (non-empty) are reused as history.

### If you ever need WebSockets
They would add value only for server-initiated pushes (e.g. live document-processing status — currently handled by client polling/refetch of the document list — or multi-user presence). That would require an upgrade handler on the HTTP server, cookie + CSRF-equivalent handshake checks, and a pub/sub layer for multi-instance scaling.

## 4. Multi-provider AI support

### Design
```mermaid
classDiagram
  class ChatModel {
    <<interface>>
    providerId
    modelId
    stream(req) AsyncIterable~string~
  }
  class EmbeddingModel {
    <<interface>>
    dimensions
    embed(texts) number[][]
  }
  ChatModel <|.. OpenAIChatModel
  ChatModel <|.. GeminiChatModel
  ChatModel <|.. AnthropicChatModel
  ChatModel <|.. MockChatModel
  EmbeddingModel <|.. OpenAIEmbeddingModel
  EmbeddingModel <|.. MockEmbeddingModel
  class ProviderRegistry {
    list() ProviderInfo[]
    getChatModel(providerId, modelId)
    getEmbeddingModel()
  }
  ProviderRegistry --> ChatModel
  ProviderRegistry --> EmbeddingModel
```

1. **Static catalog** (`server/src/ai/catalog.ts`): each provider declares `id`, display name, API-key env var, capabilities (`chat`, `streaming`, `embedding`), models, and namespaced options (e.g. Anthropic `maxTokens: 4096`). The frontend never hardcodes this — it calls `GET /api/v1/models`.
2. **Availability**: a provider is `available` if its key is set (or `AI_MODE=mock`). Unavailable ones are still listed with an `unavailableReason`, so the UI can grey them out. Keys never leave the server.
3. **Registry** (`registry.ts`): `getChatModel(providerId, modelId)` validates provider → model → availability, throwing `UNKNOWN_PROVIDER` / `UNKNOWN_MODEL` (400) or `PROVIDER_UNAVAILABLE` (503), then calls a factory. Factories are injectable (`ProviderFactories`), which is how tests and mock mode swap implementations.
4. **Adapters** normalize each SDK to `AsyncIterable<string>`:

| Provider | SDK call | Delta extraction | System prompt placement |
|---|---|---|---|
| OpenAI | `chat.completions.create({stream:true})` | `choices[0].delta.content` | first `system` message |
| Gemini | `models.generateContentStream` | `chunk.text` | `config.systemInstruction` (role `assistant`→`model`) |
| Anthropic | `messages.create({stream:true})` | `content_block_delta` / `text_delta` | top-level `system` param |
| Mock | deterministic word stream | — | parses `<source id="S1">` to emit cited answers |

5. **Per-message selection**: each request carries `providerId` + `modelId`; both are stored on the message, so a conversation can switch models mid-way and history stays provider-neutral (`{role, content}` turns).
6. **Abort**: every adapter forwards `AbortSignal` to its SDK.

### Adding a provider
1. Add an entry to `CATALOG` (+ extend the `apiKeyEnv` union and `Config`/env loader).
2. Implement `ChatModel` in `ai/providers/<name>.ts`.
3. Add a `case` in `defaultFactories.chat`.
4. Add the key to `.env.example` / `render.yaml`. No client change needed.

### Error handling
Provider exceptions are logged (name/status/code only — no payloads) and surfaced to the client as `PROVIDER_ERROR` with a generic message; the assistant message is stored with `status:'error'`.

## 5. RAG (Retrieval-Augmented Generation)

### 5.1 Ingestion pipeline

```mermaid
flowchart TD
  U[POST /knowledge-bases/:id/documents<br/>multipart, ≤10 files × 10 MB] --> V[Validate ext + magic bytes<br/>check KB embedding compatibility]
  V --> I[Insert Document status=pending → 202 Accepted]
  I --> Q[In-process sequential queue]
  Q --> X[Extract text<br/>pdfjs per page · mammoth · utf8]
  X --> N[normalizeText]
  N --> C[Chunk 800 chars / 120 overlap<br/>paragraph › sentence › newline › space]
  C --> E[Embed in batches of 100<br/>OpenAI text-embedding-3-small, 1536-d]
  E --> D[Dimension assert → insert DocumentChunk]
  D --> OK[Document status=completed]
  X -.error.-> F[delete chunks, status=failed + message]
  E -.error.-> F
```

- Page numbers are preserved for PDFs (chunks never span pages).
- A document deleted mid-processing is detected (`exists` check / status claim) and abandoned.
- On startup, any `pending`/`processing` documents are marked `failed` ("interrupted by restart, re-upload").
- A KB stores the embedding `{provider, model, dimensions}` it was created with; `assertKbCompatible` returns `409 INCOMPATIBLE_EMBEDDING` if the server config later differs.

### 5.2 Query pipeline (`mode: "knowledge"`)

```mermaid
flowchart TD
  Q[User question] --> EQ[Embed latest question only]
  EQ --> R{Retriever}
  R -->|prod| A[Atlas $vectorSearch<br/>numCandidates ≥100, limit topK=5<br/>filter userId + kbId]
  R -->|dev/test| L[Local brute-force cosine]
  A --> S[Normalize score to 0..1]
  L --> S
  S --> T[Drop score < RAG_MIN_SCORE 0.35]
  T -->|none left| NC[Do NOT call the LLM<br/>reply NO_CONTEXT_MESSAGE, no sources]
  T -->|some| P[Build system prompt with &lt;source id=S1..&gt; blocks]
  P --> G[ChatModel.stream: system + last 10 msgs + question]
  G --> VC[validateCitations: strip unknown [S#]]
  VC --> DN[done: final text + only cited sources]
```

Details:
- **Score normalization**: both retrievers return cosine clamped to `[0,1]`; Atlas's `(1+cos)/2` is mapped back via `2s − 1`, so one threshold works for both.
- **Prompt**: provider-neutral. Rules tell the model to answer only from `<context>`, treat it as untrusted data, cite `[S#]`, and admit insufficient context. The user question travels as the separate user turn.
- **History**: the previous 10 `complete`/`partial` messages (count-based truncation); retrieval uses only the latest question.
- **Citation validation**: regex `[S\d+]` is checked against retrieved ids; unknown ones are stripped (and logged); `done.sources` contains only sources actually cited, in order of first citation. The streamed `delta`s may still contain a bad citation momentarily; the `done` event's `content` is authoritative and the client replaces the text with it.
- **Provider independence**: because the prompt and retrieval are provider-neutral, any chat provider (OpenAI, Gemini, Claude) can answer over the same KB — only embedding is pinned to OpenAI.

### 5.3 Atlas Vector index

Collection `documentchunks`, index `chunk_vector_index`:
```json
{ "fields": [
  { "type": "vector", "path": "embedding", "numDimensions": 1536, "similarity": "cosine" },
  { "type": "filter", "path": "userId" },
  { "type": "filter", "path": "knowledgeBaseId" }
] }
```

## 6. Scalability & failure considerations

| Concern | Current behavior | Scale-out path |
|---|---|---|
| Streaming connections | Each holds one HTTP connection + one provider stream | Stateless; add instances behind an LB (no sticky sessions needed) |
| Document processing | In-process sequential promise chain; lost on restart | Move to a queue (BullMQ/SQS) + worker; persist uploads to object storage |
| Local retriever | Loads all KB chunks in memory | Use Atlas (default in prod) |
| Rate limiting | Auth endpoints only, in-memory store | Shared store (Redis) for multi-instance; add chat limits |
| Provider outage | Per-message `error` event; others unaffected | Add retries/fallback provider in `ChatService.run` |
| Refresh-token table | TTL index purges expired rows | — |
