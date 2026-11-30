// Formatting + time helpers shared across the UI.

export function pad(n) {
  return String(n).padStart(2, '0');
}

export const ML_PER_OZ = 29.5735;

// Re-express a volume in the other unit, rounded to 1 decimal, e.g.
// convertVolume(60, 'ml', 'oz') -> 2. Same-unit calls round too rather than
// passing the number straight through: the input is often computed (a daily
// average, or a total of oz entries summed in ml) and would otherwise show
// full float precision, e.g. "116.66666666666667 ml".
export function convertVolume(amount, fromUnit, toUnit) {
  if (fromUnit === toUnit) return Math.round(amount * 10) / 10;
  const ml = fromUnit === 'oz' ? amount * ML_PER_OZ : amount;
  const converted = toUnit === 'oz' ? ml / ML_PER_OZ : ml;
  return Math.round(converted * 10) / 10;
}

export const ML_PER_L = 1000;
export const OZ_PER_GAL = 128; // US fluid gallon

// Totals over a long range (an all-time dashboard, a month-wide summary) run to
// five figures, where "24000 ml" is harder to read than "24 L". Past these
// points the formatter steps up to the larger unit. Individual entries never
// come close, so they're unaffected.
const L_FROM_ML = 10000; // 10 L
const GAL_FROM_OZ = 1000; // 7.8 gal

// A volume already in `fromUnit`, formatted in `toUnit`, e.g.
// formatVolume(120, 'ml', 'oz') -> "4.1 oz". Large totals step up to L / gal.
// Returns null if the amount is missing.
export function formatVolume(amount, fromUnit, toUnit) {
  if (amount == null) return null;
  const value = convertVolume(amount, fromUnit, toUnit);
  const round1 = (n) => Math.round(n * 10) / 10;
  if (toUnit === 'ml' && Math.abs(value) >= L_FROM_ML) return `${round1(value / ML_PER_L)} L`;
  if (toUnit === 'oz' && Math.abs(value) >= GAL_FROM_OZ) return `${round1(value / OZ_PER_GAL)} gal`;
  return `${value} ${toUnit}`;
}

