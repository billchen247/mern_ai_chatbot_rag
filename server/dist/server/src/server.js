import mongoose from 'mongoose';
import { createApp, createServices } from './app';
import { logger } from './utils/errors';
export async function startServer(cfg) {
    await mongoose.connect(cfg.mongodbUri);
    const services = createServices(cfg);
    const recovered = await services.documents.recoverInterrupted();
    if (recovered)
        logger.warn(`Marked ${recovered} interrupted document(s) as failed`);
    const app = createApp(cfg, services);
    const server = await new Promise((resolve) => {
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
