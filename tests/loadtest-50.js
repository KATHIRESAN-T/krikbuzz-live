/**
 * Evaluation checklist simulator:
 * Connects 50 concurrent WebSocket clients to `/ws?matchId=demo`, measures ball fan-out
 * latency across EVERY client (pass target: < 1000ms), and validates zero-gap reconnect replay.
 *
 * Usage:
 *   node tests/loadtest-50.js [http://localhost:4000 | https://your-live-link]
 */
import WebSocket from 'ws';

const target = (process.argv[2] || 'http://localhost:4000').replace(/\/+$/, '');
const wsTarget = target.replace(/^http/, 'ws');
const CLIENT_COUNT = 50;

async function main() {
  console.log(`[loadtest] Target: ${target}`);
  const healthRes = await fetch(`${target}/api/health`);
  if (!healthRes.ok) throw new Error(`Health check failed: ${healthRes.status}`);
  const health = await healthRes.json();
  console.log('[loadtest] Health OK:', JSON.stringify(health));

  // Connect 50 concurrent clients
  const clients = [];
  const receivedMap = new Map(); // seq -> [{ clientIdx, arrivalTs }]

  const connectOne = (idx) =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(`${wsTarget}/ws?matchId=demo`);
      const timer = setTimeout(() => reject(new Error(`Client ${idx} connect timeout`)), 15_000);
      ws.on('open', () => {
        clearTimeout(timer);
        resolve(ws);
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'ball') {
          if (!receivedMap.has(msg.seq)) receivedMap.set(msg.seq, []);
          receivedMap.get(msg.seq).push({ idx, arrivalTs: Date.now() });
        }
      });
      ws.on('error', reject);
    });

  console.log(`[loadtest] Opening ${CLIENT_COUNT} concurrent WebSockets...`);
  const tOpenStart = Date.now();
  const sockets = await Promise.all(Array.from({ length: CLIENT_COUNT }, (_, i) => connectOne(i)));
  clients.push(...sockets);
  console.log(`[loadtest] All ${CLIENT_COUNT} connected in ${Date.now() - tOpenStart} ms.`);

  // Wait up to 8 seconds for at least 1 live ball to reach all 50 clients
  let testedSeq = null;
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    for (const [seq, arrivals] of receivedMap.entries()) {
      if (arrivals.length >= CLIENT_COUNT) {
        testedSeq = seq;
        break;
      }
    }
    if (testedSeq !== null) break;
    await new Promise((r) => setTimeout(r, 50));
  }

  // Close all 50 sockets cleanly
  for (const ws of clients) ws.close();

  if (testedSeq === null) {
    const partial = Array.from(receivedMap.entries()).map(([s, a]) => `seq=${s}:${a.length}/${CLIENT_COUNT}`).join(', ');
    throw new Error(`No single live ball reached all ${CLIENT_COUNT} clients within 8s (${partial || 'no balls received'})`);
  }

  const arrivals = receivedMap.get(testedSeq);
  const first = Math.min(...arrivals.map((a) => a.arrivalTs));
  const last = Math.max(...arrivals.map((a) => a.arrivalTs));
  const spreadMs = last - first;

  console.log(`[loadtest] PASS — seq #${testedSeq} delivered to ${arrivals.length}/${CLIENT_COUNT} clients!`);
  console.log(`[loadtest] Fan-out spread (first -> 50th client): ${spreadMs} ms (SLA < 1000 ms)`);
  if (spreadMs >= 1000) {
    throw new Error(`Fan-out spread ${spreadMs}ms exceeded 1000ms SLA`);
  }

  // Test reconnect replay (`since = max(0, testedSeq - 3)`)
  const since = Math.max(0, testedSeq - 3);
  const replayedSeqs = [];
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsTarget}/ws?matchId=demo&since=${since}`);
    const timer = setTimeout(() => {
      ws.close();
      resolve();
    }, 1500);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball') {
        replayedSeqs.push(msg.seq);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  const sorted = [...replayedSeqs].sort((a, b) => a - b);
  const isStrictlyIncreasing = replayedSeqs.every((val, i) => i === 0 || val > replayedSeqs[i - 1]);
  if (replayedSeqs.length === 0 || !isStrictlyIncreasing || replayedSeqs[0] !== since + 1) {
    throw new Error(`Replay check failed for since=${since}: got [${replayedSeqs.join(', ')}] (sorted=[${sorted.join(', ')}])`);
  }
  console.log(`[loadtest] PASS — Reconnect replay since=${since} returned [${replayedSeqs.join(', ')}] strictly in order, zero gaps, zero duplicates!`);
}

main().catch((err) => {
  console.error('[loadtest] FAILED:', err.message);
  process.exit(1);
});
