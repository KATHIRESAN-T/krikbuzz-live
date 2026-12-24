import express from 'express';
import { config } from '../config.js';
import { execute, queryOne } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { generateId, hashPassword, signJwt, verifyPassword } from '../utils/crypto.js';
import { isValidEmail, sanitizeText } from '../utils/validation.js';

const router = express.Router();

function publicUser(row) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    createdAt: row.created_at,
  };
}

// POST /api/auth/signup — ALWAYS assigns role='fan' server-side (never trusts client role!)
router.post('/signup', async (req, res) => {
  try {
    const email = sanitizeText(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const name = sanitizeText(req.body?.name, 80);

    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }
    if (name.length < 2) {
      return res.status(400).json({ error: 'Name must be at least 2 characters long.' });
    }

    const existing = await queryOne('SELECT id FROM users WHERE email = ?', [email]);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const id = generateId('usr');
    const createdAt = new Date().toISOString();
    const passwordHash = hashPassword(password);

    await execute(
      'INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [id, email, passwordHash, name, 'fan', createdAt],
    );

    const user = { id, email, name, role: 'fan', createdAt };
    const token = signJwt({ sub: id, email, role: 'fan' }, config.jwtSecret, config.jwtExpiresInSeconds);

    return res.status(201).json({ token, user });
  } catch (err) {
    if (/unique|constraint/i.test(err?.message || '')) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    console.error('[auth/signup]', err);
    return res.status(500).json({ error: 'Unable to create account.' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const email = sanitizeText(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const userRow = await queryOne('SELECT * FROM users WHERE email = ?', [email]);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const user = publicUser(userRow);
    const token = signJwt({ sub: user.id, email: user.email, role: user.role }, config.jwtSecret, config.jwtExpiresInSeconds);

    return res.json({ token, user });
  } catch (err) {
    console.error('[auth/login]', err);
    return res.status(500).json({ error: 'Unable to log in.' });
  }
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  return res.json({ user: req.user });
});

export default router;
