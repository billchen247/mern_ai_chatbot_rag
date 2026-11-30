# API Design

Base path: `/api/v1`. JSON unless noted. Types live in `shared/contracts.ts`.

## 1. Conventions

**Auth**: HttpOnly cookies set by login/register/refresh. No `Authorization` header.

**CSRF** (all non-GET/HEAD/OPTIONS requests): trusted `Origin` (or `Referer`) in `CLIENT_ORIGIN`, **and** header `X-CSRF-Token` equal to the `csrf_token` cookie. Exception: `/auth/register` and `/auth/login` check origin only.

**Errors**
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "content: ..." } }
```

| HTTP | Codes (examples) |
|---|---|
| 400 | `VALIDATION_ERROR`, `UNKNOWN_PROVIDER`, `UNKNOWN_MODEL`, `NO_FILES`, `EMPTY_FILE`, `INVALID_CURSOR`, `UPLOAD_ERROR` |
| 401 | `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `INVALID_CREDENTIALS`, `INVALID_REFRESH_TOKEN` |
| 403 | `CSRF_ORIGIN`, `CSRF_TOKEN` |
| 404 | `NOT_FOUND` (also for resources owned by other users) |
| 409 | `EMAIL_TAKEN`, `INCOMPATIBLE_EMBEDDING` |
| 413 | `FILE_TOO_LARGE` (10 MB) |
| 415 | `UNSUPPORTED_FILE_TYPE` |
| 429 | `RATE_LIMITED` |
| 500/502/503 | `INTERNAL_ERROR`, `EMBEDDING_*`, `PROVIDER_UNAVAILABLE`, `EMBEDDINGS_UNAVAILABLE` |

**Pagination**: `GET …?limit=1..100 (default 30)&cursor=<opaque>` → `{ "items": [...], "nextCursor": string|null }`. Applies to conversations and messages. Knowledge-base and document lists are unpaginated `{ "items": [...] }`.

**Unknown routes**: `/api/*` → `404 { error: { code: "NOT_FOUND" } }` (never the SPA).

## 2. Endpoint summary

| Method | Path | Auth | Description | Success |
|---|---|---|---|---|
| GET | `/health` | – | liveness | 200 `{status:"ok"}` |
| POST | `/auth/register` | – | create account + session | 201 `{user}` |
| POST | `/auth/login` | – | login | 200 `{user}` |
| POST | `/auth/refresh` | refresh cookie | rotate tokens | 200 `{ok:true}` |
| POST | `/auth/logout` | – | revoke family, clear cookies | 200 `{ok:true}` |
| GET | `/auth/me` | ✔ | current user | 200 `{user}` |
| GET | `/models` | ✔ | provider/model catalog | 200 `{providers}` |
| GET | `/conversations` | ✔ | list (newest first) | 200 Page |
| POST | `/conversations` | ✔ | create `{title?}` | 201 `{conversation}` |
| GET | `/conversations/:id` | ✔ | get | 200 `{conversation}` |
| PATCH | `/conversations/:id` | ✔ | rename `{title}` | 200 `{conversation}` |
| DELETE | `/conversations/:id` | ✔ | delete | 204 |
| GET | `/conversations/:id/messages` | ✔ | list messages | 200 Page |
| POST | `/conversations/:id/messages` | ✔ | send + **SSE stream** | 200 `text/event-stream` |
| GET | `/knowledge-bases` | ✔ | list | 200 `{items}` |
| POST | `/knowledge-bases` | ✔ | create `{name, description?}` | 201 `{knowledgeBase}` |
| GET | `/knowledge-bases/:kbId` | ✔ | get | 200 |
| PATCH | `/knowledge-bases/:kbId` | ✔ | update name/description | 200 |
| DELETE | `/knowledge-bases/:kbId` | ✔ | delete | 204 |
| GET | `/knowledge-bases/:kbId/documents` | ✔ | list docs + status | 200 `{items}` |
| POST | `/knowledge-bases/:kbId/documents` | ✔ | upload (multipart `files`) | **202** `{documents}` |
| DELETE | `/knowledge-bases/:kbId/documents/:docId` | ✔ | delete doc + chunks | 204 |

