import type { Database } from '../../db/database.js';
import type { OpenSearchProductClient } from './opensearch.client.js';
import { flushProductOutboxBatch, type FlushOutboxResult } from './outbox-sync.js';

export interface OutboxRelayWorkerOptions {
  db: Database;
  searchClient: OpenSearchProductClient;
  pollIntervalMs?: number;
  batchSize?: number;
  maxRetries?: number;
  logger?: {
    info: (msg: string, meta?: Record<string, unknown>) => void;
    warn: (msg: string, meta?: Record<string, unknown>) => void;
    error: (msg: string, meta?: Record<string, unknown>) => void;
  };
}

export interface OutboxRelayWorker {
  start(): void;
  stop(): Promise<void>;
  runOnce(): Promise<FlushOutboxResult>;
}

/**
 * Persistent background outbox relay worker.
 * Polls `outbox_events` using `FOR UPDATE SKIP LOCKED` inside a transaction
 * so multiple API replicas can safely relay events without duplicating work.
 */
export function createOutboxRelayWorker(
  options: OutboxRelayWorkerOptions
): OutboxRelayWorker {
  const pollIntervalMs = options.pollIntervalMs ?? 3000;
  const batchSize = options.batchSize ?? 200;
  const maxRetries = options.maxRetries ?? 5;
  let timer: ReturnType<typeof setInterval> | null = null;
  let running = false;
  let inFlight: Promise<FlushOutboxResult> | null = null;

  async function runOnce(): Promise<FlushOutboxResult> {
    if (!options.searchClient.isEnabled) {
      return { processed: 0, published: 0, retried: 0, failed: 0 };
    }
    if (inFlight) {
      return inFlight;
    }

    inFlight = (async () => {
      try {
        return await options.db.withSystemTransaction(async (tx) => {
          return flushProductOutboxBatch(
            tx,
            options.searchClient,
            batchSize,
            maxRetries
          );
        });
      } catch (err) {
        options.logger?.error('[OUTBOX] Relay batch error', {
          error: err instanceof Error ? err.message : String(err),
        });
        return { processed: 0, published: 0, retried: 0, failed: 0 };
      } finally {
        inFlight = null;
      }
    })();

    return inFlight;
  }

  return {
    start() {
      if (running || !options.searchClient.isEnabled) return;
      running = true;
      void options.searchClient.ensureIndexTemplate().catch((err) => {
        options.logger?.warn('[OUTBOX] Could not ensure OpenSearch index template on startup', {
          error: err instanceof Error ? err.message : String(err),
        });
      });
      timer = setInterval(() => {
        void runOnce();
      }, pollIntervalMs);
      timer.unref?.();
    },

    async stop() {
      running = false;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      if (inFlight) {
        await inFlight;
      }
    },

    runOnce,
  };
}
