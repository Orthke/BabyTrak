import db from './db.js';
import { sendPush } from './push.js';

/*
  Reminders (Settings → Notifications): "notify me when it has been 3 hours
  since Lily's last sleep". The server checks every minute and pushes to every
  device that turned notifications on.

  - Time is counted from the latest entry of the kind: a feed's or pump's start,
    a diaper's or dose's time, and the END of the last sleep (time awake). While
    a sleep is still running there is nothing to remind about.
  - One reminder per latest entry. Logging a new one re-arms it.
  - During a reminder's quiet hours nothing is sent; if it is still overdue when
    they end, it goes out then. Quiet hours are in this server's local time.
  - A reminder that is already overdue when it is saved waits for the next
    entry instead of firing straight away.
*/

export const REMINDER_KINDS = {
  feed: { subjects: ['baby'], filters: ['milk', 'solid'] },
  sleep: { subjects: ['baby'], filters: [] },
  diaper: { subjects: ['baby'], filters: ['wet', 'dirty'] },
  pump: { subjects: ['baby'], filters: [] },
  med: { subjects: ['baby', 'caregiver'], filters: null }, // filter: a medication name
};

const MIN_MINUTES = 15;
const MAX_MINUTES = 7 * 24 * 60;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const CHECK_EVERY_MS = 60 * 1000;

/* Returns { value } or { error }. */
export function validateReminder(b) {
  if (!b || typeof b !== 'object') return { error: 'Expected a reminder' };
  const kind = REMINDER_KINDS[b.kind] ? b.kind : null;
  if (!kind) return { error: 'Pick what to be reminded about' };
  const subjectType = b.subject_type === 'caregiver' ? 'caregiver' : b.subject_type === 'baby' ? 'baby' : null;
  if (!subjectType || !REMINDER_KINDS[kind].subjects.includes(subjectType)) return { error: 'Not available for this person' };
  const subjectId = Number(b.subject_id);
  if (!Number.isInteger(subjectId) || subjectId < 1) return { error: 'Pick who it is for' };
  const table = subjectType === 'baby' ? 'babies' : 'caregivers';
  if (!db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(subjectId)) return { error: 'Pick who it is for' };

  let filter = b.filter == null || b.filter === '' ? null : b.filter;
  const filters = REMINDER_KINDS[kind].filters;
  if (filter !== null) {
    if (filters === null) {
      if (typeof filter !== 'string' || !filter.trim() || filter.length > 200) return { error: 'Unknown medication' };
      filter = filter.trim();
    } else if (!filters.includes(filter)) return { error: 'Unknown option' };
  }

  const minutes = Number(b.minutes);
  if (!Number.isInteger(minutes) || minutes < MIN_MINUTES || minutes > MAX_MINUTES) {
    return { error: 'Pick a time between 15 minutes and 7 days' };
  }

  const quietStart = b.quiet_start || null;
  const quietEnd = b.quiet_end || null;
  if ((quietStart === null) !== (quietEnd === null)) return { error: 'Quiet hours need a start and an end' };
  if (quietStart && (!HHMM_RE.test(quietStart) || !HHMM_RE.test(quietEnd) || quietStart === quietEnd)) {
    return { error: 'Quiet hours need two different times' };
  }

  return {
    value: {
      subject_type: subjectType,
      subject_id: subjectId,
      kind,
      filter,
      minutes,
      quiet_start: quietStart,
      quiet_end: quietEnd,
      enabled: b.enabled === false ? 0 : 1,
    },
  };
}

const subjectCol = (r) => (r.subject_type === 'caregiver' ? 'caregiver_id' : 'baby_id');

/* The latest entry a reminder counts from: { at } (an ISO time), { asleep }
   while a sleep is running, or {} when nothing has been logged. */
