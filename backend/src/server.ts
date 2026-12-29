import { createApp } from './app';
import { loadConfig } from './config';
import { createPrismaClient } from './db';
import { createLogger } from './shared/logger';

const config = loadConfig();
const logger = createLogger(config);
const prisma = createPrismaClient(config.databaseUrl);
const app = createApp({ config, prisma, logger });

if (config.nodeEnv === 'production' && !config.cookieSecure) {
  logger.warn(
    'COOKIE_SECURE is false in production: session cookies will be sent over plain HTTP.',
  );
}
if (config.registrationMode === 'open') {
  logger.warn('REGISTRATION_MODE=open: anyone who can reach this server can create an account.');
}

const server = app.listen(config.port, () => {
  logger.info({ port: config.port }, 'FINANSII API listening');
});

function shutdown(signal: string): void {
  logger.info({ signal }, 'Shutting down');
  server.close(() => {
    void prisma.$disconnect().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