// seconds -> "mm:ss" or "h:mm:ss"
export function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${pad(m)}:${pad(sec)}`;
  return `${pad(m)}:${pad(sec)}`;
}

// seconds -> "Xm" / "Xh Ym" for compact summaries
export function formatMinutes(totalSeconds) {
  const m = Math.round(totalSeconds / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

// ISO -> "3:45 PM"
export function formatTime(iso) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

// Today as a local 'YYYY-MM-DD' string (en-CA renders ISO order in local time).
export const todayStr = () => new Date().toLocaleDateString('en-CA');
// Yesterday in the same local 'YYYY-MM-DD' form.
export const yesterdayStr = () => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toLocaleDateString('en-CA');
};

// A logged volume (pump / bottle) in ml, or null if it has none.
export function toMl(it) {
  if (it.amount == null) return null;
  if (it.unit === 'ml') return it.amount;
  if (it.unit === 'oz') return it.amount * ML_PER_OZ;
  return null;
}

// Shift a local 'YYYY-MM-DD' key by `delta` calendar days.
function shiftDayKey(key, delta) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d + delta).toLocaleDateString('en-CA');
}

// Per-local-day bottle and pump volume totals (ml) from timeline items, plus the
// first day anything was tracked — days before it aren't "zero" days, they're
// just before the app was in use, so averages shouldn't count them.
export function dailyVolumes(items) {
  const byDay = new Map();
  let firstDay = null;
  for (const it of items) {
    if (it.kind !== 'feed' && it.kind !== 'pump' && it.kind !== 'diaper') continue;
    const key = new Date(it.when).toLocaleDateString('en-CA');
    if (firstDay === null || key < firstDay) firstDay = key;
    // Bottle volume comes from bottle + combo feeds; breast-only and solid feeds have none.
    if (it.kind === 'diaper' || (it.kind === 'feed' && (it.type === 'breast' || it.type === 'solid'))) continue;
    const ml = toMl(it);
    if (ml == null) continue;
    const day = byDay.get(key) ?? { bottleMl: 0, pumpMl: 0 };
    if (it.kind === 'pump') day.pumpMl += ml;
    else day.bottleMl += ml;
    byDay.set(key, day);
  }
  return { byDay, firstDay };
}

// 7-day rolling average of daily bottle/pump volume (ml) as of `dayKey`: the
// 7 complete days ending on it. Today is still filling up, so for today the
// window is the 7 days before it instead — otherwise the partial day would
// drag the average down every morning. Clipped to when tracking began; null
// when no complete day falls in the window.
export function rollingVolumeAvg({ byDay, firstDay }, dayKey, windowDays = 7) {
  if (!firstDay) return null;
  const end = dayKey === todayStr() ? shiftDayKey(dayKey, -1) : dayKey;
  let bottleMl = 0;
  let pumpMl = 0;
  let count = 0;
  for (let i = 0; i < windowDays; i++) {
    const key = shiftDayKey(end, -i);
    if (key < firstDay) break;
    const day = byDay.get(key);
    bottleMl += day?.bottleMl ?? 0;
    pumpMl += day?.pumpMl ?? 0;
    count += 1;
  }
  return count ? { bottleMl: bottleMl / count, pumpMl: pumpMl / count } : null;
}

// The exact instants where the user's calendar days begin, for the window the
// dashboard is asking about.
//
// The browser is the only thing that reliably knows when the user's day starts,
// so rather than describing the timezone to the server and hoping it agrees, we
// hand it the boundaries themselves: bucket i covers [bounds[i], bounds[i+1])
// and is labelled keys[i]. Local midnights are built with setDate/setHours, so
// DST-shortened days come out right without any timezone arithmetic.
//
// Returns null for the all-time window, whose start isn't known client-side.
export function localDayWindow(days, date) {
  const keys = [];
  const bounds = [];
  const key = (d) => d.toLocaleDateString('en-CA');

  if (date) {
    // A single picked day: 'YYYY-MM-DD' parsed as local midnight.
    const [y, m, dd] = date.split('-').map(Number);
    const start = new Date(y, m - 1, dd, 0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { keys: [key(start)], bounds: [start.getTime(), end.getTime()] };
  }
  if (days === 'all' || !Number.isFinite(Number(days))) return null;

  const n = Number(days);
  const first = new Date();
  first.setHours(0, 0, 0, 0);
  first.setDate(first.getDate() - (n - 1));
  for (let i = 0; i < n; i++) {
    const d = new Date(first);
    d.setDate(first.getDate() + i);
    keys.push(key(d));
    bounds.push(d.getTime());
  }
  const last = new Date(first);
  last.setDate(first.getDate() + n);
  bounds.push(last.getTime());
  return { keys, bounds };
}

// ISO -> "Mon, Jun 28"
export function formatDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

// Relative-ish "2h ago", "just now"
export function timeAgo(iso) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) {
    const h = Math.floor(diff / 3600);
    const m = Math.floor((diff % 3600) / 60);
    return m ? `${h}h ${m}m ago` : `${h}h ago`;
  }
  return `${Math.floor(diff / 86400)}d ago`;
}

// Whole calendar days (local) since an instant: "today", "yesterday", "3 days ago".
// Counted by date, not by 24-hour periods, so last night at 11pm is "yesterday".
export function daysAgo(iso, now = new Date()) {
  const then = new Date(iso);
  const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  // Rounded: a DST change makes one day 23 or 25 hours long.
  const days = Math.round((startOf(now) - startOf(then)) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

// For datetime-local inputs: ISO -> "YYYY-MM-DDTHH:mm" in local time
export function toLocalInput(date = new Date()) {
  const d = new Date(date);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

// datetime-local string -> ISO string
export function fromLocalInput(value) {
  return new Date(value).toISOString();
}

// datetime-local string for "now", rounded to the nearest `stepMin` minutes.
// Used as the default for new entries so it lines up with the 5-min picker step.
export function nowLocalInput(stepMin = 5) {
  const ms = stepMin * 60000;
  return toLocalInput(new Date(Math.round(Date.now() / ms) * ms));
}

// Duration of a sleep/nap in seconds. For an in-progress nap (no end_time) it's
// measured up to `nowMs` (default: now) so a live timer can tick toward stop.
export function sleepSeconds(sleep, nowMs = Date.now()) {
  const start = new Date(sleep.start_time).getTime();
  const end = sleep.end_time ? new Date(sleep.end_time).getTime() : nowMs;
  return Math.max(0, Math.round((end - start) / 1000));
}

// birthdate 'YYYY-MM-DD' -> "3 weeks old", "5 days old", "1 yr 2 mo"
export function formatAge(birthdate) {
  if (!birthdate) return null;
  const birth = new Date(birthdate + 'T00:00:00');
  const now = new Date();
  const dayMs = 86400000;
  const totalDays = Math.floor((now - birth) / dayMs);
  if (totalDays < 0) return 'not born yet';
  if (totalDays === 0) return 'born today';
  if (totalDays < 14) return `${totalDays} day${totalDays === 1 ? '' : 's'} old`;
  if (totalDays < 70) {
    const w = Math.floor(totalDays / 7);
    return `${w} week${w === 1 ? '' : 's'} old`;
  }
  // months / years
  let months = (now.getFullYear() - birth.getFullYear()) * 12 + (now.getMonth() - birth.getMonth());
  if (now.getDate() < birth.getDate()) months -= 1;
  if (months < 24) return `${months} month${months === 1 ? '' : 's'} old`;
  const yrs = Math.floor(months / 12);
  const mo = months % 12;
  return mo ? `${yrs} yr ${mo} mo` : `${yrs} years old`;
}

/* ----------------------- weight & height ----------------------- */

const G_PER_LB = 453.59237;
const G_PER_OZ = 28.349523125;
const CM_PER_IN = 2.54;

export function gramsFromLbOz(lb, oz) {
  return (Number(lb) || 0) * G_PER_LB + (Number(oz) || 0) * G_PER_OZ;
}

// grams -> { lb, oz } with oz rounded to a whole number (handles 16oz rollover)
export function gramsToLbOz(grams) {
  let totalOz = Math.round(grams / G_PER_OZ);
  const lb = Math.floor(totalOz / 16);
  const oz = totalOz - lb * 16;
  return { lb, oz };
}

export function gramsFromUnit(value, unit) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (unit === 'kg') return n * 1000;
  return n; // grams
}

export function formatWeight(grams, unit) {
  if (grams == null) return null;
  if (unit === 'lb_oz') {
    const { lb, oz } = gramsToLbOz(grams);
    return `${lb} lb ${oz} oz`;
  }
  if (unit === 'kg') return `${(grams / 1000).toFixed(2)} kg`;
  return `${Math.round(grams)} g`;
}

export const cmFromIn = (inch) => (Number(inch) || 0) * CM_PER_IN;
export const inFromCm = (cm) => cm / CM_PER_IN;

export function cmFromUnit(value, unit) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return unit === 'in' ? n * CM_PER_IN : n;
}

export function formatHeight(cm, unit) {
  if (cm == null) return null;
  if (unit === 'in') return `${(cm / CM_PER_IN).toFixed(1)} in`;
  return `${cm.toFixed(1)} cm`;
}

// Numeric weight in the display unit, for charting. lb_oz plots as decimal pounds
// (a continuous axis can't use lb+oz), kg/g as themselves.
export function weightValue(grams, unit) {
  if (grams == null) return null;
  if (unit === 'kg') return +(grams / 1000).toFixed(2);
  if (unit === 'g') return Math.round(grams);
  return +(grams / G_PER_LB).toFixed(2); // lb_oz
}

// Numeric height in the display unit, for charting.
export function heightValue(cm, unit) {
  if (cm == null) return null;
  return unit === 'in' ? +(cm / CM_PER_IN).toFixed(1) : +cm.toFixed(1);
}

// Short axis label for a weight unit ('lb_oz' charts as decimal pounds).
export const weightUnitLabel = (unit) => (unit === 'lb_oz' ? 'lb' : unit);

// Signed % change of a weight vs. the birth-weight baseline, rounded. null when
// the baseline is missing/zero or the weight is absent.
export function weightPctFromBirth(grams, birthGrams) {
  if (grams == null || !birthGrams) return null;
  return Math.round(((grams - birthGrams) / birthGrams) * 100);
}

export const GENDER_META = {
  boy: { label: 'Boy', color: 'var(--c-boy)' },
  girl: { label: 'Girl', color: 'var(--c-girl)' },
  unspecified: { label: 'Baby', color: 'var(--c-neutral)' },
};

export const KIND_META = {
  feed: { label: 'Feed', color: 'var(--c-breast)' },
  pump: { label: 'Pump', color: 'var(--c-pump)' },
  diaper: { label: 'Diaper', color: 'var(--c-diaper)' },
  med: { label: 'Medication', color: 'var(--c-med)' },
  milestone: { label: 'Milestone', color: 'var(--c-milestone)' },
  sleep: { label: 'Sleep', color: 'var(--c-sleep)' },
  measurement: { label: 'Measurement', color: 'var(--c-measure)' },
  temperature: { label: 'Temperature', color: 'var(--c-temp)' },
  bp: { label: 'Blood pressure', color: 'var(--c-bp)' },
  sugar: { label: 'Blood sugar', color: 'var(--c-sugar)' },
  period: { label: 'Period', color: 'var(--c-period)' },
  period_end: { label: 'Period end', color: 'var(--c-period)' },
  symptom: { label: 'Symptom', color: 'var(--c-symptom)' },
};

// A period start, its end, and the symptoms logged inside it are three event
// types but one thing to filter by, so the filter offers a single "Period" row
// and folds the other two into it.
export const PERIOD_KINDS = ['period', 'period_end', 'symptom'];
export const filterKind = (kind) => (PERIOD_KINDS.includes(kind) ? 'period' : kind);

// Inline style for a colored "icon tile": a faint tint of the kind color as the
// background with the full color as the foreground. Shared by the timeline,
// history, and filter UIs so every icon chip reads the same.
export function tile(color) {
  return { background: `color-mix(in srgb, ${color} 14%, var(--c-card))`, color };
}

// Temperature reading -> "98.6°F". Trims a trailing ".0" so whole numbers read
// cleanly.
export function formatTemp(temp, unit) {
  if (temp == null) return null;
  const n = +Number(temp).toFixed(1);
  return `${n}°${unit === 'C' ? 'C' : 'F'}`;
}

// How the temperature was taken.
export const TEMP_METHODS = [
  { value: 'oral', label: 'Oral' },
  { value: 'forehead', label: 'Forehead' },
  { value: 'axillary', label: 'Axillary' }, // under the armpit
];

export const tempMethodLabel = (v) => TEMP_METHODS.find((m) => m.value === v)?.label ?? null;

// Blood pressure -> "120/80". Returns null if either number is missing.
export function formatBP(systolic, diastolic) {
  if (systolic == null || diastolic == null) return null;
  return `${systolic}/${diastolic}`;
}

// mg/dL ⇄ mmol/L for blood glucose. 1 mmol/L = 18.0182 mg/dL.
export const MGDL_PER_MMOL = 18.0182;

// Blood sugar -> "95 mg/dL" / "5.3 mmol/L". mg/dL reads as a whole number,
// mmol/L to one decimal. Returns null if the value is missing.
export function formatBloodSugar(value, unit) {
  if (value == null) return null;
  if (unit === 'mmol/L') return `${+Number(value).toFixed(1)} mmol/L`;
  return `${Math.round(Number(value))} mg/dL`;
}

// When a glucose reading was taken — the context that makes the number readable.
export const GLUCOSE_CONTEXTS = [
  { value: 'fasting', label: 'Fasting' },
  { value: 'before_meal', label: 'Before meal' },
  { value: 'after_meal', label: 'After meal' },
  { value: 'bedtime', label: 'Bedtime' },
  { value: 'random', label: 'Random' },
];

export const glucoseContextLabel = (v) => GLUCOSE_CONTEXTS.find((c) => c.value === v)?.label ?? null;

/* --------------------------- periods & symptoms --------------------------- */

// A period's start and end are only recorded to the day and which half of it,
// which is all a caregiver can reliably say days after the fact. The instant
// stored alongside (see the schema comment in db.js) sits mid-half so the event
// sorts and buckets sensibly; these hours are what the form writes.
export const HALF_HOURS = { am: 9, pm: 21 };
export const PERIOD_HALVES = [
  { value: 'am', label: 'AM' },
  { value: 'pm', label: 'PM' },
];
export const halfLabel = (v) => (v === 'pm' ? 'PM' : 'AM');
// Which half of the day it is right now — the default when logging a start/end.
export const currentHalf = () => (new Date().getHours() < 12 ? 'am' : 'pm');

// A local 'YYYY-MM-DD' plus a half, as the ISO instant to store.
export function isoFromDayHalf(day, half) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, HALF_HOURS[half] ?? HALF_HOURS.am, 0, 0, 0).toISOString();
}

// ISO -> the local 'YYYY-MM-DD' a date input wants.
export const dayFromIso = (iso) => new Date(iso).toLocaleDateString('en-CA');

// "Jul 28 · AM" — how a period start or end reads, given the day it happened and
// the half the caregiver picked.
export function formatDayHalf(iso, half) {
  if (!iso) return null;
  const day = new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${day} · ${halfLabel(half)}`;
}

