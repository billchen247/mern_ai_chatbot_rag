import type { Server } from 'node:http';
import mongoose from 'mongoose';
import { createApp, createServices } from './app';
import type { Config } from './config/env';
import { logger } from './utils/errors';

export interface RunningServer {
  server: Server;
  close(): Promise<void>;
}

export async function startServer(cfg: Config): Promise<RunningServer> {
  await mongoose.connect(cfg.mongodbUri);
  const services = createServices(cfg);
  const recovered = await services.documents.recoverInterrupted();
  if (recovered) logger.warn(`Marked ${recovered} interrupted document(s) as failed`);
  const app = createApp(cfg, services);
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(cfg.port, () => resolve(s));
  });
  logger.info(`API listening on :${cfg.port} (env=${cfg.nodeEnv}, ai=${cfg.aiMode}, vector=${cfg.vectorSearch})`);
  return {
    server,
    async close() {
      await new Promise((r) => server.close(r));
      await mongoose.disconnect();
    },
  };
}
