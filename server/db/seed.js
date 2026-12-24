import { config } from '../config.js';
import { execute, queryOne } from './index.js';
import { SEEDED_MATCHES } from '../cricket/squads.js';
import { generateId, hashPassword } from '../utils/crypto.js';

export async function seedDatabase() {
  const now = new Date().toISOString();

  // Seed admin account (role: admin — enforced strictly server-side)
  const existingAdmin = await queryOne('SELECT id FROM users WHERE email = ?', [config.demoAdmin.email]);
  if (!existingAdmin) {
    await execute(
      'INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [
        generateId('usr'),
        config.demoAdmin.email,
        hashPassword(config.demoAdmin.password),
        config.demoAdmin.name,
        'admin',
        now,
      ],
    );
    console.log(`[seed] Created admin account: ${config.demoAdmin.email}`);
  }

  // Seed fan account (role: fan)
  const existingFan = await queryOne('SELECT id FROM users WHERE email = ?', [config.demoFan.email]);
  if (!existingFan) {
    await execute(
      'INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [
        generateId('usr'),
        config.demoFan.email,
        hashPassword(config.demoFan.password),
        config.demoFan.name,
        'fan',
        now,
      ],
    );
    console.log(`[seed] Created fan account: ${config.demoFan.email}`);
  }

  // Seed matches (idempotent — never overwrites live state/seq on restart!)
  for (const m of SEEDED_MATCHES) {
    const existingMatch = await queryOne('SELECT id FROM matches WHERE id = ?', [m.id]);
    if (!existingMatch) {
      await execute(
        `INSERT INTO matches (
          id, title, short_title, format, venue, team_a_json, team_b_json,
          total_overs, status, current_cycle, last_seq, innings, target,
          auto_sim, is_paused, innings_break_until, winner_text, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          m.id,
          m.title,
          m.shortTitle,
          m.format,
          m.venue,
          JSON.stringify(m.teamA),
          JSON.stringify(m.teamB),
          config.demoOversPerInnings,
          'live',
          1,
          0,
          1,
          null,
          m.autoSim ? 1 : 0,
          0,
          null,
          null,
          now,
          now,
        ],
      );
      console.log(`[seed] Created match: ${m.id} (${m.shortTitle})`);
    }
  }
}
