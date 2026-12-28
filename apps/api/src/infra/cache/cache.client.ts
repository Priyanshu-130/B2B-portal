import { Redis } from 'ioredis';

export interface CacheClient {
  readonly backend: 'redis' | 'memory';
  get<T>(tenantId: string, key: string): Promise<T | null>;
  set<T>(tenantId: string, key: string, value: T, ttlSeconds: number): Promise<void>;
  del(tenantId: string, key: string): Promise<void>;
  invalidatePrefix(tenantId: string, prefix: string): Promise<void>;
  close?(): Promise<void>;
}

interface CacheEntry {
  raw: string;
  expiresAt: number;
}

/**
 * Production Redis 7 cache adapter (`ioredis`) with strict tenant keyspace isolation:
 * all keys are prefixed `t:{tenantId}:{key}` so tenants can never read or evict each other.
 */
export class RedisCacheClient implements CacheClient {
  public readonly backend = 'redis' as const;
  private readonly redis: Redis;

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
    });
  }

  private fullKey(tenantId: string, key: string): string {
    return `t:${tenantId}:${key}`;
  }

  async get<T>(tenantId: string, key: string): Promise<T | null> {
    try {
      const raw = await this.redis.get(this.fullKey(tenantId, key));
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null; // Fail open on cache read error; PostgreSQL remains source of truth
    }
  }

  async set<T>(
    tenantId: string,
    key: string,
    value: T,
    ttlSeconds: number
  ): Promise<void> {
    try {
      await this.redis.set(
        this.fullKey(tenantId, key),
        JSON.stringify(value),
        'EX',
        ttlSeconds
      );
    } catch {
      // Non-fatal cache write failure
    }
  }

  async del(tenantId: string, key: string): Promise<void> {
    try {
      await this.redis.del(this.fullKey(tenantId, key));
    } catch {
      // Non-fatal
    }
  }

  async invalidatePrefix(tenantId: string, prefix: string): Promise<void> {
    try {
      const pattern = `${this.fullKey(tenantId, prefix)}*`;
      let cursor = '0';
      do {
        const [nextCursor, keys] = await this.redis.scan(
          cursor,
          'MATCH',
          pattern,
          'COUNT',
          200
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          await this.redis.del(...keys);
        }
      } while (cursor !== '0');
    } catch {
      // Non-fatal
    }
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}

/**
 * Tenant-isolated in-memory TTL cache used in single-node dev/test when REDIS_URL is unset.
 */
export class TenantNamespacedCache implements CacheClient {
  public readonly backend = 'memory' as const;
  private readonly store = new Map<string, CacheEntry>();
  private readonly maxEntries: number;

  constructor(maxEntries = 10_000) {
    this.maxEntries = maxEntries;
  }

  private fullKey(tenantId: string, key: string): string {
    return `t:${tenantId}:${key}`;
  }

  async get<T>(tenantId: string, key: string): Promise<T | null> {
    const fk = this.fullKey(tenantId, key);
    const entry = this.store.get(fk);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(fk);
      return null;
    }
    return JSON.parse(entry.raw) as T;
  }

  async set<T>(
    tenantId: string,
    key: string,
    value: T,
    ttlSeconds: number
  ): Promise<void> {
    if (this.store.size >= this.maxEntries) {
      const firstKey = this.store.keys().next().value;
      if (firstKey) this.store.delete(firstKey);
    }
    const fk = this.fullKey(tenantId, key);
    this.store.set(fk, {
      raw: JSON.stringify(value),
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async del(tenantId: string, key: string): Promise<void> {
    this.store.delete(this.fullKey(tenantId, key));
  }

  async invalidatePrefix(tenantId: string, prefix: string): Promise<void> {
    const match = this.fullKey(tenantId, prefix);
    for (const k of this.store.keys()) {
      if (k.startsWith(match)) {
        this.store.delete(k);
      }
    }
  }
}

export function createCacheClient(redisUrl?: string): CacheClient {
  if (redisUrl && redisUrl.trim().length > 0) {
    return new RedisCacheClient(redisUrl.trim());
  }
  return new TenantNamespacedCache();
}
