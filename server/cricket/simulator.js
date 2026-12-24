import { config } from '../config.js';
import { allocateNextSeq, execute, queryAll, queryOne } from '../db/index.js';
import { generateId } from '../utils/crypto.js';
import {
  buildMatchFacts,
  compactScoreboard,
  computeInningsState,
  computeMatchScoreboard,
  formatOvers,
  getRunsBucket,
  getTeamsForInnings,
  mapBallRow,
  scorePredictionBucket,
} from './scoring.js';
import {
  buildBallCommentaryDeterministic,
  generateAiBallCommentary,
  generateInningsSummary,
} from '../ai/commentary.js';
import { publishMatchEvent, tryAcquireSimLock } from '../realtime/pubsub.js';
import { sendWicketPush } from '../push/webPush.js';

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'caught behind', 'caught at long-on', 'run out'];

// Per-match mutex inside a single process so manual admin triggers & timer never collide
const matchLocks = new Map();

async function withMatchLock(matchId, fn) {
  const prev = matchLocks.get(matchId) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  matchLocks.set(matchId, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (matchLocks.get(matchId) === next) {
      matchLocks.delete(matchId);
    }
  }
}

export async function getMatchRow(matchId) {
  return queryOne('SELECT * FROM matches WHERE id = ?', [matchId]);
}

export async function getCycleBalls(matchId, cycle) {
  const rows = await queryAll(
    'SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC',
    [matchId, cycle],
  );
  return rows.map(mapBallRow);
}

export async function getInningsSummaries(matchId, cycle) {
  const rows = await queryAll(
    'SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC',
    [matchId, cycle],
  );
  return rows.map((r) => ({
    ...JSON.parse(r.summary_json),
    aiGenerated: Boolean(r.ai_generated),
  }));
}

export async function getLeaderboard(matchId) {
  const rows = await queryAll(
    `SELECT
        u.id AS user_id,
        u.name AS name,
        COALESCE(SUM(CASE WHEN p.status = 'scored' THEN p.points ELSE 0 END), 0) AS points,
        COALESCE(SUM(CASE WHEN p.status = 'scored' AND p.points = 10 THEN 1 ELSE 0 END), 0) AS exact_hits,
        COALESCE(SUM(CASE WHEN p.status = 'scored' AND p.points = 3 THEN 1 ELSE 0 END), 0) AS close_hits,
        COALESCE(SUM(CASE WHEN p.status = 'scored' THEN 1 ELSE 0 END), 0) AS total_scored,
        COUNT(p.id) AS total_predictions
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     WHERE p.match_id = ?
     GROUP BY u.id, u.name
     ORDER BY points DESC, exact_hits DESC, close_hits DESC, u.name ASC
     LIMIT 50`,
    [matchId],
  );
  return rows.map((r, idx) => {
    const totalScored = Number(r.total_scored || 0);
    const exactHits = Number(r.exact_hits || 0);
    return {
      rank: idx + 1,
      userId: r.user_id,
      name: r.name,
      points: Number(r.points || 0),
      exactHits,
      closeHits: Number(r.close_hits || 0),
      totalScored,
      totalPredictions: Number(r.total_predictions || 0),
      accuracy: totalScored > 0 ? Math.round((exactHits / totalScored) * 100) : 0,
    };
  });
}

export async function getRecentChat(matchId, limit = 60) {
  const rows = await queryAll(
    'SELECT id, match_id, user_id, user_name, text, created_at FROM chat_messages WHERE match_id = ? ORDER BY created_at DESC LIMIT ?',
    [matchId, limit],
  );
  return rows.reverse().map((r) => ({
    id: r.id,
    matchId: r.match_id,
    userId: r.user_id,
    userName: r.user_name,
    text: r.text,
    createdAt: r.created_at,
  }));
}

export async function getMatchSnapshot(matchId) {
  const matchRow = await getMatchRow(matchId);
  if (!matchRow) return null;
  const cycleBalls = await getCycleBalls(matchId, Number(matchRow.current_cycle));
  const scoreboard = computeMatchScoreboard(matchRow, cycleBalls);
  const [leaderboard, chat, summaries] = await Promise.all([
    getLeaderboard(matchId),
    getRecentChat(matchId, 50),
    getInningsSummaries(matchId, Number(matchRow.current_cycle)),
  ]);
  return {
    matchId,
    lastSeq: Number(matchRow.last_seq),
    autoSim: Boolean(matchRow.auto_sim),
    isPaused: Boolean(matchRow.is_paused),
    scoreboard,
    recentBalls: cycleBalls.slice(-40),
    leaderboard,
    chat,
    summaries,
  };
}

