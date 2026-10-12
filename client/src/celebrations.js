// What's worth a celebration when an entry is logged, and the hook forms call
// after a create to check for (and show) one.
import { useCallback } from 'react';
import { api } from './api.js';
import { formatWeight } from './utils.js';
import { useBaby } from './context/BabyContext.jsx';
import { useSettings } from './context/SettingsContext.jsx';
import { useCelebrate } from './components/Celebration.jsx';

// Every COUNT_STEP-th entry of a kind (100th pump, 200th diaper, …) is a party.
const COUNT_STEP = 100;
const COUNT_NOUNS = {
  feed: 'feed',
  pump: 'pump',
  diaper: 'diaper',
  med: 'medication dose',
  milestone: 'milestone',
  sleep: 'sleep',
  measurement: 'measurement',
  temperature: 'temperature reading',
  bp: 'blood pressure reading',
  sugar: 'blood sugar reading',
  period: 'period',
  symptom: 'symptom',
};

// Birth-weight multiples, biggest first so a single entry that somehow jumps
// several only celebrates the highest.
const WEIGHT_MULTIPLES = [
  { k: 4, title: 'Quadrupled birth weight!' },
  { k: 3, title: 'Tripled birth weight!' },
  { k: 2, title: 'Doubled birth weight!' },
  { k: 1, title: 'Back to birth weight!' },
];

// The reasons to celebrate `entry` (a just-created row of `kind`), given the
// subject's full timeline after the create and, for a baby, their profile.
export function findCelebrations(kind, entry, items, baby, weightUnit) {
  const reasons = [];

  if (kind === 'milestone') {
    reasons.push({ emoji: '🌟', title: entry.name || 'New milestone!', message: 'A new milestone, logged forever.' });
  }

  // A weight multiple counts the first time any measurement reaches it, so
  // re-logging a heavier weight later doesn't celebrate "doubled" again.
  const birthG = baby?.weight_grams;
  if (kind === 'measurement' && entry.weight_grams != null && birthG) {
    const prevMax = Math.max(
      0,
      ...items
        .filter((i) => i.kind === 'measurement' && i.id !== entry.id && i.weight_grams != null)
        .map((i) => i.weight_grams)
    );
    const hit = WEIGHT_MULTIPLES.find(({ k }) => entry.weight_grams >= k * birthG && prevMax < k * birthG);
    if (hit) {
      reasons.push({
        emoji: '📈',
        title: hit.title,
        message: `${formatWeight(birthG, weightUnit)} at birth, ${formatWeight(entry.weight_grams, weightUnit)} now.`,
      });
    }
  }

  const count = items.filter((i) => i.kind === kind).length;
  if (COUNT_NOUNS[kind] && count > 0 && count % COUNT_STEP === 0) {
    reasons.push({
      emoji: '🎉',
      title: `${count.toLocaleString()}th ${COUNT_NOUNS[kind]}!`,
      message: `Another hundred in the books.`,
    });
  }

  if (kind === 'diaper' && entry.stool_amount === 'blowout') {
    reasons.push({ emoji: '💩', title: 'Blowout!', message: 'You survived it. Godspeed with the laundry.' });
  }

  return reasons;
}

// Returns `(kind, createdEntry, { babyId } | { caregiverId })`. Call it right
// after a successful create; it pulls the subject's timeline (for counts and
// past weights) in the background and shows a celebration if one is due.
// Failures are swallowed — a missed party shouldn't surface as an error.
export function useCelebrateEntry() {
  const celebrate = useCelebrate();
  const { babies } = useBaby();
  const { weightUnit } = useSettings();

  return useCallback(
    (kind, entry, { babyId, caregiverId } = {}) => {
      if (!entry) return;
      const load = caregiverId != null ? api.caregiverTimeline(caregiverId) : api.timeline(babyId);
      load
        .then((items) => {
          const baby = caregiverId != null ? null : babies.find((b) => b.id === Number(babyId));
          celebrate(findCelebrations(kind, entry, items, baby, weightUnit));
        })
        .catch(() => {});
    },
    [celebrate, babies, weightUnit]
  );
}
