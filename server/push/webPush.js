import webpush from 'web-push';
import { config } from '../config.js';
import { execute, queryAll } from '../db/index.js';
import { generateId } from '../utils/crypto.js';

let publicKey = config.push.publicKey;
let privateKey = config.push.privateKey;
let configured = false;

export function initWebPush() {
  if (!publicKey || !privateKey) {
    // Generate ephemeral VAPID keys for dev/demo so browser Web Push works zero-config
    const keys = webpush.generateVAPIDKeys();
    publicKey = keys.publicKey;
    privateKey = keys.privateKey;
  }
  try {
    webpush.setVapidDetails(config.push.subject, publicKey, privateKey);
    configured = true;
  } catch (err) {
    console.warn('[push] VAPID setup skipped:', err.message);
    configured = false;
  }
}

export function getVapidPublicKey() {
  return configured ? publicKey : null;
}

export async function saveSubscription({ subscription, userId = null, matchId = 'demo' }) {
  if (!subscription?.endpoint || !subscription?.keys) {
    throw new Error('Invalid push subscription');
  }
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO push_subscriptions (id, endpoint, keys_json, user_id, match_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (endpoint) DO UPDATE SET keys_json = excluded.keys_json, match_id = excluded.match_id`,
    [
      generateId('push'),
      subscription.endpoint,
      JSON.stringify(subscription.keys),
      userId,
      matchId,
      now,
    ],
  );
}

export async function removeSubscription(endpoint) {
  if (!endpoint) return;
  await execute('DELETE FROM push_subscriptions WHERE endpoint = ?', [endpoint]);
}

/**
 * Send Web Push notifications to all subscribers of a match when a wicket falls (Bonus!).
 * Fire-and-forget; removes expired 404/410 subscriptions automatically.
 */
export async function sendWicketPush(matchId, ball, sb) {
  if (!configured) return;
  try {
    const rows = await queryAll(
      'SELECT id, endpoint, keys_json FROM push_subscriptions WHERE match_id = ? OR match_id IS NULL',
      [matchId],
    );
    if (!rows.length) return;

    const payload = JSON.stringify({
      title: `WICKET! ${sb.shortTitle || sb.battingShort}`,
      body: `${ball.dismissedBatter || ball.batter} out (${ball.wicketType || 'caught'}) b ${ball.bowler} · ${sb.battingShort} ${sb.runs}/${sb.wickets} (${sb.overs})`,
      tag: `wicket-${matchId}-${ball.seq}`,
      matchId,
      seq: ball.seq,
    });

    await Promise.allSettled(
      rows.map(async (row) => {
        try {
          const sub = {
            endpoint: row.endpoint,
            keys: JSON.parse(row.keys_json),
          };
          await webpush.sendNotification(sub, payload, { TTL: 60 });
        } catch (err) {
          if (err?.statusCode === 404 || err?.statusCode === 410) {
            await execute('DELETE FROM push_subscriptions WHERE id = ?', [row.id]).catch(() => {});
          }
        }
      }),
    );
  } catch {
    // Push must never interrupt live ball flow
  }
}
