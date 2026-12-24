import express from 'express';
import { queryAll } from '../db/index.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { computeMatchScoreboard, mapBallRow } from '../cricket/scoring.js';
import {
  bowlNextBall,
  getCycleBalls,
  getInningsSummaries,
  getMatchRow,
  getMatchSnapshot,
  resetMatchCycle,
  setMatchPaused,
} from '../cricket/simulator.js';
import { parseNonNegativeInt } from '../utils/validation.js';

const router = express.Router();

// GET /api/matches
router.get('/', async (_req, res) => {
  try {
    const rows = await queryAll('SELECT * FROM matches ORDER BY auto_sim DESC, id ASC');
    const matches = await Promise.all(
      rows.map(async (row) => {
        const cycleBalls = await getCycleBalls(row.id, Number(row.current_cycle));
        const scoreboard = computeMatchScoreboard(row, cycleBalls);
        return {
          id: row.id,
          title: row.title,
          shortTitle: row.short_title,
          format: row.format,
          venue: row.venue,
          status: row.status,
          autoSim: Boolean(row.auto_sim),
          isPaused: Boolean(row.is_paused),
          cycle: Number(row.current_cycle),
          lastSeq: Number(row.last_seq),
          totalOvers: Number(row.total_overs),
          scoreboard,
        };
      }),
    );
    return res.json({ matches });
  } catch (err) {
    console.error('[matches:list]', err);
    return res.status(500).json({ error: 'Failed to load matches.' });
  }
});

// GET /api/matches/:id
router.get('/:id', async (req, res) => {
  try {
    const snapshot = await getMatchSnapshot(req.params.id);
    if (!snapshot) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    return res.json(snapshot);
  } catch (err) {
    console.error('[matches:detail]', err);
    return res.status(500).json({ error: 'Failed to load match.' });
  }
});

// GET /api/matches/:id/balls?since=<seq>
// Required contract: returns { "balls": [...] } containing every ball strictly after `seq` in ascending order.
router.get('/:id/balls', async (req, res) => {
  try {
    const match = await getMatchRow(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }

    const since = parseNonNegativeInt(req.query.since, 0);
    if (since === null) {
      return res.status(400).json({ error: 'Query parameter "since" must be a non-negative integer.' });
    }

    const rows = await queryAll(
      'SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC',
      [req.params.id, since],
    );
    return res.json({ balls: rows.map(mapBallRow) });
  } catch (err) {
    console.error('[matches:balls]', err);
    return res.status(500).json({ error: 'Failed to fetch balls.' });
  }
});

// GET /api/matches/:id/summaries (G2: innings summaries with 3 highlights)
router.get('/:id/summaries', async (req, res) => {
  try {
    const match = await getMatchRow(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    const summaries = await getInningsSummaries(req.params.id, Number(match.current_cycle));
    return res.json({ summaries });
  } catch (err) {
    console.error('[matches:summaries]', err);
    return res.status(500).json({ error: 'Failed to load summaries.' });
  }
});

// POST /api/matches/:id/simulate — ADMIN ONLY (required contract!)
router.post('/:id/simulate', requireAuth, requireAdmin, async (req, res) => {
  try {
    const matchId = req.params.id;
    const match = await getMatchRow(matchId);
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }

    const action = req.body?.action || 'step';

    if (action === 'pause') {
      const updated = await setMatchPaused(matchId, true);
      return res.json({ ok: true, action: 'pause', isPaused: Boolean(updated.is_paused) });
    }
    if (action === 'resume') {
      const updated = await setMatchPaused(matchId, false);
      return res.json({ ok: true, action: 'resume', isPaused: Boolean(updated.is_paused) });
    }
    if (action === 'reset') {
      const snapshot = await resetMatchCycle(matchId);
      return res.json({ ok: true, action: 'reset', ...snapshot });
    }

    let count = 1;
    if (action === 'finish_over') {
      const cycleBalls = await getCycleBalls(matchId, Number(match.current_cycle));
      const innBalls = cycleBalls.filter((b) => b.innings === Number(match.innings));
      const legalCount = innBalls.filter((b) => b.isLegal).length;
      count = 6 - (legalCount % 6);
    } else if (req.body?.count !== undefined) {
      const parsed = Number(req.body.count);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 12) {
        return res.status(400).json({ error: 'count must be an integer between 1 and 12.' });
      }
      count = parsed;
    }

    const forced = {};
    if (req.body?.extraType && ['wide', 'noball', 'bye', 'legbye'].includes(req.body.extraType)) {
      forced.extraType = req.body.extraType;
    }
    if (req.body?.isWicket === true) {
      forced.isWicket = true;
      if (typeof req.body?.wicketType === 'string') forced.wicketType = req.body.wicketType.slice(0, 40);
    }
    if (req.body?.runs !== undefined && Number.isInteger(Number(req.body.runs))) {
      const r = Number(req.body.runs);
      if (r >= 0 && r <= 6) forced.runs = r;
    }

    const simulatedBalls = [];
    let lastScoreboard = null;
    for (let i = 0; i < count; i += 1) {
      const result = await bowlNextBall(matchId, i === 0 ? forced : {}, { fromAutoSim: false });
      if (result.ball) simulatedBalls.push(result.ball);
      if (result.scoreboard) lastScoreboard = result.scoreboard;
      if (lastScoreboard && (lastScoreboard.status === 'break' || lastScoreboard.status === 'completed')) {
        break;
      }
    }

    return res.status(201).json({
      ok: true,
      ball: simulatedBalls[simulatedBalls.length - 1] || null,
      balls: simulatedBalls,
      scoreboard: lastScoreboard,
    });
  } catch (err) {
    console.error('[matches:simulate]', err);
    return res.status(500).json({ error: 'Simulation failed.' });
  }
});

export default router;