## 3. Details

### Auth
`POST /auth/register`
```json
{ "email": "a@b.com", "password": "min 8, max 128 chars", "name": "Ada" }
```
→ `201 { "user": { "id", "email", "name" } }` + cookies `access_token` (15 m), `refresh_token` (7 d, path `/api/v1/auth`), `csrf_token`.

`POST /auth/login` `{ email, password }` → `200 { user }` + cookies. Limited to `AUTH_RATE_LIMIT_MAX` (20) per IP per 15 min.

`POST /auth/refresh` needs the refresh cookie and CSRF token. On any refresh failure the cookies are cleared. Reusing a rotated token revokes the entire session family.

### Models
`GET /models`
```json
{ "providers": [{
  "id": "openai", "displayName": "OpenAI", "available": true,
  "capabilities": { "chat": true, "streaming": true, "embedding": true },
  "models": [{ "id": "gpt-4o-mini", "displayName": "GPT-4o mini" }]
}, {
  "id": "anthropic", "available": false,
  "unavailableReason": "Set ANTHROPIC_API_KEY on the server to enable Anthropic Claude.", "...": "..."
}] }
```
Catalog: OpenAI (`gpt-4o-mini`, `gpt-4o`), Gemini (`gemini-3.8-flash`, `gemini-3.1-pro-preview`), Anthropic (`claude-sonnet-5-5`, `claude-haiku-5-5`).

### Send message (SSE)
`POST /conversations/:id/messages`
```json
{
  "content": "string 1..8000",
  "providerId": "openai",
  "modelId": "gpt-4o-mini",
  "mode": "general | knowledge",
  "knowledgeBaseId": "required when mode = knowledge"
}
```
Pre-stream failures are normal JSON errors. On success:

```
event: delta
data: {"text":"Hel"}

event: delta
data: {"text":"lo [S1]"}

event: done
data: {"messageId":"…","content":"Hello [S1]","sources":[{"sourceId":"S1","documentId":"…","documentName":"guide.pdf","chunkId":"…","page":3,"content":"…","score":0.812}]}
```
Failure mid-stream: `event: error` `data: {"code":"PROVIDER_ERROR","message":"…","messageId":"…"}`. Client disconnect aborts generation; the message is saved as `partial`.

curl example (cookies + CSRF required):
```bash
curl -N -b jar -c jar -H 'Origin: http://localhost:5173' \
  -H "X-CSRF-Token: $(awk '/csrf_token/{print $7}' jar)" -H 'Content-Type: application/json' \
  -d '{"content":"hi","providerId":"openai","modelId":"gpt-4o-mini","mode":"general"}' \
  http://localhost:3000/api/v1/conversations/$CID/messages
```

### Messages (`MessageDto`)
`{ id, conversationId, role, content, status, mode, knowledgeBaseId, providerId, modelId, sources[], createdAt }`, `status ∈ streaming|complete|partial|error`.

### Knowledge bases & documents
- `KnowledgeBaseDto`: `{ id, name (≤120), description (≤500), documentCount, createdAt }`.
- Upload: multipart field **`files`**, up to 10 files, 10 MB each; allowed `.pdf .docx .txt .md .markdown`. Returns `202` with documents in `pending`; poll `GET …/documents` until `completed` / `failed`.
- `DocumentDto`: `{ id, knowledgeBaseId, name, size, status, error, chunkCount, createdAt }`.
- Upload requires embeddings (`OPENAI_API_KEY`, else `503 EMBEDDINGS_UNAVAILABLE`).

## 4. Design notes
- Resource ownership is enforced in services using `userId` from the access token; foreign IDs return 404 (no existence leak).
- DTO mapping (`services/dto.ts`) keeps internal fields (`passwordHash`, embeddings, `extractedText`) out of responses.
- Versioned prefix `/v1` leaves room for breaking changes.
