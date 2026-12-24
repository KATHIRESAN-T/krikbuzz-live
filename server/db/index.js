import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';
import { config } from '../config.js';

const { Pool } = pg;

let mode = 'sqlite'; // 'sqlite' | 'postgres'
let sqliteDb = null;
let pgPool = null;

/**
 * Converts positional `?` placeholders to PostgreSQL `$1, $2, ...` placeholders.
 * Skips `?` inside single-quoted SQL string literals.
 */
function toPgSql(sql) {
  let out = '';
  let idx = 1;
  let inSingleQuote = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "''";
        i += 1;
      } else {
        inSingleQuote = !inSingleQuote;
        out += ch;
      }
    } else if (ch === '?' && !inSingleQuote) {
      out += `$${idx++}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function splitStatements(sql) {
  return sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.replace(/--.*$/gm, '').trim())
    .filter(Boolean);
}

export async function initDb() {
  const schemaPath = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  const statements = splitStatements(schemaSql);

  if (config.databaseUrl) {
    mode = 'postgres';
    const isLocal = /localhost|127\.0\.0\.1/.test(config.databaseUrl);
    pgPool = new Pool({
      connectionString: config.databaseUrl,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 15,
      idleTimeoutMillis: 30_000,
    });
    for (const stmt of statements) {
      await pgPool.query(stmt);
    }
    console.log('[db] Connected to PostgreSQL and ensured schema.');
  } else {
    mode = 'sqlite';
    const resolved = path.resolve(config.sqlitePath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    sqliteDb = new DatabaseSync(resolved);
    sqliteDb.exec('PRAGMA journal_mode = WAL;');
    sqliteDb.exec('PRAGMA busy_timeout = 5000;');
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
    for (const stmt of statements) {
      sqliteDb.exec(stmt);
    }
    console.log(`[db] Connected to SQLite (${resolved}) and ensured schema.`);
  }
}

export function getDbMode() {
  return mode;
}

export async function queryAll(sql, params = []) {
  if (mode === 'postgres') {
    const res = await pgPool.query(toPgSql(sql), params);
    return res.rows;
  }
  const stmt = sqliteDb.prepare(sql);
  return stmt.all(...params);
}

export async function queryOne(sql, params = []) {
  const rows = await queryAll(sql, params);
  return rows[0] || null;
}

export async function execute(sql, params = []) {
  if (mode === 'postgres') {
    const res = await pgPool.query(toPgSql(sql), params);
    return { changes: res.rowCount || 0 };
  }
  const stmt = sqliteDb.prepare(sql);
  const info = stmt.run(...params);
  return { changes: Number(info.changes || 0) };
}

/**
 * Atomically allocate the next strictly-monotonic sequence number for a match.
 * Safe across concurrent calls and multiple Postgres-backed instances.
 */
export async function allocateNextSeq(matchId) {
  if (mode === 'postgres') {
    const res = await pgPool.query(
      'UPDATE matches SET last_seq = last_seq + 1, updated_at = $2 WHERE id = $1 RETURNING last_seq',
      [matchId, new Date().toISOString()],
    );
    if (!res.rows[0]) throw new Error(`Match not found: ${matchId}`);
    return Number(res.rows[0].last_seq);
  }
  // SQLite DatabaseSync runs synchronously on Node's single JS thread, so this update+select is atomic per process.
  sqliteDb.prepare('UPDATE matches SET last_seq = last_seq + 1, updated_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    matchId,
  );
  const row = sqliteDb.prepare('SELECT last_seq FROM matches WHERE id = ?').get(matchId);
  if (!row) throw new Error(`Match not found: ${matchId}`);
  return Number(row.last_seq);
}

export async function closeDb() {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
  }
}