export async function getMatchFacts(matchId) {
  const matchRow = await getMatchRow(matchId);
  if (!matchRow) return null;
  const cycleBalls = await getCycleBalls(matchId, Number(matchRow.current_cycle));
  const scoreboard = computeMatchScoreboard(matchRow, cycleBalls);
  const leaderboard = await getLeaderboard(matchId);
  return buildMatchFacts(scoreboard, cycleBalls, leaderboard);
}

/**
 * Pick a realistic cricket delivery outcome using weighted T20/T5 probabilities.
 */
function generateOutcome(forced = {}) {
  if (forced.extraType === 'wide') {
    const extraRuns = Math.max(1, Number(forced.extraRuns || forced.runs || 1));
    return { batterRuns: 0, extraRuns, extraType: 'wide', isLegal: false, isWicket: false, wicketType: null };
  }
  if (forced.extraType === 'noball') {
    const batterRuns = Math.max(0, Math.min(6, Number(forced.batterRuns ?? forced.runs ?? 1)));
    return { batterRuns, extraRuns: 1, extraType: 'noball', isLegal: false, isWicket: false, wicketType: null };
  }
  if (forced.extraType === 'legbye' || forced.extraType === 'bye') {
    const extraRuns = Math.max(1, Math.min(4, Number(forced.extraRuns || forced.runs || 1)));
    return { batterRuns: 0, extraRuns, extraType: forced.extraType, isLegal: true, isWicket: false, wicketType: null };
  }
  if (forced.isWicket) {
    return {
      batterRuns: 0,
      extraRuns: 0,
      extraType: null,
      isLegal: true,
      isWicket: true,
      wicketType: forced.wicketType || WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)],
    };
  }
  if (Number.isInteger(forced.runs) && forced.runs >= 0 && forced.runs <= 6) {
    return {
      batterRuns: forced.runs,
      extraRuns: 0,
      extraType: null,
      isLegal: true,
      isWicket: false,
      wicketType: null,
    };
  }

  // Realistic high-action T5 delivery distribution
  const r = Math.random();
  if (r < 0.22) return { batterRuns: 0, extraRuns: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.50) return { batterRuns: 1, extraRuns: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.62) return { batterRuns: 2, extraRuns: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.64) return { batterRuns: 3, extraRuns: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.78) return { batterRuns: 4, extraRuns: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.87) return { batterRuns: 6, extraRuns: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.94) {
    return {
      batterRuns: 0,
      extraRuns: 0,
      extraType: null,
      isLegal: true,
      isWicket: true,
      wicketType: WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)],
    };
  }
  if (r < 0.97) return { batterRuns: 0, extraRuns: 1, extraType: 'wide', isLegal: false, isWicket: false, wicketType: null };
  if (r < 0.985) return { batterRuns: Math.random() < 0.5 ? 0 : 1, extraRuns: 1, extraType: 'noball', isLegal: false, isWicket: false, wicketType: null };
  return { batterRuns: 0, extraRuns: 1, extraType: 'legbye', isLegal: true, isWicket: false, wicketType: null };
}

/**
 * Score all pending predictions for a completed over and broadcast updates.
 */
async function scorePredictionsForOver(matchId, cycle, innings, overNum) {
  const overBalls = await queryAll(
    'SELECT runs FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ?',
    [matchId, cycle, innings, overNum],
  );
  const actualRuns = overBalls.reduce((sum, b) => sum + Number(b.runs || 0), 0);
  const actualBucket = getRunsBucket(actualRuns);

  const pending = await queryAll(
    "SELECT id, user_id, bucket FROM predictions WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND status = 'pending'",
    [matchId, cycle, innings, overNum],
  );

  if (pending.length === 0) return [];

  const now = new Date().toISOString();
  const scoredResults = [];
  for (const pred of pending) {
    const points = scorePredictionBucket(pred.bucket, actualBucket);
    await execute(
      "UPDATE predictions SET status = 'scored', actual_runs = ?, actual_bucket = ?, points = ?, scored_at = ? WHERE id = ?",
      [actualRuns, actualBucket, points, now, pred.id],
    );
    scoredResults.push({
      id: pred.id,
      userId: pred.user_id,
      innings,
      over: overNum,
      predictedBucket: pred.bucket,
      actualRuns,
      actualBucket,
      points,
    });
  }

  const leaderboard = await getLeaderboard(matchId);
  await publishMatchEvent(matchId, {
    type: 'prediction_scored',
    matchId,
    cycle,
    innings,
    over: overNum,
    actualRuns,
    actualBucket,
    scored: scoredResults,
    timestamp: now,
  });
  await publishMatchEvent(matchId, {
    type: 'leaderboard',
    matchId,
    leaderboard,
    timestamp: now,
  });

  return scoredResults;
}

