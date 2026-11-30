# Architecture

## 1. Overview

A single-service MERN application: a React SPA and an Express API are deployed together, backed by MongoDB. The chatbot streams answers from multiple LLM providers (OpenAI, Google Gemini, Anthropic Claude) and can ground answers in user-uploaded documents (RAG) with validated citations.

| Layer | Technology |
|---|---|
| Frontend | React 19, React Router, Context + hooks, Tailwind v4, Vite |
| Backend | Node 22+, Express 5, Mongoose 9, Zod 4 (validation), TypeScript run via `tsx` |
| Database | MongoDB (local `mongod` in dev, Atlas in prod; Atlas Vector Search for retrieval) |
| AI SDKs | `openai`, `@google/genai`, `@anthropic-ai/sdk` |
| Doc parsing | `pdfjs-dist` (PDF), `mammoth` (DOCX), plain text / Markdown |
| Security | Argon2id, JWT in HttpOnly cookies, CSRF double-submit, helmet, express-rate-limit |
| Tests | Vitest, Supertest + mongodb-memory-server, React Testing Library, Playwright |

## 2. Repository layout

```
client/    React SPA (pages, components, hooks, api/ = fetch + SSE parser)
server/    Express API
  src/routes → controllers → services → models      thin HTTP layer
  src/ai/        ChatModel / EmbeddingModel interfaces, static catalog, ProviderRegistry, adapters
  src/rag/       extract, chunker, embedding checks, retriever, prompt, citations, similarity
  src/middleware security (cookies, CSRF, auth, rate limit), error handler
shared/    contracts.ts – DTOs + SSE event types imported by BOTH client and server
e2e/       Playwright happy-path
render.yaml  Render blueprint
```

`shared/contracts.ts` is the single source of truth for the wire format, so the client and server cannot drift.

## 3. Component diagram

```mermaid
flowchart LR
  subgraph Browser
    SPA[React SPA]
    SSEP[fetch + SseParser]
  end
  subgraph "Express service (one process)"
    STATIC[Static host: client/dist]
    MW[helmet · JSON · cookies · CSRF · auth · rate limit]
    RT[Routes → Controllers]
    CHAT[ChatService]
    DOC[DocumentService<br/>in-process queue]
    AUTH[AuthService]
    REG[ProviderRegistry]
    RET[Retriever<br/>Atlas | Local]
  end
  DB[(MongoDB / Atlas)]
  OAI[OpenAI]
  GEM[Gemini]
  ANT[Anthropic]

  SPA -->|/api/v1 JSON, multipart| MW --> RT
  SPA --- SSEP
  RT --> CHAT & DOC & AUTH
  CHAT --> REG --> OAI & GEM & ANT
  CHAT --> RET --> DB
  DOC --> REG
  DOC --> DB
  AUTH --> DB
  CHAT --> DB
  STATIC --> SPA
```

## 4. Key architectural decisions

| Decision | Rationale |
|---|---|
| **Single service, same origin** | Express serves `client/dist` and `/api/v1`. Cookies stay `SameSite=Lax`, no CORS needed. Unknown `/api/*` returns the JSON 404 envelope and never falls through to the SPA. |
| **SSE over POST (not WebSocket)** | Chat is request/response with a one-way token stream. SSE rides plain HTTP, reuses cookie auth and CSRF, needs no sticky sessions. See [02-system-design.md](02-system-design.md#3-realtime-streaming-sse-not-websocket). |
| **Provider abstraction** | `ChatModel.stream()` yields plain text deltas; provider-specific formats never leave the adapters. Adding a provider = catalog entry + adapter. |
| **Embeddings separate from chat** | Only OpenAI embeds (1536-d). Anthropic/Gemini are chat-only. A KB records its embedding config and is rejected if the server config differs. |
| **Retriever interface** | Atlas `$vectorSearch` in production, brute-force cosine locally/in tests, with identical normalized scores. |
| **Mock AI mode** | `AI_MODE=mock` gives deterministic offline providers for dev, tests, and E2E. Forbidden when `NODE_ENV=production`. |
| **In-process document queue** | Simple: uploads are memory-only and processed sequentially via a promise chain. Trade-off: not durable; interrupted docs are marked `failed` on startup. |
| **Persist-before-stream** | User and assistant messages are written before streaming starts; the assistant row is updated to `complete` / `partial` / `error`. |

## 5. Data model

```mermaid
erDiagram
  User ||--o{ RefreshSession : has
  User ||--o{ Conversation : owns
  Conversation ||--o{ Message : contains
  User ||--o{ KnowledgeBase : owns
  KnowledgeBase ||--o{ Document : has
  Document ||--o{ DocumentChunk : split_into
  Message }o--o| KnowledgeBase : "used (knowledge mode)"
```

| Collection | Notable fields / indexes |
|---|---|
| `users` | unique `email`, `passwordHash` (Argon2id) |
| `refreshsessions` | `jti` (unique), `familyId`, `tokenHash` (SHA-256), `usedAt`, `revokedAt`, TTL index on `expiresAt` |
| `conversations` | `userId`, `title`; index `{userId, updatedAt, _id}` |
| `messages` | `role`, `content`, `status` (`streaming|complete|partial|error`), `mode`, `providerId`, `modelId`, `knowledgeBaseId`, embedded `sources[]`, `errorCode`; index `{conversationId, _id}` |
| `knowledgebases` | `name`, `description`, `embedding {provider, model, dimensions}` |
| `documents` | `status` (`pending|processing|completed|failed`), `error`, `chunkCount`, `pageCount`, `extractedText` (`select:false`) |
| `documentchunks` | `content`, `page`, `embedding[1536]` (`select:false`), `embeddingModel`, `embeddingDimensions`; Atlas vector index `chunk_vector_index` filtered on `userId`, `knowledgeBaseId` |

Every row carries `userId`; all service queries filter by it (tenant isolation).

## 6. Security architecture

- **Passwords**: Argon2id; login does a dummy hash when the user doesn't exist (timing-safe against enumeration).
- **Tokens**: 15 min access JWT (cookie `access_token`, path `/`), 7 day refresh JWT (cookie `refresh_token`, path `/api/v1/auth`), both HttpOnly; `csrf_token` is readable by JS.
- **Refresh rotation**: each refresh atomically claims the session row; reuse of a used/revoked token revokes the whole token family.
- **CSRF**: every state-changing request (including the chat stream POST) needs a trusted `Origin` (or Referer) from `CLIENT_ORIGIN` and `X-CSRF-Token` equal to the `csrf_token` cookie (constant-time compare). Login/register are origin-checked only and rate limited (default 20 / 15 min / IP).
- **Prompt-injection hygiene**: retrieved text is wrapped in `<source>` tags, closing tags are escaped, and the system prompt declares it untrusted data.
- **Uploads**: memory storage, 10 MB × 10 files, extension + magic-byte check; only extracted text and chunks are stored.
- **Headers**: helmet defaults; `x-powered-by` disabled; `trust proxy` in production.
- **Config guards**: production requires 32+ char distinct JWT secrets and `MONGODB_URI`; refuses `AI_MODE=mock`.
