/**
 * Sliding-window rate limiter.
 * - When Redis is connected (G1 multi-instance), uses a Redis ZSET so limits are shared across ALL instances.
 * - Otherwise uses an in-memory timestamp array per key with automatic GC.
 */
export function createRateLimiter({ limit, windowMs, prefix = 'rl', getRedisClient = () => null }) {
  const buckets = new Map();

  // Periodic cleanup of stale in-memory buckets every 60s
  const gc = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const kept = timestamps.filter((ts) => ts > cutoff);
      if (kept.length === 0) buckets.delete(key);
      else buckets.set(key, kept);
    }
  }, 60_000);
  if (typeof gc.unref === 'function') gc.unref();

  return {
    async check(rawKey) {
      const key = `${prefix}:${rawKey}`;
      const now = Date.now();
      const cutoff = now - windowMs;

      const redis = getRedisClient();
      if (redis) {
        try {
          const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;
          const multi = redis.multi();
          multi.zremrangebyscore(key, 0, cutoff);
          multi.zcard(key);
          const preResults = await multi.exec();
          const currentCount = Number(preResults?.[1]?.[1] ?? 0);

          if (currentCount >= limit) {
            const oldest = await redis.zrange(key, 0, 0, 'WITHSCORES');
            const oldestTs = oldest.length >= 2 ? Number(oldest[1]) : now;
            const retryAfterMs = Math.max(250, oldestTs + windowMs - now);
            return {
              allowed: false,
              remaining: 0,
              limit,
              resetMs: retryAfterMs,
              retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
            };
          }

          const addMulti = redis.multi();
          addMulti.zadd(key, now, member);
          addMulti.pexpire(key, windowMs + 1000);
          await addMulti.exec();

          return {
            allowed: true,
            remaining: Math.max(0, limit - (currentCount + 1)),
            limit,
            resetMs: windowMs,
            retryAfterSeconds: 0,
          };
        } catch {
          // Fall through cleanly to in-memory limiter if Redis hiccups
        }
      }

      const prev = buckets.get(key) || [];
      const active = prev.filter((ts) => ts > cutoff);

      if (active.length >= limit) {
        const retryAfterMs = Math.max(250, active[0] + windowMs - now);
        buckets.set(key, active);
        return {
          allowed: false,
          remaining: 0,
          limit,
          resetMs: retryAfterMs,
          retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
        };
      }

      active.push(now);
      buckets.set(key, active);
      return {
        allowed: true,
        remaining: Math.max(0, limit - active.length),
        limit,
        resetMs: windowMs,
        retryAfterSeconds: 0,
      };
    },
  };
}
