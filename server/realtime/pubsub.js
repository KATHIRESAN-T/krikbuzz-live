import { EventEmitter } from 'node:events';
import Redis from 'ioredis';
import { config } from '../config.js';

/**
 * Pub/Sub abstraction for G1 (scaling the WebSocket hub across 2+ instances).
 * - With REDIS_URL: uses Redis Pub/Sub so a ball/chat generated on instance-1 fans out
 *   to fans connected to instance-2 (and vice versa).
 * - Without REDIS_URL: falls back seamlessly to an in-process EventEmitter.
 */
const localBus = new EventEmitter();
localBus.setMaxListeners(100);

let pubClient = null;
let subClient = null;
let redisReady = false;
const handlers = new Set();

export async function initPubSub() {
  if (!config.redisUrl) {
    console.log('[pubsub] REDIS_URL not set — using local in-process event bus.');
    return { mode: 'memory' };
  }

  const opts = {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    lazyConnect: true,
    retryStrategy: (times) => Math.min(times * 500, 5000),
  };

  pubClient = new Redis(config.redisUrl, opts);
  subClient = new Redis(config.redisUrl, opts);

  pubClient.on('error', (err) => console.warn('[redis:pub] error:', err.message));
  subClient.on('error', (err) => console.warn('[redis:sub] error:', err.message));

  await Promise.all([pubClient.connect(), subClient.connect()]);
  await subClient.psubscribe('krikbuzz:events:*');

  subClient.on('pmessage', (_pattern, channel, message) => {
    try {
      const matchId = channel.replace('krikbuzz:events:', '');
      const event = JSON.parse(message);
      for (const fn of handlers) fn(matchId, event);
    } catch (err) {
      console.warn('[redis:sub] bad payload:', err.message);
    }
  });

  redisReady = true;
  console.log(`[pubsub] Redis Pub/Sub connected (instance=${config.instanceId}).`);
  return { mode: 'redis' };
}

export function getPubSubMode() {
  return redisReady ? 'redis' : 'memory';
}

export function getRedisClient() {
  return redisReady ? pubClient : null;
}

export function subscribeMatchEvents(handler) {
  handlers.add(handler);
  const localFn = (matchId, event) => handler(matchId, event);
  localBus.on('event', localFn);
  return () => {
    handlers.delete(handler);
    localBus.off('event', localFn);
  };
}

export async function publishMatchEvent(matchId, event) {
  if (redisReady && pubClient) {
    try {
      await pubClient.publish(`krikbuzz:events:${matchId}`, JSON.stringify(event));
      return;
    } catch (err) {
      console.warn('[pubsub] Redis publish failed, delivering locally:', err.message);
    }
  }
  localBus.emit('event', matchId, event);
}

/**
 * Distributed lock for the always-live `demo` simulator so that when 2+ instances
 * run behind Redis, ONLY ONE instance generates each ball (zero duplicate seqs).
 */
export async function tryAcquireSimLock(matchId, ttlMs = 5000) {
  if (!redisReady || !pubClient) return true;
  const key = `krikbuzz:simlock:${matchId}`;
  try {
    const current = await pubClient.get(key);
    if (current === config.instanceId) {
      await pubClient.pexpire(key, ttlMs);
      return true;
    }
    const ok = await pubClient.set(key, config.instanceId, 'PX', ttlMs, 'NX');
    return ok === 'OK';
  } catch {
    return false;
  }
}

export async function closePubSub() {
  redisReady = false;
  if (subClient) {
    await subClient.quit().catch(() => {});
    subClient = null;
  }
  if (pubClient) {
    await pubClient.quit().catch(() => {});
    pubClient = null;
  }
}
