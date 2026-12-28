import { Redis } from 'ioredis';
import type { ClientRateLimitInfo, Options, Store } from 'express-rate-limit';

const INCREMENT_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local pttl = redis.call('PTTL', KEYS[1])
return { current, pttl }
`;

/**
 * Distributed Redis-backed store for express-rate-limit using atomic Lua INCR+PEXPIRE.
 * Ensures brute-force and API rate limits hold across multiple horizontally scaled API pods.
 */
export class RedisRateLimitStore implements Store {
  private readonly redis: Redis;
  public readonly prefix: string;
  private windowMs = 15 * 60 * 1000;

  constructor(redisUrl: string, prefix = 'rl:api:') {
    this.prefix = prefix;
    this.redis = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      enableReadyCheck: true,
      lazyConnect: true,
    });
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private fullKey(key: string): string {
    return `${this.prefix}${key}`;
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const result = (await this.redis.eval(
      INCREMENT_LUA,
      1,
      this.fullKey(key),
      String(this.windowMs)
    )) as [number, number];

    const totalHits = Number(result[0] ?? 1);
    const pttl = Number(result[1] ?? this.windowMs);
    const resetTime = new Date(Date.now() + Math.max(pttl, 0));

    return { totalHits, resetTime };
  }

  async decrement(key: string): Promise<void> {
    await this.redis.decr(this.fullKey(key));
  }

  async resetKey(key: string): Promise<void> {
    await this.redis.del(this.fullKey(key));
  }

  async shutdown(): Promise<void> {
    await this.redis.quit();
  }
}
