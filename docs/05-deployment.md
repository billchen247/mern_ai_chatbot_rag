# Deployment Guide

## 1. Prerequisites
- Node.js **22+**
- MongoDB: local/Docker for dev, **MongoDB Atlas** for production (Vector Search required)
- API keys (production): `OPENAI_API_KEY` (chat + embeddings, required for knowledge bases), optional `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`

## 2. Environment variables

| Variable | Default | Notes |
|---|---|---|
| `NODE_ENV` | `development` | `development|test|production` |
| `PORT` | `3000` | |
| `MONGODB_URI` | local mongod | **required in production** |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | – | required, must differ, ≥16 chars (≥32 in prod); `openssl rand -hex 32` |
| `ACCESS_TOKEN_TTL` / `REFRESH_TOKEN_TTL` | `15m` / `7d` | formats `30s, 15m, 2h, 7d` |
| `CLIENT_ORIGIN` | `http://localhost:5173` | comma-separated trusted origins (CSRF). Prod: your public URL |
| `COOKIE_SECURE` | true in prod | |
| `AUTH_RATE_LIMIT_MAX` | `20` | per IP per 15 min |
| `AI_MODE` | `live` (`.env.example` sets `mock`) | `mock` forbidden in production |
| `OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY` | – | missing key ⇒ provider shown unavailable |
| `RAG_MIN_SCORE` | `0.35` | relevance cut-off 0..1 |
| `VECTOR_SEARCH` | `atlas` in prod, `local` otherwise | |
| `STATIC_DIR` | `client/dist` | override SPA path |

The server fails fast with a `Configuration error` on invalid values.

## 3. Local development

```bash
npm install
cp .env.example .env          # set JWT secrets; AI_MODE=mock needs no keys
npm run dev                   # API :3000, Vite :5173 (proxies /api)
```
Mock mode magic words in a message: `__error__` (provider failure), `__slow__` (long stream, for testing Stop), `__invalid_cite__` (fabricated `[S99]`).

Quality gates: `npm run typecheck && npm run lint && npm test`; E2E: `npx playwright install chromium && npm run build && npm run test:e2e`.

## 4. Production build & run (any host)

```bash
npm ci --include=dev
npm run build                  # builds client → client/dist
NODE_ENV=production npm start  # tsx runs server TypeScript directly
```
One process serves the SPA and `/api/v1`. Put it behind HTTPS (required for `Secure` cookies). The app sets `trust proxy 1` in production, so exactly one reverse proxy hop is assumed. For SSE, make sure the proxy does **not buffer** responses (`X-Accel-Buffering: no` is already sent; keep idle/read timeouts above your longest generation).

## 5. Deploy on Render (single web service)

1. **Atlas**: create a cluster, a DB user, allow Render's egress IPs (or 0.0.0.0/0 for a demo), copy the SRV URI.
2. **Vector index** on collection `documentchunks`, name `chunk_vector_index` (create after the first document upload so the collection exists, or create the collection manually):
   ```json
   { "fields": [
     { "type": "vector", "path": "embedding", "numDimensions": 1536, "similarity": "cosine" },
     { "type": "filter", "path": "userId" },
     { "type": "filter", "path": "knowledgeBaseId" }
   ] }
   ```
3. **Blueprint**: in Render choose *New → Blueprint* and point at the repo (`render.yaml`):
   - build `npm ci --include=dev && npm run build`, start `npm start`, health check `/api/v1/health`, Node 22, plan `free`.
   - `JWT_*` secrets are auto-generated; fill the `sync: false` values: `MONGODB_URI`, `CLIENT_ORIGIN` (`https://<service>.onrender.com`), and provider keys.
4. Deploy and verify: `curl https://<service>/api/v1/health` → `{"status":"ok"}`; register, check `/models` shows providers available, upload a document and ask a question.

> The repo README notes that Render deployment and Atlas Vector Search were **not verified against live services** by the automated checks (tests use mock AI + local cosine). Do a manual smoke test after first deploy.

## 6. Operations

- **Health**: `GET /api/v1/health` (does not check MongoDB).
- **Logs**: structured via the app logger; provider errors log only name/status/code.
- **Shutdown**: handles `SIGTERM`/`SIGINT`, closes the HTTP server and MongoDB.
- **Restarts**: documents mid-processing become `failed` ("re-upload"). Free-tier Render sleeps idle services, which also interrupts processing.
- **Backups**: rely on Atlas backups; uploaded files are not retained.
- **Rotating JWT secrets** invalidates all sessions (users must log in again).
- **Changing the embedding model** requires re-creating knowledge bases (`INCOMPATIBLE_EMBEDDING`) and a new vector index if dimensions change.

## 7. Scaling & hardening checklist
- [ ] Move document processing to a durable queue/worker and store uploads in object storage before running more than one instance.
- [ ] Use a shared rate-limit store (Redis) and add limits on `/conversations/:id/messages`.
- [ ] Add a DB-aware readiness probe.
- [ ] Add retries/fallback across providers.
- [ ] Add monitoring for provider latency/error rates and token usage.
- [ ] `package.json` defines `npm run seed` but `server/scripts/seed.ts` does not exist in the repo — remove the script or add the file.
