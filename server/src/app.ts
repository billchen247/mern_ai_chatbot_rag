import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { ProviderRegistry } from './ai/registry';
import type { Config } from './config/env';
import { apiNotFound, errorHandler } from './middleware/errorHandler';
import { AtlasRetriever, LocalRetriever, type Retriever } from './rag/retriever';
import { createApiRouter, type Services } from './routes';
import { AuthService } from './services/authService';
import { ChatService } from './services/chatService';
import { ConversationService } from './services/conversationService';
import { DocumentService } from './services/documentService';
import { KnowledgeBaseService } from './services/knowledgeBaseService';

export interface AppDeps {
  registry?: ProviderRegistry;
  retriever?: Retriever;
}

export function createServices(cfg: Config, deps: AppDeps = {}): Services {
  const registry = deps.registry ?? new ProviderRegistry(cfg);
  const retriever = deps.retriever ?? (cfg.vectorSearch === 'atlas' ? new AtlasRetriever() : new LocalRetriever());
  const conversations = new ConversationService();
  const kbs = new KnowledgeBaseService(registry);
  return {
    registry,
    auth: new AuthService(cfg),
    conversations,
    kbs,
    documents: new DocumentService(registry, kbs),
    chat: new ChatService(cfg, registry, retriever, conversations, kbs),
  };
}

export function createApp(cfg: Config, services: Services = createServices(cfg)): Express {
  const app = express();
  if (cfg.nodeEnv === 'production') app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: { useDefaults: true, directives: { 'upgrade-insecure-requests': null } },
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use('/api/v1', createApiRouter(cfg, services));
  app.use('/api', apiNotFound); // unknown API routes never fall through to the SPA

  // Same-origin SPA hosting (built Vite bundle).
  const indexHtml = path.join(cfg.staticDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(cfg.staticDir, { index: false }));
    app.use((req, res, next) => {
      if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/api')) return next();
      res.sendFile(indexHtml);
    });
  }
  app.use(errorHandler);
  return app;
}