export function latestEntry(r) {
  const col = subjectCol(r);
  let row;
  switch (r.kind) {
    case 'sleep': {
      row = db.prepare('SELECT start_time, end_time FROM sleeps WHERE baby_id = ? ORDER BY start_time DESC LIMIT 1').get(r.subject_id);
      if (!row) return {};
      return row.end_time ? { at: row.end_time } : { asleep: true };
    }
    case 'feed': {
      const type =
        r.filter === 'milk' ? "AND type IN ('breast', 'bottle', 'both')" : r.filter === 'solid' ? "AND type = 'solid'" : '';
      row = db.prepare(`SELECT start_time AS at FROM feedings WHERE baby_id = ? ${type} ORDER BY start_time DESC LIMIT 1`).get(r.subject_id);
      break;
    }
    case 'diaper': {
      const what = r.filter === 'wet' ? 'AND wet = 1' : r.filter === 'dirty' ? 'AND dirty = 1' : '';
      row = db.prepare(`SELECT time AS at FROM diapers WHERE baby_id = ? ${what} ORDER BY time DESC LIMIT 1`).get(r.subject_id);
      break;
    }
    case 'pump':
      row = db.prepare('SELECT start_time AS at FROM pumps WHERE baby_id = ? ORDER BY start_time DESC LIMIT 1').get(r.subject_id);
      break;
    case 'med':
      row = r.filter
        ? db.prepare(`SELECT time AS at FROM med_doses WHERE ${col} = ? AND name = ? COLLATE NOCASE ORDER BY time DESC LIMIT 1`).get(r.subject_id, r.filter)
        : db.prepare(`SELECT time AS at FROM med_doses WHERE ${col} = ? ORDER BY time DESC LIMIT 1`).get(r.subject_id);
      break;
    default:
      return {};
  }
  return row ? { at: row.at } : {};
}

const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export function inQuietHours(r, now = new Date()) {
  if (!r.quiet_start || !r.quiet_end) return false;
  const t = now.getHours() * 60 + now.getMinutes();
  const start = minutesOf(r.quiet_start);
  const end = minutesOf(r.quiet_end);
  return start < end ? t >= start && t < end : t >= start || t < end; // overnight wraps
}

export function formatSpan(minutes) {
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  if (d) return h ? `${d}d ${h}h` : `${d}d`;
  if (h) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

function whatText(r) {
  switch (r.kind) {
    case 'sleep':
      return 'awake';
    case 'feed':
      return r.filter === 'milk' ? 'since the last milk feed' : r.filter === 'solid' ? 'since the last solids' : 'since the last feed';
    case 'diaper':
      return r.filter ? `since the last ${r.filter} diaper` : 'since the last diaper';
    case 'pump':
      return 'since the last pump';
    case 'med':
      return r.filter ? `since the last dose of ${r.filter}` : 'since the last medication';
    default:
      return '';
  }
}

// Where tapping the notification goes: Track, switched to this person, with
// the form for this kind open (see the ?log= handling in Track.jsx).
export function reminderUrl(r) {
  const q = new URLSearchParams({ log: r.kind, subject: `${r.subject_type}:${r.subject_id}` });
  if (r.kind === 'med' && r.filter) q.set('med', r.filter);
  if (r.kind === 'feed' && r.filter === 'solid') q.set('feed', 'solid');
  return `/?${q}`;
}

export function reminderMessage(r, sinceMinutes, subjectName) {
  const span = formatSpan(sinceMinutes);
  const body = r.kind === 'sleep' ? `Awake for ${span}` : `${span} ${whatText(r)}`;
  return { title: subjectName, body, tag: `reminder-${r.id}`, url: reminderUrl(r) };
}

const subjectName = (r) =>
  db.prepare(`SELECT name FROM ${r.subject_type === 'caregiver' ? 'caregivers' : 'babies'} WHERE id = ?`).get(r.subject_id)?.name ??
  'BabyTrak';

// A reminder already overdue when saved waits for the next entry (see top).
export function armedFor(r, now = Date.now()) {
  const { at } = latestEntry(r);
  return at && now - Date.parse(at) >= r.minutes * 60000 ? at : null;
}

let running = false;

export async function checkReminders(now = new Date()) {
  if (running) return; // a slow push service must not stack up checks
  running = true;
  try {
    const reminders = db.prepare('SELECT * FROM reminders WHERE enabled = 1').all();
    if (reminders.length === 0) return;
    const subs = db.prepare('SELECT * FROM push_subscriptions').all();
    for (const r of reminders) {
      const { at } = latestEntry(r);
      if (!at || at === r.notified_for) continue;
      const since = Math.floor((now.getTime() - Date.parse(at)) / 60000);
      if (!(since >= r.minutes) || inQuietHours(r, now)) continue;

      const message = reminderMessage(r, since, subjectName(r));
      let delivered = subs.length === 0; // with no devices there is nobody to retry for
      for (const sub of subs) {
        try {
          if ((await sendPush(sub, message)) === 'sent') delivered = true;
        } catch (err) {
          console.error('reminder push failed', r.id, err?.statusCode, err?.body || err?.message);
        }
      }
      // Every device failing (push service down) retries on the next check.
      if (delivered) db.prepare('UPDATE reminders SET notified_for = ? WHERE id = ?').run(at, r.id);
    }
  } catch (err) {
    console.error('reminder check failed', err);
  } finally {
    running = false;
  }
}

export function startReminders() {
  const timer = setInterval(() => checkReminders(), CHECK_EVERY_MS);
  timer.unref();
  return timer;
}