// Whole calendar days between two instants, on the local clock.
const localDayStamp = (iso) => {
  const d = new Date(iso);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
export const daysBetween = (fromIso, toIso) => Math.round((localDayStamp(toIso) - localDayStamp(fromIso)) / 86400000);

// Which day of the period a moment falls on. The start day is day 1.
export const periodDay = (period, atIso = new Date().toISOString()) =>
  daysBetween(period.start_time, atIso) + 1;

// Length of a completed period in days, counting both the first and the last day
// (so a period that starts and ends on one day is 1 day). Null while it's still
// running.
export const periodLengthDays = (period) =>
  period.end_time ? daysBetween(period.start_time, period.end_time) + 1 : null;

// The local-midnight span each period in a timeline covers. A period that
// hasn't ended yet runs through today. The month calendar outlines every day of
// a run off this, and the day summary asks it which period a day sits inside —
// a period is a stretch of days, not just the two events that bound it.
export function periodRanges(items) {
  const ranges = [];
  for (const it of items) {
    if (it.kind !== 'period') continue;
    const start = new Date(it.start_time ?? it.when);
    start.setHours(0, 0, 0, 0);
    const end = it.end_time ? new Date(it.end_time) : new Date();
    end.setHours(0, 0, 0, 0);
    if (end >= start) ranges.push({ item: it, start, end });
  }
  return ranges;
}

// The period covering `date` (a Date), or null if that day had none.
export function periodCovering(items, date) {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  return periodRanges(items).find((r) => day >= r.start && day <= r.end)?.item ?? null;
}

// "5 days" / "1 day", or null when there's no count.
export const formatDays = (n) => (n == null ? null : `${n} ${n === 1 ? 'day' : 'days'}`);

// How bad a symptom was.
export const SYMPTOM_SEVERITIES = [
  { value: 'mild', label: 'Mild' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'severe', label: 'Severe' },
];

export const severityLabel = (v) => SYMPTOM_SEVERITIES.find((s) => s.value === v)?.label ?? null;

// One-line summary of a measurement, e.g. "8 lb 4 oz · 21.5 in". Defaults to the
// unit the value was entered in, but callers can pass the app's display-unit
// preference to render every measurement consistently. Returns null only if
// neither was recorded.
export function measurementSummary(m, weightUnit = m.weight_unit, heightUnit = m.height_unit) {
  const parts = [formatWeight(m.weight_grams, weightUnit), formatHeight(m.height_cm, heightUnit)].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

// Where a measurement was taken. Rows from before this was tracked have none.
export const MEASUREMENT_SOURCE_LABELS = { home: 'Home', doctor: 'Doctor' };

// Feeding sub-types (breast / bottle / both / solid)
export const FEED_TYPE_META = {
  breast: { label: 'Breast feed', color: 'var(--c-breast)' },
  bottle: { label: 'Bottle', color: 'var(--c-bottle)' },
  both: { label: 'Combo feed', color: 'var(--c-both)' },
  solid: { label: 'Solids', color: 'var(--c-solid)' },
};

/* ----------------------- stool (dirty diaper) detail ----------------------- */

// How much — ordered light → blowout.
export const STOOL_AMOUNTS = [
  { value: 'light', label: 'Light' },
  { value: 'medium', label: 'Medium' },
  { value: 'heavy', label: 'Heavy' },
  { value: 'blowout', label: 'Blowout' },
];

// Common infant stool colors with a representative swatch.
export const STOOL_COLORS = [
  { value: 'yellow', label: 'Yellow', hex: '#e3b505' },
  { value: 'green', label: 'Green', hex: '#6f8f3a' },
  { value: 'brown', label: 'Brown', hex: '#7a5230' },
  { value: 'tan', label: 'Tan', hex: '#c2a878' },
  { value: 'orange', label: 'Orange', hex: '#d98a2b' },
  { value: 'black', label: 'Black', hex: '#2b2b2b' },
  { value: 'red', label: 'Red', hex: '#b03a3a' },
];

// Five textures.
export const STOOL_TEXTURES = [
  { value: 'runny', label: 'Runny' },
  { value: 'seedy', label: 'Seedy' },
  { value: 'pasty', label: 'Pasty' },
  { value: 'mushy', label: 'Mushy' },
  { value: 'pebbles', label: 'Pebbles' },
];

const labelFrom = (list, value) => list.find((o) => o.value === value)?.label ?? null;
export const stoolAmountLabel = (v) => labelFrom(STOOL_AMOUNTS, v);
export const stoolTextureLabel = (v) => labelFrom(STOOL_TEXTURES, v);
export const stoolColor = (v) => STOOL_COLORS.find((c) => c.value === v) ?? null;
