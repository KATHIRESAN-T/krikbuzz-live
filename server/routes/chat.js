import express from 'express';
import { execute } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { getMatchRow, getRecentChat } from '../cricket/simulator.js';
import { moderateChatMessage } from '../ai/moderation.js';
import { getRedisClient, publishMatchEvent } from '../realtime/pubsub.js';
import { generateId } from '../utils/crypto.js';
import { createRateLimiter } from '../utils/rateLimit.js';
import { sanitizeText } from '../utils/validation.js';

const router = express.Router();

// M5: Strictly 5 accepted messages per 10 seconds per user (shared via Redis when G1 clustering is enabled)
const chatLimiter = createRateLimiter({
  limit: 5,
  windowMs: 10_000,
  prefix: 'chat',
  getRedisClient,
});

// Secondary anti-flood guard BEFORE moderation so spam cannot burn LLM quota
const preModLimiter = createRateLimiter({
  limit: 15,
  windowMs: 10_000,
  prefix: 'chat-pre',
  getRedisClient,
});

// GET /api/matches/:id/chat
router.get('/:id/chat', async (req, res) => {
  try {
    const match = await getMatchRow(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    const messages = await getRecentChat(req.params.id, 60);
    return res.json({ messages });
  } catch (err) {
    console.error('[chat:list]', err);
    return res.status(500).json({ error: 'Failed to load chat messages.' });
  }
});

// POST /api/matches/:id/chat { text }
router.post('/:id/chat', requireAuth, async (req, res) => {
  try {
    const matchId = req.params.id;
    const match = await getMatchRow(matchId);
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }

    const text = sanitizeText(req.body?.text, 500);
    if (!text) {
      return res.status(400).json({ error: 'Chat message cannot be empty.' });
    }

    // 1. Anti-flood guard before calling LLM moderation
    const preRate = await preModLimiter.check(`${matchId}:${req.user.id}`);
    if (!preRate.allowed) {
      res.setHeader('Retry-After', String(preRate.retryAfterSeconds));
      return res.status(429).json({
        error: `Too many requests. Please slow down and try again in ${preRate.retryAfterSeconds}s.`,
        retryAfterSeconds: preRate.retryAfterSeconds,
      });
    }

    // 2. AI Moderation check (returns HTTP 422 on abusive content without consuming a clean chat slot)
    const mod = await moderateChatMessage(text);
    if (!mod.allowed) {
      return res.status(422).json({
        error: `Message blocked by AI moderation: ${mod.reason}`,
        reason: mod.reason,
        moderated: true,
        source: mod.source,
      });
    }

    // 3. Published rate limit check (5 messages / 10 seconds per user)
    const rate = await chatLimiter.check(`${matchId}:${req.user.id}`);
    res.setHeader('X-RateLimit-Limit', String(rate.limit));
    res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({
        error: `Slow down! Rate limit is 5 messages per 10 seconds. Try again in ${rate.retryAfterSeconds}s.`,
        retryAfterSeconds: rate.retryAfterSeconds,
      });
    }

    // 3. Persist & broadcast in real time
    const id = generateId('msg');
    const createdAt = new Date().toISOString();
    await execute(
      'INSERT INTO chat_messages (id, match_id, user_id, user_name, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [id, matchId, req.user.id, req.user.name, text, createdAt],
    );

    const message = {
      id,
      matchId,
      userId: req.user.id,
      userName: req.user.name,
      role: req.user.role,
      text,
      createdAt,
    };

    await publishMatchEvent(matchId, {
      type: 'chat',
      ...message,
    });

    return res.status(201).json({
      message,
      rateLimitRemaining: rate.remaining,
    });
  } catch (err) {
    console.error('[chat:post]', err);
    return res.status(500).json({ error: 'Failed to send chat message.' });
  }
});

export default router;
