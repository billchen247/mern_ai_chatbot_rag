# AI-Powered Knowledge Chatbot (MERN + RAG)

React + Vite + Tailwind frontend and Express + MongoDB backend with multi-provider streaming chat (OpenAI, Gemini, optional Claude) and Retrieval-Augmented Generation over uploaded documents, with validated source citations.

## Architecture

```
client/   React 19, React Router, Context + hooks, fetch-based SSE parsing, Tailwind v4
server/   Express 5, Mongoose, Zod
  src/routes → controllers → services → models      (HTTP layer is thin)
  src/ai        ChatModel / EmbeddingModel interfaces, static catalog, ProviderRegistry, adapters (openai, gemini, anthropic, openrouter, mock)
  src/rag       extract (pdfjs-dist, mammoth), chunker, embedding checks, retriever (Atlas + local cosine), prompt, citations
shared/   contracts.ts – SSE event payloads and DTOs shared by client and server
e2e/      Playwright happy-path test
```

Key decisions
- **Single service, same origin**: Express serves `client/dist` and `/api/v1`; unknown `/api/*` returns the JSON 404 envelope and never falls through to the SPA. This lets cookies stay `SameSite=Lax`.
- **Auth**: Argon2id; 15 min access JWT and 7 day rotating refresh JWT in HttpOnly cookies (`access_token` path `/`, `refresh_token` path `/api/v1/auth`, `csrf_token` readable). Refresh sessions are stored hashed with a family id; reuse of a rotated/revoked token revokes the family.
- **CSRF**: all state-changing requests (including the chat stream POST) need a trusted `Origin` and `X-CSRF-Token` equal to the `csrf_token` cookie. Login/register are origin-checked and rate limited.
- **Streaming**: `POST /api/v1/conversations/:id/messages` returns SSE with exactly `delta`, `done`, `error`. User and assistant messages are persisted before streaming; on client abort the generated text is saved with status `partial`.
- **RAG**: 800-char chunks / 120 overlap, embeddings in batches of 100 (OpenAI `text-embedding-3-small`, 1536 dims, validated everywhere), topK 5. Relevance is normalized to cosine clamped to `[0,1]` for both retrievers (Atlas score `s` → `2s-1`); chunks below `RAG_MIN_SCORE` (0.35) are dropped, and if none remain the model is not called and no citations are returned. Citations `[S#]` are validated against retrieved sources; invalid ones are stripped and `done.sources` contains only cited sources.
- **Context**: last 10 prior messages, truncated by count; system/RAG prompt kept separate from history; retrieval uses the latest question only.
- **Processing**: uploads are memory-only (10 MB, 10 files), processed asynchronously in-process; interrupted documents are marked `failed` on startup. Only extracted text and chunks are stored.
- The server runs TypeScript directly through `tsx` (no separate server compile step); `tsc` is used for type checking.

## Local development

Requires Node 22+ and a MongoDB (local `mongod`, Docker, or Atlas).

```bash
npm install
cp .env.example .env     # set JWT secrets (openssl rand -hex 32); AI_MODE=mock needs no API keys
npm run dev              # API on :3000, Vite on http://localhost:5173 (proxies /api)
```

For real providers set `AI_MODE=live` plus `OPENAI_API_KEY` / `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` / `OPENROUTER_API_KEY`. Providers without keys appear as unavailable in the UI. Embeddings (needed for knowledge bases) require `OPENAI_API_KEY`.

Production-style run: `npm run build && NODE_ENV=production npm start` (needs real env, `AI_MODE=live`).

## Environment variables

See `.env.example` for all variables: `NODE_ENV`, `PORT`, `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL`, `AI_MODE`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `CLIENT_ORIGIN`, `COOKIE_SECURE`, `AUTH_RATE_LIMIT_MAX`, `RAG_MIN_SCORE`, `VECTOR_SEARCH`. The server refuses to start with `AI_MODE=mock` and `NODE_ENV=production`.

## Testing

| Command | What |
|---|---|
| `npm run typecheck` | tsc for server and client |
| `npm run lint` | ESLint |
| `npm run test:unit` | chunking, cosine, citations, prompt, registry, dimensions, config |
| `npm run test:api` | Supertest + mongodb-memory-server (`api-core`, `api-chat`) |
| `npm run test:client` | React Testing Library |
| `npm run build && npm run test:e2e` | Playwright (spawns a test server with in-memory MongoDB, `NODE_ENV=test`, mock AI) |

`mongodb-memory-server` downloads a MongoDB binary on first use (network required). Playwright needs `npx playwright install chromium` once.

## Deployment on Render (single web service)

1. Create a MongoDB Atlas cluster and set the connection string as `MONGODB_URI`.
2. Create the Atlas **Vector Search index** on collection `documentchunks`, name `chunk_vector_index`:
   ```json
   { "fields": [
     { "type": "vector", "path": "embedding", "numDimensions": 1536, "similarity": "cosine" },
     { "type": "filter", "path": "userId" },
     { "type": "filter", "path": "knowledgeBaseId" }
   ] }
   ```
3. Create a Blueprint from `render.yaml`; fill the `sync: false` variables (`MONGODB_URI`, `CLIENT_ORIGIN` = your `https://….onrender.com` URL, provider API keys). JWT secrets are generated.
4. Deploy. Health check: `/api/v1/health`.

Deployment and Atlas Vector Search have not been verified against live services in this repository's automated checks (tests use mock AI and local cosine retrieval).

## API summary

`/api/v1`: `auth/{register,login,logout,refresh,me}`, `models`, `conversations` (CRUD, `GET :id/messages`, `POST :id/messages` SSE), `knowledge-bases` (CRUD, `:id/documents` list/upload(202)/delete). Errors: `{ "error": { "code", "message" } }`. Lists use cursor pagination `{ items, nextCursor }`.
