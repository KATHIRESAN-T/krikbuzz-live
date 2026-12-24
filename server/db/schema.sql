-- Reference schema compatible with both SQLite (node:sqlite) and PostgreSQL (pg).
-- Executed automatically on server startup by server/db/index.js.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'fan',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  short_title TEXT NOT NULL,
  format TEXT NOT NULL,
  venue TEXT NOT NULL,
  team_a_json TEXT NOT NULL,
  team_b_json TEXT NOT NULL,
  total_overs INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'live',
  current_cycle INTEGER NOT NULL DEFAULT 1,
  last_seq INTEGER NOT NULL DEFAULT 0,
  innings INTEGER NOT NULL DEFAULT 1,
  target INTEGER,
  auto_sim INTEGER NOT NULL DEFAULT 0,
  is_paused INTEGER NOT NULL DEFAULT 0,
  innings_break_until TEXT,
  winner_text TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS balls (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  cycle INTEGER NOT NULL,
  innings INTEGER NOT NULL,
  over_num INTEGER NOT NULL,
  ball_in_over INTEGER NOT NULL,
  over_label TEXT NOT NULL,
  runs INTEGER NOT NULL,
  batter_runs INTEGER NOT NULL,
  extra_runs INTEGER NOT NULL DEFAULT 0,
  extra_type TEXT,
  is_legal INTEGER NOT NULL,
  is_wicket INTEGER NOT NULL DEFAULT 0,
  wicket_type TEXT,
  batter TEXT NOT NULL,
  non_striker TEXT NOT NULL,
  bowler TEXT NOT NULL,
  dismissed_batter TEXT,
  commentary TEXT NOT NULL,
  ai_generated INTEGER NOT NULL DEFAULT 0,
  scoreboard_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq);
CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_inn_over ON balls (match_id, cycle, innings, over_num);

CREATE TABLE IF NOT EXISTS predictions (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  cycle INTEGER NOT NULL,
  innings INTEGER NOT NULL,
  over_num INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  bucket TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  actual_runs INTEGER,
  actual_bucket TEXT,
  points INTEGER,
  created_at TEXT NOT NULL,
  scored_at TEXT,
  UNIQUE(match_id, cycle, innings, over_num, user_id)
);

CREATE INDEX IF NOT EXISTS idx_predictions_match_user ON predictions (match_id, user_id);
CREATE INDEX IF NOT EXISTS idx_predictions_match_over ON predictions (match_id, cycle, innings, over_num, status);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_match_created ON chat_messages (match_id, created_at);

CREATE TABLE IF NOT EXISTS innings_summaries (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  cycle INTEGER NOT NULL,
  innings INTEGER NOT NULL,
  summary_json TEXT NOT NULL,
  ai_generated INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(match_id, cycle, innings)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL UNIQUE,
  keys_json TEXT NOT NULL,
  user_id TEXT,
  match_id TEXT,
  created_at TEXT NOT NULL
);
