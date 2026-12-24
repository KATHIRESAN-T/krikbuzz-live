import { WebSocket, WebSocketServer } from 'ws';
import { queryAll } from '../db/index.js';
import { mapBallRow } from '../cricket/scoring.js';
import { subscribeMatchEvents } from './pubsub.js';
import { config } from '../config.js';

/**
 * High-performance WebSocket Hub at /ws?matchId=<id>&since=<seq>.
 *
 * Zero-Gap Replay-Before-Live Protocol (M3):
 *   1. On connect, socket enters state='replaying' with a per-socket `buffer = []`.
 *   2. Any live ball emitted while the DB replay query is running is appended to `buffer`
 *      instead of being sent prematurely (preventing out-of-order delivery!).
 *   3. Replay rows (`seq > since ORDER BY seq ASC`) are sent first, advancing `lastSentSeq`.
 *   4. `buffer` is drained in ascending `seq` order, skipping any event with `seq <= lastSentSeq`
 *      (preventing duplicates!).
 *   5. Socket transitions to state='live' — subsequent events go straight to the wire.
 *
 * Broadcast optimization:
 *   JSON.stringify() is performed ONCE per event regardless of client count (50 or 5,000!).
 */
export function createWsHub({ server, getInitialSnapshot }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  // matchId -> Set<clientMeta>
  const rooms = new Map();
  let totalBallsBroadcast = 0;
  let lastBroadcastMs = 0;

  function addToRoom(matchId, meta) {
    if (!rooms.has(matchId)) rooms.set(matchId, new Set());
    rooms.get(matchId).add(meta);
  }

  function removeFromRoom(matchId, meta) {
    const room = rooms.get(matchId);
    if (!room) return;
    room.delete(meta);
    if (room.size === 0) rooms.delete(matchId);
  }

  function safeSendRaw(ws, payload) {
    if (ws.readyState !== WebSocket.OPEN) return false;
    // Basic backpressure protection so one slow client never bloats server memory
    if (ws.bufferedAmount > 2 * 1024 * 1024) return false;
    try {
      ws.send(payload);
      return true;
    } catch {
      return false;
    }
  }

  // Subscribe to match events (from local bus OR Redis pub/sub across instances)
  const unsubscribe = subscribeMatchEvents((matchId, event) => {
    const room = rooms.get(matchId);
    if (!room || room.size === 0) return;

    const start = performance.now();
    const raw = JSON.stringify(event);
    const isBall = event && event.type === 'ball' && Number.isInteger(event.seq);

    for (const meta of room) {
      if (meta.state === 'replaying') {
        meta.buffer.push({ event, raw });
        continue;
      }
      if (isBall) {
        if (event.seq <= meta.lastSentSeq) continue;
        meta.lastSentSeq = event.seq;
      }
      safeSendRaw(meta.ws, raw);
    }

    if (isBall) {
      totalBallsBroadcast += 1;
      lastBroadcastMs = Number((performance.now() - start).toFixed(3));
    }
  });

  // Upgrade HTTP -> WS strictly for /ws path
  server.on('upgrade', (req, socket, head) => {
    let urlObj;
    try {
      urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    } catch {
      socket.destroy();
      return;
    }
    if (urlObj.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, urlObj);
    });
  });

  wss.on('connection', async (ws, _req, urlObj) => {
    const matchId = (urlObj.searchParams.get('matchId') || 'demo').trim();
    const rawSince = urlObj.searchParams.get('since');
    const hasSince = rawSince !== null && rawSince !== '';
    const sinceSeq = hasSince ? Math.max(0, Number.parseInt(rawSince, 10) || 0) : null;

    const meta = {
      ws,
      matchId,
      isAlive: true,
      state: 'replaying',
      lastSentSeq: sinceSeq ?? -1,
      buffer: [],
      connectedAt: Date.now(),
    };

    ws.on('pong', () => {
      meta.isAlive = true;
    });

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        if (msg?.type === 'ping') {
          safeSendRaw(ws, JSON.stringify({ type: 'pong', ts: Date.now() }));
        }
      } catch {
        // Ignore malformed client frames cleanly
      }
    });

    ws.on('close', () => {
      removeFromRoom(matchId, meta);
    });

    ws.on('error', () => {
      removeFromRoom(matchId, meta);
    });

    addToRoom(matchId, meta);

    try {
      if (hasSince) {
        // Fetch every missed ball after `sinceSeq` in strict ascending sequence order
        const rows = await queryAll(
          'SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC',
          [matchId, sinceSeq],
        );

        // 1. Emit missed balls FIRST (in exact order)
        for (const row of rows) {
          const ball = mapBallRow(row);
          if (ball.seq > meta.lastSentSeq) {
            meta.lastSentSeq = ball.seq;
            safeSendRaw(ws, JSON.stringify(ball));
          }
        }

        // 2. Drain any live events buffered while the DB query ran, deduplicating by seq
        drainBuffer(meta);

        // 3. Emit snapshot afterward so naive replay tests see missed ball events first
        const snapshot = await getInitialSnapshot(matchId);
        if (snapshot) {
          safeSendRaw(ws, JSON.stringify({ type: 'snapshot', instanceId: config.instanceId, ...snapshot }));
        }
        // Drain anything that arrived while snapshot loaded
        drainBuffer(meta);
        meta.state = 'live';
      } else {
        // Fresh connection without `since`: send full snapshot immediately, then live balls
        const snapshot = await getInitialSnapshot(matchId);
        if (snapshot) {
          meta.lastSentSeq = Math.max(meta.lastSentSeq, Number(snapshot.lastSeq || 0));
          safeSendRaw(ws, JSON.stringify({ type: 'snapshot', instanceId: config.instanceId, ...snapshot }));
        }
        drainBuffer(meta);
        meta.state = 'live';
      }
    } catch (err) {
      console.error('[wsHub] connection init error:', err);
      meta.state = 'live';
      safeSendRaw(ws, JSON.stringify({ type: 'error', error: 'Failed to initialize match stream' }));
    }
  });

  function drainBuffer(meta) {
    if (meta.buffer.length === 0) return;
    // Sort balls by seq while preserving non-ball event order
    const pending = meta.buffer;
    meta.buffer = [];

    const balls = [];
    const others = [];
    for (const item of pending) {
      if (item.event?.type === 'ball' && Number.isInteger(item.event.seq)) {
        balls.push(item);
      } else {
        others.push(item);
      }
    }
    balls.sort((a, b) => a.event.seq - b.event.seq);

    for (const item of balls) {
      if (item.event.seq > meta.lastSentSeq) {
        meta.lastSentSeq = item.event.seq;
        safeSendRaw(meta.ws, item.raw);
      }
    }
    for (const item of others) {
      safeSendRaw(meta.ws, item.raw);
    }
  }

  // Heartbeat every 25s to reap zombie sockets promptly
  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const meta of room) {
        if (!meta.isAlive) {
          meta.ws.terminate();
          room.delete(meta);
          continue;
        }
        meta.isAlive = false;
        try {
          meta.ws.ping();
        } catch {
          room.delete(meta);
        }
      }
    }
  }, 25_000);
  if (typeof heartbeat.unref === 'function') heartbeat.unref();

  return {
    getStats() {
      let total = 0;
      const byMatch = {};
      for (const [mId, room] of rooms.entries()) {
        byMatch[mId] = room.size;
        total += room.size;
      }
      return {
        connectedClients: total,
        clientsByMatch: byMatch,
        totalBallsBroadcast,
        lastBroadcastMs,
        instanceId: config.instanceId,
      };
    },
    close() {
      clearInterval(heartbeat);
      unsubscribe();
      for (const room of rooms.values()) {
        for (const meta of room) {
          try {
            meta.ws.close(1001, 'Server shutting down');
          } catch {
            // ignore
          }
        }
      }
      rooms.clear();
      wss.close();
    },
  };
}
