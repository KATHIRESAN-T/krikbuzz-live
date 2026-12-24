import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import WebSocket from 'ws';

// Isolate test run to a fresh temporary SQLite DB with auto-sim disabled so assertions are deterministic
const tmpDb = path.join(os.tmpdir(), `krikbuzz-contract-${Date.now()}.sqlite`);
process.env.SQLITE_PATH = tmpDb;
process.env.DATABASE_URL = '';
process.env.REDIS_URL = '';
process.env.AUTO_SIMULATE = 'false';
process.env.GEMINI_API_KEY = '';
process.env.GROQ_API_KEY = '';
process.env.OPENROUTER_API_KEY = '';
process.env.NODE_ENV = 'test';

const { createServerApp } = await import('../server/index.js');
const { closeDb } = await import('../server/db/index.js');
const { closePubSub } = await import('../server/realtime/pubsub.js');

let server;
let wsHub;
let baseUrl;
let wsBase;
let adminToken;
let fanToken;

async function req(p, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${p}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

before(async () => {
  const created = await createServerApp({ startSim: false });
  server = created.server;
  wsHub = created.wsHub;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
  wsBase = `ws://127.0.0.1:${port}`;
});

after(async () => {
  wsHub?.close();
  await new Promise((resolve) => server?.close(resolve));
  await closePubSub();
  await closeDb();
  for (const suffix of ['', '-shm', '-wal']) {
    if (fs.existsSync(tmpDb + suffix)) fs.unlinkSync(tmpDb + suffix);
  }
});

describe('Required API & WebSocket contract (end-to-end)', () => {
  it('GET /api/health returns { status: "ok" }', async () => {
    const res = await req('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'ok');
  });

  it('M1: signup always enforces role=fan; admin login works; RBAC enforced on /simulate', async () => {
    // Attempt privilege escalation via client-supplied role: 'admin'
    const signup = await req('/api/auth/signup', {
      method: 'POST',
      body: { email: 'newfan@test.com', password: 'Password123', name: 'Test Fan', role: 'admin' },
    });
    assert.equal(signup.status, 201);
    assert.ok(signup.data.token);
    assert.equal(signup.data.user.role, 'fan');
    fanToken = signup.data.token;

    // Duplicate email rejected
    const dup = await req('/api/auth/signup', {
      method: 'POST',
      body: { email: 'newfan@test.com', password: 'Password123', name: 'Dup Fan' },
    });
    assert.equal(dup.status, 409);

    // Admin login
    const adminLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@krikbuzz.live', password: 'Admin@12345' },
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.user.role, 'admin');
    adminToken = adminLogin.data.token;

    // Unauthenticated simulate -> 401
    const unauth = await req('/api/matches/demo/simulate', { method: 'POST', body: {} });
    assert.equal(unauth.status, 401);

    // Fan simulate -> 403
    const forbidden = await req('/api/matches/demo/simulate', { method: 'POST', token: fanToken, body: {} });
    assert.equal(forbidden.status, 403);
  });

  it('M4: predictions allow before over starts, block duplicates, lock after ball 1, score accurately', async () => {
    // Predict Over 1 (before any ball bowled) -> 201
    const pred1 = await req('/api/matches/demo/predictions', {
      method: 'POST',
      token: fanToken,
      body: { innings: 1, over: 1, bucket: '6-10' },
    });
    assert.equal(pred1.status, 201);

    // Duplicate prediction for same over -> 409
    const dupPred = await req('/api/matches/demo/predictions', {
      method: 'POST',
      token: fanToken,
      body: { innings: 1, over: 1, bucket: '11+' },
    });
    assert.equal(dupPred.status, 409);

    // Bowl 1 legal ball of 4 runs -> locks Over 1!
    const sim1 = await req('/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: { runs: 4 },
    });
    assert.equal(sim1.status, 201);
    assert.equal(sim1.data.ball.seq, 1);

    // Late prediction for Over 1 after ball 1 -> 409
    const fan2 = await req('/api/auth/signup', {
      method: 'POST',
      body: { email: 'latefan@test.com', password: 'Password123', name: 'Late Fan' },
    });
    const latePred = await req('/api/matches/demo/predictions', {
      method: 'POST',
      token: fan2.data.token,
      body: { innings: 1, over: 1, bucket: '0-5' },
    });
    assert.equal(latePred.status, 409);

    // Bowl a wide (must NOT advance legal over count!)
    const wide = await req('/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: { extraType: 'wide', runs: 1 },
    });
    assert.equal(wide.data.ball.isLegal, false);
    assert.equal(wide.data.scoreboard.overs, '0.1');
    assert.equal(wide.data.scoreboard.runs, 5);

    // Bowl 5 more legal 1-run balls -> total Over 1 = 4 + 1(wd) + 5 = 10 runs -> bucket "6-10" -> 10 points!
    for (let i = 0; i < 5; i += 1) {
      await req('/api/matches/demo/simulate', {
        method: 'POST',
        token: adminToken,
        body: { runs: 1 },
      });
    }

    const lb = await req('/api/matches/demo/leaderboard');
    assert.equal(lb.status, 200);
    assert.equal(lb.data.leaderboard[0].name, 'Test Fan');
    assert.equal(lb.data.leaderboard[0].points, 10);

    const matches = await req('/api/matches');
    const demo = matches.data.matches.find((m) => m.id === 'demo');
    assert.equal(demo.scoreboard.overs, '1.0');
    assert.equal(demo.scoreboard.runs, 10);
  });

  it('M2 & M3: GET /balls?since=<seq> and WS /ws?matchId=demo&since=<seq> replay strictly in order before live balls', async () => {
    const restReplay = await req('/api/matches/demo/balls?since=3');
    assert.equal(restReplay.status, 200);
    assert.deepEqual(restReplay.data.balls.map((b) => b.seq), [4, 5, 6, 7]);

    // Connect WebSocket requesting replay after seq 4, then emit live seq 8
    const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=4`);
    const receivedBallSeqs = [];

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for WS replay + live ball')), 5000);
      ws.on('open', () => {
        // Trigger a live ball shortly after connect to verify replay-before-live ordering
        setTimeout(() => {
          req('/api/matches/demo/simulate', {
            method: 'POST',
            token: adminToken,
            body: { runs: 6 },
          }).catch(reject);
        }, 80);
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'ball') {
          receivedBallSeqs.push(msg.seq);
          if (receivedBallSeqs.length === 4) {
            clearTimeout(timer);
            resolve();
          }
        }
      });
      ws.on('error', reject);
    });
    ws.close();

    assert.deepEqual(receivedBallSeqs, [5, 6, 7, 8]);
  });

  it('M5: chat blocks abuse with HTTP 422 and enforces 5 messages / 10s rate limit (HTTP 429)', async () => {
    // Abuse blocked with HTTP 422 (does NOT persist)
    const bad = await req('/api/matches/demo/chat', {
      method: 'POST',
      token: fanToken,
      body: { text: 'you are a fucking idiot' },
    });
    assert.equal(bad.status, 422);

    // Send 5 allowed messages rapidly -> all 201
    for (let i = 1; i <= 5; i += 1) {
      const ok = await req('/api/matches/demo/chat', {
        method: 'POST',
        token: fanToken,
        body: { text: `Great shot #${i}!` },
      });
      assert.equal(ok.status, 201);
    }

    // 6th message within 10s -> 429 Too Many Requests!
    const limited = await req('/api/matches/demo/chat', {
      method: 'POST',
      token: fanToken,
      body: { text: 'One more message!' },
    });
    assert.equal(limited.status, 429);
  });

  it('M6b: Ask the match returns verified grounded stats and refuses weather questions', async () => {
    const ask1 = await req('/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'Who is the top scorer?' },
    });
    assert.equal(ask1.status, 200);
    assert.equal(ask1.data.grounded, true);
    assert.equal(ask1.data.refused, false);
    assert.ok(ask1.data.answer.length > 5);

    const ask2 = await req('/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'What is the stadium weather and ticket price?' },
    });
    assert.equal(ask2.status, 200);
    assert.equal(ask2.data.refused, true);
  });

  it('Demo cycle reset preserves strictly monotonically increasing seq', async () => {
    const before = await req('/api/matches/demo/balls?since=0');
    const prevMaxSeq = before.data.balls[before.data.balls.length - 1].seq;

    await req('/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: { action: 'reset' },
    });

    const afterBall = await req('/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: { runs: 2 },
    });
    assert.equal(afterBall.data.ball.seq, prevMaxSeq + 1);
    assert.equal(afterBall.data.scoreboard.runs, 2);
  });
});
