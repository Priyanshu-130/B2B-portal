import 'dotenv/config';
import { loadConfig } from './config/env.js';
import { createPgDatabase, verifyNonSuperuserRuntimeRole } from './db/database.js';
import { createApp } from './app.js';
import { OpenSearchProductClient } from './infra/search/opensearch.client.js';
import { createOutboxRelayWorker } from './infra/search/outbox-worker.js';

async function bootstrap() {
  const config = loadConfig(process.env);
  if (!config.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL environment variable is required to start the API server.'
    );
  }

  const db = createPgDatabase(config.DATABASE_URL, config.DATABASE_SSL);

  // Enforce non-superuser NOBYPASSRLS runtime DB role in production.
  // Schema migrations are executed separately via `npm run migrate`.
  if (config.NODE_ENV === 'production') {
    await verifyNonSuperuserRuntimeRole(db);
  }

  const app = createApp({ db, config });

  // Persistent OpenSearch transactional outbox relay worker
  const searchClient = new OpenSearchProductClient({
    url: config.OPENSEARCH_URL,
    index: config.OPENSEARCH_INDEX,
    username: config.OPENSEARCH_USERNAME,
    password: config.OPENSEARCH_PASSWORD,
  });
  const outboxWorker = createOutboxRelayWorker({
    db,
    searchClient,
    pollIntervalMs: config.OUTBOX_POLL_INTERVAL_MS,
    logger: {
      info: (msg, meta) => console.log(msg, meta ?? ''),
      warn: (msg, meta) => console.warn(msg, meta ?? ''),
      error: (msg, meta) => console.error(msg, meta ?? ''),
    },
  });
  if (config.OUTBOX_RELAY_ENABLED && searchClient.isEnabled) {
    outboxWorker.start();
    console.log(
      `[OUTBOX] OpenSearch relay worker started (poll=${config.OUTBOX_POLL_INTERVAL_MS}ms)`
    );
  }

  const server = app.listen(config.PORT, () => {
    console.log(
      `[API] B2B Distribution API listening on port ${config.PORT} (${config.NODE_ENV})`
    );
  });

  const shutdown = async () => {
    await outboxWorker.stop();
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[API] Fatal startup error:', err);
  process.exit(1);
});
