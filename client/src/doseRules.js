// Dose spacing (Settings → Medications): a minimum time between doses and a
// maximum per 24 hours. The dose form uses these to show when the next dose is
// OK and to warn, never block, before saving one outside them.

const HOUR = 3600000;
const DAY = 24 * HOUR;

export function spanText(ms) {
  const minutes = Math.round(ms / 60000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
}

// "every 4h · max 5 a day", or '' with no limits set.
export function limitsText(med) {
  const bits = [];
  if (med.min_interval_minutes) bits.push(`every ${spanText(med.min_interval_minutes * 60000)}`);
  if (med.max_per_day) bits.push(`max ${med.max_per_day} a day`);
  return bits.join(' · ');
}

const timesOf = (doses, name, excludeId) =>
  doses
    .filter((d) => d.id !== excludeId && d.name.toLowerCase() === name.toLowerCase())
    .map((d) => Date.parse(d.time))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);

/* Checks a dose of `med` at `atMs` against the others logged (`doses`; the one
   being edited, `excludeId`, left out). Returns the problems as sentences:
   [] when it is within the limits. */
export function doseProblems(med, doses, atMs, excludeId) {
  const times = timesOf(doses, med.name, excludeId);
  const problems = [];
  if (med.min_interval_minutes) {
    const min = med.min_interval_minutes * 60000;
    // The closest dose either side: back-dating a dose can land it too close to a later one.
    const nearest = times.reduce((best, t) => (best === null || Math.abs(t - atMs) < Math.abs(best - atMs) ? t : best), null);
    if (nearest !== null && Math.abs(nearest - atMs) < min) {
      const gap = spanText(Math.abs(nearest - atMs));
      problems.push(
        `${nearest <= atMs ? `The last dose was ${gap} before this one` : `Another dose is logged ${gap} after this one`}; doses should be at least ${spanText(min)} apart.`
      );
    }
  }
  if (med.max_per_day) {
    // Every 24-hour stretch containing this dose; the busiest decides.
    const all = [...times, atMs].sort((a, b) => a - b);
    let most = 0;
    for (const start of all) {
      if (start > atMs || start <= atMs - DAY) continue;
      most = Math.max(most, all.filter((t) => t >= start && t < start + DAY).length);
    }
    if (most > med.max_per_day) {
      problems.push(`That makes ${most} doses in 24 hours; the limit is ${med.max_per_day}.`);
    }
  }
  return problems;
}

/* For the form: the latest dose before `nowMs`, and when the next one is within
   the limits (null when it already is). */
export function doseStatus(med, doses, nowMs, excludeId) {
  const times = timesOf(doses, med.name, excludeId).filter((t) => t <= nowMs);
  const last = times.length ? times[times.length - 1] : null;
  let nextOk = nowMs;
  if (last !== null && med.min_interval_minutes) nextOk = Math.max(nextOk, last + med.min_interval_minutes * 60000);
  if (med.max_per_day) {
    const recent = times.filter((t) => t > nowMs - DAY);
    // At the limit: OK once the oldest dose that keeps it there is 24 hours old.
    if (recent.length >= med.max_per_day) nextOk = Math.max(nextOk, recent[recent.length - med.max_per_day] + DAY);
  }
  return { last, nextOk: nextOk > nowMs ? nextOk : null };
}
