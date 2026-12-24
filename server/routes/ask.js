import express from 'express';
import { optionalAuth } from '../middleware/auth.js';
import { getMatchFacts } from '../cricket/simulator.js';
import { answerMatchQuestion } from '../ai/ask.js';
import { getRedisClient } from '../realtime/pubsub.js';
import { createRateLimiter } from '../utils/rateLimit.js';
import { sanitizeText } from '../utils/validation.js';

const router = express.Router();

const askLimiter = createRateLimiter({
  limit: 30,
  windowMs: 60_000,
  prefix: 'ask',
  getRedisClient,
});

// POST /api/matches/:id/ask { question } -> { answer, grounded, refused, source, factsSummary }
router.post('/:id/ask', optionalAuth, async (req, res) => {
  try {
    const matchId = req.params.id;
    const question = sanitizeText(req.body?.question, 300);
    if (!question) {
      return res.status(400).json({ error: 'Field "question" is required.' });
    }

    const rateKey = req.user?.id || req.ip || 'anon';
    const rate = await askLimiter.check(rateKey);
    if (!rate.allowed) {
      return res.status(429).json({
        error: 'Too many questions. Please wait a moment and try again.',
        retryAfterSeconds: rate.retryAfterSeconds,
      });
    }

    const facts = await getMatchFacts(matchId);
    if (!facts) {
      return res.status(404).json({ error: 'Match not found.' });
    }

    const result = await answerMatchQuestion(question, facts);
    return res.json(result);
  } catch (err) {
    console.error('[ask]', err);
    return res.status(500).json({ error: 'Failed to answer question.' });
  }
});

export default router;
