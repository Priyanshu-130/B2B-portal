import crypto from 'node:crypto';
import { Redis } from 'ioredis';

export interface EnqueuedJob<T = unknown> {
  id: string;
  jobType: string;
  tenantId: string;
  payload: T;
  attempts: number;
  enqueuedAt: string;
}

export type JobHandler<T = unknown> = (payload: T) => Promise<void>;

export interface JobQueue {
  readonly backend: 'redis' | 'memory';
  registerHandler<T>(jobType: string, handler: JobHandler<T>): void;
  enqueue<T>(jobType: string, tenantId: string, payload: T): Promise<string>;
  start(): void;
  stop(): Promise<void>;
}

/**
 * In-memory async queue for single-node dev/test environments where REDIS_URL is unset.
 */
export class InMemoryJobQueue implements JobQueue {
  public readonly backend = 'memory' as const;
  private readonly handlers = new Map<string, JobHandler<unknown>>();

  registerHandler<T>(jobType: string, handler: JobHandler<T>): void {
    this.handlers.set(jobType, handler as JobHandler<unknown>);
  }

  async enqueue<T>(jobType: string, _tenantId: string, payload: T): Promise<string> {
    const id = crypto.randomUUID();
    const handler = this.handlers.get(jobType);
    if (!handler) {
      throw new Error(`No handler registered for job type: ${jobType}`);
    }
    setImmediate(() => {
      handler(payload).catch(() => {
        // Domain handlers record their own failure status in PostgreSQL
      });
    });
    return id;
  }

  start(): void {
    // No background polling needed for in-memory mode
  }

  async stop(): Promise<void> {
    // Nothing to close
  }
}

/**
 * Persistent Redis-backed reliable job queue using LPUSH + BRPOPLPUSH + DLQ.
 * Ensures in-flight CSV/Tally import jobs survive API restarts and scale across replicas.
 */
export class RedisJobQueue implements JobQueue {
  public readonly backend = 'redis' as const;
  private readonly publisher: Redis;
  private readonly consumer: Redis;
  private readonly handlers = new Map<string, JobHandler<unknown>>();
  private readonly maxAttempts: number;
  private running = false;
  private loopPromise: Promise<void> | null = null;

  constructor(redisUrl: string, maxAttempts = 3) {
    this.maxAttempts = maxAttempts;
    this.publisher = new Redis(redisUrl, {
      maxRetriesPerRequest: 2,
      lazyConnect: true,
    });
    this.consumer = new Redis(redisUrl, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
  }

  private queueKey(): string {
    return 'b2b:jobs:pending';
  }

  private processingKey(): string {
    return 'b2b:jobs:processing';
  }

  private dlqKey(): string {
    return 'b2b:jobs:dlq';
  }

  registerHandler<T>(jobType: string, handler: JobHandler<T>): void {
    this.handlers.set(jobType, handler as JobHandler<unknown>);
  }

  async enqueue<T>(jobType: string, tenantId: string, payload: T): Promise<string> {
    const job: EnqueuedJob<T> = {
      id: crypto.randomUUID(),
      jobType,
      tenantId,
      payload,
      attempts: 0,
      enqueuedAt: new Date().toISOString(),
    };
    await this.publisher.lpush(this.queueKey(), JSON.stringify(job));
    return job.id;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.loopPromise = this.pollLoop();
  }

  private async pollLoop(): Promise<void> {
    while (this.running) {
      try {
        const raw = await this.consumer.brpoplpush(
          this.queueKey(),
          this.processingKey(),
          2
        );
        if (!raw) continue;

        let job: EnqueuedJob;
        try {
          job = JSON.parse(raw) as EnqueuedJob;
        } catch {
          await this.publisher.lrem(this.processingKey(), 1, raw);
          continue;
        }

        const handler = this.handlers.get(job.jobType);
        if (!handler) {
          await this.publisher.lpush(this.dlqKey(), raw);
          await this.publisher.lrem(this.processingKey(), 1, raw);
          continue;
        }

        try {
          await handler(job.payload);
          await this.publisher.lrem(this.processingKey(), 1, raw);
        } catch {
          await this.publisher.lrem(this.processingKey(), 1, raw);
          const nextAttempts = (job.attempts ?? 0) + 1;
          const updated = JSON.stringify({ ...job, attempts: nextAttempts });
          if (nextAttempts < this.maxAttempts) {
            await this.publisher.lpush(this.queueKey(), updated);
          } else {
            await this.publisher.lpush(this.dlqKey(), updated);
          }
        }
      } catch {
        if (!this.running) break;
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.loopPromise) {
      await this.loopPromise.catch(() => undefined);
    }
    await Promise.allSettled([this.publisher.quit(), this.consumer.quit()]);
  }
}

export function createJobQueue(redisUrl?: string): JobQueue {
  if (redisUrl && redisUrl.trim().length > 0) {
    return new RedisJobQueue(redisUrl.trim());
  }
  return new InMemoryJobQueue();
}
