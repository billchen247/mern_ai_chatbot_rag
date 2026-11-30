import { Router } from 'express';
import multer from 'multer';
import type { ProviderRegistry } from '../ai/registry';
import type { Config } from '../config/env';
import { authController } from '../controllers/authController';
import { conversationController } from '../controllers/conversationController';
import { knowledgeBaseController } from '../controllers/knowledgeBaseController';
import { authRateLimit, csrfProtection, requireAuth } from '../middleware/security';
import type { AuthService } from '../services/authService';
import type { ChatService } from '../services/chatService';
import type { ConversationService } from '../services/conversationService';
import type { DocumentService } from '../services/documentService';
import type { KnowledgeBaseService } from '../services/knowledgeBaseService';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES = 10;

export interface Services {
  auth: AuthService;
  conversations: ConversationService;
  chat: ChatService;
  kbs: KnowledgeBaseService;
  documents: DocumentService;
  registry: ProviderRegistry;
}

export function createApiRouter(cfg: Config, s: Services): Router {
  const api = Router();
  const authC = authController(cfg, s.auth);
  const convC = conversationController(s.conversations, s.chat);
  const kbC = knowledgeBaseController(s.kbs, s.documents);
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: MAX_FILES } });
  const limiter = authRateLimit(cfg);

  api.get('/health', (_req, res) => void res.json({ status: 'ok' }));

  // Public auth routes: origin check only (no session cookie exists yet) + rate limiting.
  api.post('/auth/register', csrfProtection(cfg, false), limiter, authC.register);
  api.post('/auth/login', csrfProtection(cfg, false), limiter, authC.login);

  // Everything below: CSRF (origin + double-submit token) on all state-changing requests.
  api.use(csrfProtection(cfg));
  api.post('/auth/refresh', authC.refresh);
  api.post('/auth/logout', authC.logout);

  const protectedApi = Router();
  // Scoped to real resources so unknown API routes fall through to the JSON 404 handler.
  protectedApi.use(['/auth/me', '/models', '/conversations', '/knowledge-bases'], requireAuth(s.auth));
  protectedApi.get('/auth/me', authC.me);
  protectedApi.get('/models', (_req, res) => void res.json({ providers: s.registry.list() }));

  protectedApi.get('/conversations', convC.list);
  protectedApi.post('/conversations', convC.create);
  protectedApi.get('/conversations/:conversationId', convC.get);
  protectedApi.patch('/conversations/:conversationId', convC.rename);
  protectedApi.delete('/conversations/:conversationId', convC.remove);
  protectedApi.get('/conversations/:conversationId/messages', convC.messages);
  protectedApi.post('/conversations/:conversationId/messages', convC.send);

  protectedApi.get('/knowledge-bases', kbC.list);
  protectedApi.post('/knowledge-bases', kbC.create);
  protectedApi.get('/knowledge-bases/:kbId', kbC.get);
  protectedApi.patch('/knowledge-bases/:kbId', kbC.update);
  protectedApi.delete('/knowledge-bases/:kbId', kbC.remove);
  protectedApi.get('/knowledge-bases/:kbId/documents', kbC.listDocuments);
  protectedApi.post('/knowledge-bases/:kbId/documents', upload.array('files', MAX_FILES), kbC.upload);
  protectedApi.delete('/knowledge-bases/:kbId/documents/:docId', kbC.removeDocument);

  api.use(protectedApi);
  return api;
}
