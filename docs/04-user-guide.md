# User Guide

## 1. Getting started

1. Open the app URL (dev: `http://localhost:5173`).
2. Click **Register**, enter name, email and a password (8–128 characters). You are signed in automatically.
3. Next time use **Login**. Sessions last 7 days and renew silently; **Logout** ends the session.

## 2. Chatting

- The sidebar lists your conversations (newest first). Start a new one with the new-chat button; the first message becomes the title (first 60 characters). Conversations can be renamed or deleted.
- **Model selector**: pick a provider and model (OpenAI, Google Gemini, Anthropic Claude). Providers shown as unavailable have no API key configured on the server (the reason is displayed). You can switch models between messages in the same conversation.
- Type in the composer and send. The answer **streams in word by word**.
- **Stop**: click Stop during generation. Text produced so far is kept and marked *partial*.
- If the provider fails, an error is shown and the message is marked as failed; send again to retry.
- Context: the last 10 messages are sent to the model for follow-up questions.
- Message limit: 8,000 characters.

## 3. Chat with your documents (RAG)

### Build a knowledge base
1. Go to **Knowledge**.
2. Create a knowledge base (name, optional description).
3. Upload files: PDF, DOCX, TXT or Markdown; up to 10 files per upload, 10 MB each.
4. Each file shows a status: `pending` → `processing` → `completed` (or `failed` with a reason, e.g. no extractable text, or "interrupted by a server restart — re-upload").
5. Delete a document or the whole KB at any time.

> Uploading requires the server to have `OPENAI_API_KEY` (used for embeddings). Scanned PDFs without a text layer will fail (no OCR).

### Ask questions
1. In Chat, switch the mode to **Knowledge** and choose the knowledge base.
2. Ask a question. Answers cite sources like `[S1]`; open the **Sources** panel to see document name, page, snippet and relevance score.
3. If nothing in the KB is relevant enough, the assistant says so and does **not** guess (no sources shown).
4. Any chat model can answer over your KB — you may use Claude or Gemini even though embeddings use OpenAI.

## 4. Tips & troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| Provider greyed out | Server lacks that API key |
| "Knowledge base does not contain sufficiently relevant information" | Rephrase with terms from the documents, or upload more material |
| Document stuck `failed` | Read the error; re-upload. Max 10 MB, supported types only |
| 403 CSRF errors | Open the app from the configured origin (`CLIENT_ORIGIN`); don't call the API from another site |
| Logged out unexpectedly | Refresh token expired/revoked (e.g. token reuse detected) — log in again |
| "Too many attempts" | Login/register rate limit (20 per 15 min per IP) |
| Incompatible embedding error | The server's embedding model changed; re-create the KB |

## 5. Privacy
Uploaded files are processed in memory and discarded; only extracted text and embedded chunks are stored, scoped to your account. Chat content and retrieved snippets are sent to the provider you select.
