import express from 'express';
import { optionalAuth } from '../middleware/auth.js';
import { getVapidPublicKey, removeSubscription, saveSubscription } from '../push/webPush.js';

const router = express.Router();

router.get('/public-key', (_req, res) => {
  const publicKey = getVapidPublicKey();
  if (!publicKey) {
    return res.status(503).json({ error: 'Push notifications unavailable.' });
  }
  return res.json({ publicKey });
});

router.post('/subscribe', optionalAuth, async (req, res) => {
  try {
    const subscription = req.body?.subscription;
    const matchId = req.body?.matchId || 'demo';
    await saveSubscription({
      subscription,
      userId: req.user?.id || null,
      matchId,
    });
    return res.status(201).json({ ok: true });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Invalid push subscription.' });
  }
});

router.post('/unsubscribe', async (req, res) => {
  try {
    await removeSubscription(req.body?.endpoint);
    return res.json({ ok: true });
  } catch {
    return res.json({ ok: true });
  }
});

export default router;
