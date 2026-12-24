import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

const isProd = process.env.NODE_ENV === 'production';

// Use explicit JWT_SECRET from env; in local dev generate a deterministic-free warning fallback
// so nothing secret is ever hardcoded in the repository.
let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret === 'replace-with-a-long-random-secret-in-production') {
  if (isProd) {
    console.warn('[config] WARNING: JWT_SECRET is missing in production; generating an ephemeral key. Tokens will reset on restart. Set JWT_SECRET in your environment!');
  }
  jwtSecret = crypto.randomBytes(32).toString('hex');
}

export const config = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd,
  instanceId: process.env.INSTANCE_ID || `inst-${crypto.randomBytes(3).toString('hex')}`,
  corsOrigin: process.env.CORS_ORIGIN || '*',

  jwtSecret,
  jwtExpiresInSeconds: Number(process.env.JWT_EXPIRES_IN_SECONDS || 60 * 60 * 24 * 7),

  demoAdmin: {
    email: (process.env.DEMO_ADMIN_EMAIL || 'admin@krikbuzz.live').toLowerCase(),
    password: process.env.DEMO_ADMIN_PASSWORD || 'Admin@12345',
    name: process.env.DEMO_ADMIN_NAME || 'Match Admin',
  },
  demoFan: {
    email: (process.env.DEMO_FAN_EMAIL || 'fan@krikbuzz.live').toLowerCase(),
    password: process.env.DEMO_FAN_PASSWORD || 'Fan@12345',
    name: process.env.DEMO_FAN_NAME || 'Rohit Fan',
  },

  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  sqlitePath: process.env.SQLITE_PATH || './data/krikbuzz.sqlite',

  redisUrl: (process.env.REDIS_URL || '').trim(),

  autoSimulate: process.env.AUTO_SIMULATE !== 'false',
  simIntervalMs: Math.max(250, Number(process.env.SIM_INTERVAL_MS || 2500)),
  demoOversPerInnings: Math.max(2, Math.min(20, Number(process.env.DEMO_OVERS_PER_INNINGS || 5))),
  demoBreakMs: Math.max(1000, Number(process.env.DEMO_BREAK_MS || 6000)),
  maxBallRetentionCycles: 12,

  ai: {
    geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
    geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
    groqModel: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
    openRouterApiKey: (process.env.OPENROUTER_API_KEY || '').trim(),
    openRouterModel: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.1-8b-instruct:free',
    timeoutMs: Math.max(1000, Number(process.env.LLM_TIMEOUT_MS || 3500)),
  },

  push: {
    publicKey: (process.env.VAPID_PUBLIC_KEY || '').trim(),
    privateKey: (process.env.VAPID_PRIVATE_KEY || '').trim(),
    subject: process.env.VAPID_SUBJECT || 'mailto:admin@krikbuzz.live',
  },
};

export function getActiveAiProviderName() {
  if (config.ai.geminiApiKey) return `gemini:${config.ai.geminiModel}`;
  if (config.ai.groqApiKey) return `groq:${config.ai.groqModel}`;
  if (config.ai.openRouterApiKey) return `openrouter:${config.ai.openRouterModel}`;
  return 'grounded-deterministic';
}