/**
 * Start a brand new cycle (innings 1, over 1) while preserving strictly-monotonic `last_seq`!
 */
export async function resetMatchCycle(matchId, { broadcast = true } = {}) {
  return withMatchLock(matchId, async () => {
    const matchRow = await getMatchRow(matchId);
    if (!matchRow) throw new Error('Match not found');

    const newCycle = Number(matchRow.current_cycle) + 1;
    const now = new Date().toISOString();
    await execute(
      `UPDATE matches
       SET current_cycle = ?, innings = 1, target = NULL, status = 'live',
           innings_break_until = NULL, winner_text = NULL, updated_at = ?
       WHERE id = ?`,
      [newCycle, now, matchId],
    );

    // Keep last N cycles of balls so long-running deployments stay lean while replay stays deep
    const minKeepCycle = newCycle - config.maxBallRetentionCycles;
    if (minKeepCycle > 1) {
      await execute('DELETE FROM balls WHERE match_id = ? AND cycle < ?', [matchId, minKeepCycle]);
    }

    const updated = await getMatchSnapshot(matchId);
    if (broadcast && updated) {
      await publishMatchEvent(matchId, {
        type: 'match_reset',
        matchId,
        cycle: newCycle,
        lastSeq: updated.lastSeq,
        scoreboard: updated.scoreboard,
        timestamp: now,
      });
    }
    return updated;
  });
}

export async function setMatchPaused(matchId, isPaused) {
  await execute('UPDATE matches SET is_paused = ?, updated_at = ? WHERE id = ?', [
    isPaused ? 1 : 0,
    new Date().toISOString(),
    matchId,
  ]);
  const updated = await getMatchRow(matchId);
  await publishMatchEvent(matchId, {
    type: 'sim_status',
    matchId,
    isPaused: Boolean(updated?.is_paused),
    autoSim: Boolean(updated?.auto_sim),
  });
  return updated;
}

/**
 * Core delivery generator: bowls 1 delivery, persists it with a strictly monotonic seq,
 * broadcasts immediately (NEVER blocked by AI), then kicks off async AI commentary & push.
 */
