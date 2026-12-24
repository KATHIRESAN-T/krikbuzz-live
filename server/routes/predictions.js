import express from 'express';
import { execute, queryAll, queryOne } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { getLeaderboard, getMatchRow } from '../cricket/simulator.js';
import { generateId } from '../utils/crypto.js';
import { parsePositiveInt, VALID_BUCKETS } from '../utils/validation.js';

const router = express.Router();

// POST /api/matches/:id/predictions { innings, over, bucket }
router.post('/:id/predictions', requireAuth, async (req, res) => {
  try {
    const matchId = req.params.id;
    const match = await getMatchRow(matchId);
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }

    const innings = parsePositiveInt(req.body?.innings);
    const over = parsePositiveInt(req.body?.over);
    const bucket = String(req.body?.bucket || '').trim();

    if (!innings || (innings !== 1 && innings !== 2)) {
      return res.status(400).json({ error: 'Field "innings" must be 1 or 2.' });
    }
    if (!over || over > Number(match.total_overs)) {
      return res.status(400).json({ error: `Field "over" must be between 1 and ${match.total_overs}.` });
    }
    if (!VALID_BUCKETS.includes(bucket)) {
      return res.status(400).json({ error: 'Field "bucket" must be one of "0-5", "6-10", or "11+".' });
    }

    const cycle = Number(match.current_cycle);
    const currentInnings = Number(match.innings);

    // Lock check 1: match already finished or past this innings
    if (match.status === 'completed') {
      return res.status(409).json({ error: 'This match cycle is completed; wait for the next cycle to predict.' });
    }
    if (innings < currentInnings || (innings === 1 && match.status === 'break')) {
      return res.status(409).json({ error: `Predictions for innings ${innings}, over ${over} are locked.` });
    }

    // Lock check 2: has ANY delivery already been bowled in this (cycle, innings, over)?
    const startedBall = await queryOne(
      'SELECT seq FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? LIMIT 1',
      [matchId, cycle, innings, over],
    );
    if (startedBall) {
      return res.status(409).json({
        error: `Predictions for innings ${innings}, over ${over} are locked because the over has already started.`,
        locked: true,
      });
    }

    // Duplicate check (also enforced atomically by DB UNIQUE constraint!)
    const existing = await queryOne(
      'SELECT id FROM predictions WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND user_id = ?',
      [matchId, cycle, innings, over, req.user.id],
    );
    if (existing) {
      return res.status(409).json({
        error: 'You already submitted a prediction for this over.',
        duplicate: true,
      });
    }

    const id = generateId('pred');
    const now = new Date().toISOString();
    await execute(
      `INSERT INTO predictions (id, match_id, cycle, innings, over_num, user_id, bucket, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [id, matchId, cycle, innings, over, req.user.id, bucket, now],
    );

    return res.status(201).json({
      prediction: {
        id,
        matchId,
        cycle,
        innings,
        over,
        userId: req.user.id,
        bucket,
        status: 'pending',
        createdAt: now,
      },
    });
  } catch (err) {
    if (/unique|constraint/i.test(err?.message || '')) {
      return res.status(409).json({ error: 'You already submitted a prediction for this over.', duplicate: true });
    }
    console.error('[predictions:create]', err);
    return res.status(500).json({ error: 'Failed to save prediction.' });
  }
});

// GET /api/matches/:id/predictions/me — logged-in fan's own predictions history
router.get('/:id/predictions/me', requireAuth, async (req, res) => {
  try {
    const rows = await queryAll(
      `SELECT * FROM predictions
       WHERE match_id = ? AND user_id = ?
       ORDER BY created_at DESC LIMIT 30`,
      [req.params.id, req.user.id],
    );
    return res.json({
      predictions: rows.map((r) => ({
        id: r.id,
        matchId: r.match_id,
        cycle: Number(r.cycle),
        innings: Number(r.innings),
        over: Number(r.over_num),
        bucket: r.bucket,
        status: r.status,
        actualRuns: r.actual_runs !== null ? Number(r.actual_runs) : null,
        actualBucket: r.actual_bucket || null,
        points: r.points !== null ? Number(r.points) : null,
        createdAt: r.created_at,
        scoredAt: r.scored_at || null,
      })),
    });
  } catch (err) {
    console.error('[predictions:me]', err);
    return res.status(500).json({ error: 'Failed to load your predictions.' });
  }
});

// GET /api/matches/:id/leaderboard
router.get('/:id/leaderboard', async (req, res) => {
  try {
    const match = await getMatchRow(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    const leaderboard = await getLeaderboard(req.params.id);
    return res.json({ leaderboard });
  } catch (err) {
    console.error('[predictions:leaderboard]', err);
    return res.status(500).json({ error: 'Failed to load leaderboard.' });
  }
});

export default router;
