import { config } from '../config.js';
import { queryOne } from '../db/index.js';
import { verifyJwt } from '../utils/crypto.js';

function extractBearer(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

async function resolveUserFromToken(token) {
  const payload = verifyJwt(token, config.jwtSecret);
  if (!payload || !payload.sub) return null;
  const user = await queryOne('SELECT id, email, name, role, created_at FROM users WHERE id = ?', [payload.sub]);
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.created_at,
  };
}

export async function optionalAuth(req, _res, next) {
  try {
    const token = extractBearer(req);
    if (token) {
      req.user = await resolveUserFromToken(token);
    } else {
      req.user = null;
    }
    next();
  } catch {
    req.user = null;
    next();
  }
}

export async function requireAuth(req, res, next) {
  try {
    const token = extractBearer(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Provide Authorization: Bearer <token>.' });
    }
    const user = await resolveUserFromToken(token);
    if (!user) {
      return res.status(401).json({ error: 'Invalid or expired token.' });
    }
    req.user = user;
    next();
  } catch (err) {
    console.error('[auth] verification error:', err);
    return res.status(401).json({ error: 'Authentication failed.' });
  }
}

export function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin role required for this action.' });
  }
  next();
}