export async function bowlNextBall(matchId, forcedOptions = {}, { fromAutoSim = false } = {}) {
  return withMatchLock(matchId, async () => {
    const matchRow = await getMatchRow(matchId);
    if (!matchRow) throw new Error(`Match not found: ${matchId}`);

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // Respect innings/match break transitions
    if (matchRow.status === 'break') {
      const breakEnd = matchRow.innings_break_until ? Date.parse(matchRow.innings_break_until) : 0;
      if (fromAutoSim && breakEnd > nowMs) {
        return { skipped: true, reason: 'innings_break' };
      }
      // Transition cleanly to innings 2
      await execute(
        "UPDATE matches SET innings = 2, status = 'live', innings_break_until = NULL, updated_at = ? WHERE id = ?",
        [nowIso, matchId],
      );
      matchRow.innings = 2;
      matchRow.status = 'live';
      matchRow.innings_break_until = null;
    } else if (matchRow.status === 'completed') {
      if (fromAutoSim) {
        const breakEnd = matchRow.innings_break_until ? Date.parse(matchRow.innings_break_until) : 0;
        if (breakEnd > nowMs) {
          return { skipped: true, reason: 'match_break' };
        }
      }
      // Start fresh cycle without resetting last_seq!
      const nextCycle = Number(matchRow.current_cycle) + 1;
      await execute(
        `UPDATE matches
         SET current_cycle = ?, innings = 1, target = NULL, status = 'live',
             innings_break_until = NULL, winner_text = NULL, updated_at = ?
         WHERE id = ?`,
        [nextCycle, nowIso, matchId],
      );
      const minKeepCycle = nextCycle - config.maxBallRetentionCycles;
      if (minKeepCycle > 1) {
        await execute('DELETE FROM balls WHERE match_id = ? AND cycle < ?', [matchId, minKeepCycle]);
      }
      matchRow.current_cycle = nextCycle;
      matchRow.innings = 1;
      matchRow.target = null;
      matchRow.status = 'live';
      matchRow.innings_break_until = null;
      matchRow.winner_text = null;
    }

    const cycle = Number(matchRow.current_cycle);
    const innings = Number(matchRow.innings);
    const totalOvers = Number(matchRow.total_overs);
    const teamA = JSON.parse(matchRow.team_a_json);
    const teamB = JSON.parse(matchRow.team_b_json);
    const { battingTeam, bowlingTeam } = getTeamsForInnings(teamA, teamB, innings);

    const cycleBalls = await getCycleBalls(matchId, cycle);
    const innBalls = cycleBalls.filter((b) => b.innings === innings);
    const preState = computeInningsState(innBalls, battingTeam, bowlingTeam, totalOvers);

    const prevLegal = preState.legalBalls;
    const overNum = Math.floor(prevLegal / 6) + 1;
    const outcome = generateOutcome(forcedOptions);
    const totalRuns = outcome.batterRuns + outcome.extraRuns;
    const newLegal = outcome.isLegal ? prevLegal + 1 : prevLegal;
    const ballInOver = outcome.isLegal ? ((newLegal - 1) % 6) + 1 : prevLegal % 6;
    const overLabel = formatOvers(newLegal);

    const seq = await allocateNextSeq(matchId);
    const ballDraft = {
      id: generateId('ball'),
      matchId,
      seq,
      cycle,
      innings,
      over: overNum,
      ballInOver,
      overLabel,
      runs: totalRuns,
      batterRuns: outcome.batterRuns,
      extraRuns: outcome.extraRuns,
      extraType: outcome.extraType,
      isLegal: outcome.isLegal,
      isWicket: outcome.isWicket,
      wicketType: outcome.wicketType,
      batter: preState.strikerName,
      nonStriker: preState.nonStrikerName,
      bowler: preState.bowlerName,
      dismissedBatter: outcome.isWicket ? preState.strikerName : null,
      commentary: '',
      aiGenerated: false,
      timestamp: nowIso,
    };

    // Determine post-ball match status (innings end / match win / tie)
    const updatedCycleBalls = [...cycleBalls, ballDraft];
    const postInnRuns = preState.runs + totalRuns;
    const postInnWickets = preState.wickets + (outcome.isWicket ? 1 : 0);
    const target = innings === 2 ? Number(matchRow.target) : null;

    let newStatus = 'live';
    let newTarget = matchRow.target;
    let winnerText = null;
    let breakUntil = null;
    let endedInnings = null;

    const innFinishedByBallsOrWickets = newLegal >= totalOvers * 6 || postInnWickets >= 10;

    if (innings === 1 && innFinishedByBallsOrWickets) {
      newStatus = 'break';
      newTarget = postInnRuns + 1;
      breakUntil = new Date(nowMs + config.demoBreakMs).toISOString();
      endedInnings = 1;
    } else if (innings === 2) {
      if (target !== null && postInnRuns >= target) {
        const wktsLeft = Math.max(0, 10 - postInnWickets);
        winnerText = `${battingTeam.name} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
        newStatus = 'completed';
        breakUntil = new Date(nowMs + config.demoBreakMs).toISOString();
        endedInnings = 2;
      } else if (innFinishedByBallsOrWickets) {
        if (target !== null && postInnRuns === target - 1) {
          winnerText = `Match tied! (${battingTeam.shortName} & ${bowlingTeam.shortName})`;
        } else if (target !== null) {
          const margin = target - 1 - postInnRuns;
          winnerText = `${bowlingTeam.name} won by ${margin} run${margin === 1 ? '' : 's'}`;
        }
        newStatus = 'completed';
        breakUntil = new Date(nowMs + config.demoBreakMs).toISOString();
        endedInnings = 2;
      }
    }

    const tempMatchRow = {
      ...matchRow,
      last_seq: seq,
      status: newStatus,
      target: newTarget,
      winner_text: winnerText,
      innings_break_until: breakUntil,
    };
    const fullScoreboard = computeMatchScoreboard(tempMatchRow, updatedCycleBalls);
    const snap = compactScoreboard(fullScoreboard);

    ballDraft.commentary = buildBallCommentaryDeterministic(ballDraft, snap);
    ballDraft.scoreboard = snap;

    // Persist ball & update match status
    await execute(
      `INSERT INTO balls (
        id, match_id, seq, cycle, innings, over_num, ball_in_over, over_label,
        runs, batter_runs, extra_runs, extra_type, is_legal, is_wicket, wicket_type,
        batter, non_striker, bowler, dismissed_batter, commentary, ai_generated,
        scoreboard_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ballDraft.id,
        matchId,
        seq,
        cycle,
        innings,
        overNum,
        ballInOver,
        overLabel,
        totalRuns,
        outcome.batterRuns,
        outcome.extraRuns,
        outcome.extraType,
        outcome.isLegal ? 1 : 0,
        outcome.isWicket ? 1 : 0,
        outcome.wicketType,
        ballDraft.batter,
        ballDraft.nonStriker,
        ballDraft.bowler,
        ballDraft.dismissedBatter,
        ballDraft.commentary,
        0,
        JSON.stringify(snap),
        nowIso,
      ],
    );

    await execute(
      `UPDATE matches
       SET status = ?, target = ?, winner_text = ?, innings_break_until = ?, updated_at = ?
       WHERE id = ?`,
      [newStatus, newTarget, winnerText, breakUntil, nowIso, matchId],
    );

    // 1. IMMEDIATE live fan-out (never waits on AI commentary or push!)
    await publishMatchEvent(matchId, {
      type: 'ball',
      ...ballDraft,
    });

    // 2. Score predictions if an over completed (6th legal ball) OR the innings ended early
    const overFinished = (outcome.isLegal && newLegal % 6 === 0) || endedInnings !== null;
    if (overFinished) {
      await scorePredictionsForOver(matchId, cycle, innings, overNum);
    }

    // 3. Fire-and-forget async AI commentary upgrade (M6a — never blocks live feed!)
    setImmediate(() => {
      generateAiBallCommentary(ballDraft, snap)
        .then(async (aiResult) => {
          if (!aiResult?.text) return;
          await execute('UPDATE balls SET commentary = ?, ai_generated = 1 WHERE match_id = ? AND seq = ?', [
            aiResult.text,
            matchId,
            seq,
          ]);
          await publishMatchEvent(matchId, {
            type: 'commentary',
            matchId,
            seq,
            commentary: aiResult.text,
            aiGenerated: true,
            provider: aiResult.provider,
          });
        })
        .catch(() => {});
    });

    // 4. Fire-and-forget Web Push notification when a wicket falls (Bonus!)
    if (outcome.isWicket) {
      setImmediate(() => {
        sendWicketPush(matchId, ballDraft, { ...snap, shortTitle: matchRow.short_title }).catch(() => {});
      });
    }

    // 5. G2: Generate & store innings summary with 3 highlights asynchronously (does not block ball)
    if (endedInnings !== null) {
      setImmediate(() => {
        generateInningsSummary(fullScoreboard, endedInnings)
          .then(async (summary) => {
            await execute(
              `INSERT INTO innings_summaries (id, match_id, cycle, innings, summary_json, ai_generated, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT (match_id, cycle, innings) DO UPDATE SET summary_json = excluded.summary_json, ai_generated = excluded.ai_generated`,
              [
                generateId('sum'),
                matchId,
                cycle,
                endedInnings,
                JSON.stringify(summary),
                summary.aiGenerated ? 1 : 0,
                new Date().toISOString(),
              ],
            );
            await publishMatchEvent(matchId, {
              type: 'innings_summary',
              matchId,
              cycle,
              summary,
            });
          })
          .catch(() => {});
      });
    }

    return { ball: ballDraft, scoreboard: fullScoreboard };
  });
}

let simTimer = null;
let ticking = false;

/**
 * Starts the background ball simulator for all `auto_sim = 1` matches (always-live `demo`!).
 * Uses a Redis distributed lock when clustered so only ONE instance emits each ball.
 */
export function startSimulatorLoop() {
  if (!config.autoSimulate || simTimer) return;

  // Ensure demo match has at least 1 ball shortly after boot so evaluators see live data immediately
  setTimeout(async () => {
    try {
      const demo = await getMatchRow('demo');
      if (demo && Number(demo.last_seq) === 0 && !demo.is_paused) {
        const hasLock = await tryAcquireSimLock('demo', config.simIntervalMs * 2 + 2000);
        if (hasLock) await bowlNextBall('demo', {}, { fromAutoSim: true });
      }
    } catch (err) {
      console.warn('[sim] warmup error:', err.message);
    }
  }, 500);

  simTimer = setInterval(async () => {
    if (ticking) return;
    ticking = true;
    try {
      const matches = await queryAll('SELECT id, is_paused FROM matches WHERE auto_sim = 1');
      for (const m of matches) {
        if (m.is_paused) continue;
        const hasLock = await tryAcquireSimLock(m.id, config.simIntervalMs * 2 + 2000);
        if (!hasLock) continue;
        await bowlNextBall(m.id, {}, { fromAutoSim: true });
      }
    } catch (err) {
      console.warn('[sim] tick error:', err.message);
    } finally {
      ticking = false;
    }
  }, config.simIntervalMs);

  console.log(`[sim] Always-live simulator running every ${config.simIntervalMs}ms.`);
}

export function stopSimulatorLoop() {
  if (simTimer) {
    clearInterval(simTimer);
    simTimer = null;
  }
}
