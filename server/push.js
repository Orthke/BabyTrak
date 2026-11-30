import webpush from 'web-push';
import db from './db.js';

// Sending web push notifications. Keys are made on first use (see push_vapid
// in db.js); subscriptions come from the Settings switch on each device.

function vapidKeys() {
  let row = db.prepare('SELECT public_key, private_key FROM push_vapid WHERE id = 1').get();
  if (!row) {
    const keys = webpush.generateVAPIDKeys();
    db.prepare('INSERT OR IGNORE INTO push_vapid (id, public_key, private_key) VALUES (1, ?, ?)').run(
      keys.publicKey,
      keys.privateKey
    );
    row = db.prepare('SELECT public_key, private_key FROM push_vapid WHERE id = 1').get();
  }
  return row;
}

export const publicKey = () => vapidKeys().public_key;

/* Sends one notification ({ title, body, tag, url }) to one stored
   subscription row. Returns 'sent', or 'gone' when the push service says the
   subscription no longer exists (it is then removed). Other failures throw. */
export async function sendPush(sub, notification, { ttl = 3600 } = {}) {
  const keys = vapidKeys();
  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(notification),
      {
        TTL: ttl,
        urgency: 'high',
        vapidDetails: { subject: sub.origin, publicKey: keys.public_key, privateKey: keys.private_key },
      }
    );
    return 'sent';
  } catch (err) {
    if (err?.statusCode === 404 || err?.statusCode === 410) {
      db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
      return 'gone';
    }
    throw err;
  }
}
