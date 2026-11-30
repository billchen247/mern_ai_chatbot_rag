import { ConfigError, loadConfig } from './config/env';
import { startServer } from './server';
try {
    process.loadEnvFile(new URL('../../.env', import.meta.url).pathname);
}
catch {
    /* no .env file: rely on real environment variables (e.g. on Render) */
}
try {
    const cfg = loadConfig();
    const running = await startServer(cfg);
    const shutdown = () => void running.close().then(() => process.exit(0));
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
}
catch (err) {
    if (err instanceof ConfigError) {
        console.error(`Configuration error: ${err.message}`);
    }
    else {
        console.error('Failed to start server:', err.message);
    }
    process.exit(1);
}
