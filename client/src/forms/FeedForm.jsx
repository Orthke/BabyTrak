import { useState, useCallback, useRef, useEffect } from 'react';
import BreastTimer from '../components/BreastTimer.jsx';
import DurationTimer from '../components/DurationTimer.jsx';
import DateTimeField from '../components/DateTimeField.jsx';
import { api } from '../api.js';
import { toLocalInput, fromLocalInput, nowLocalInput, formatDuration, convertVolume } from '../utils.js';
import { Stopwatch, Pencil } from '../icons.jsx';
import { FEED_TYPE_ICONS } from '../icons.jsx';
import { useDirty, useRequestClose } from '../components/Modal.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useFutureEntryConfirm } from '../components/useFutureEntryConfirm.jsx';
import { useCelebrateEntry } from '../celebrations.js';

export const FEED_TYPES = [
  { key: 'breast', label: 'Breast' },
  { key: 'bottle', label: 'Bottle' },
  { key: 'both', label: 'Both' },
  { key: 'solid', label: 'Solid' },
];

// initialType: the feed type to start on instead of the default (a reminder
// about solids opens the form this way).
export default function FeedForm({ onSaved, onCancel, notify, babyId, entry, initialType }) {
  const celebrateEntry = useCelebrateEntry();
  const isEdit = !!entry;
  // Editing an existing entry is always manual — a stopwatch can't run for a
  // feed that already happened. Only new entries follow the setting.
  const { volumeUnit: defaultVolumeUnit, timingMode, defaultFeedType } = useSettings();
  const initialMode = isEdit ? 'manual' : timingMode;
  const [type, setType] = useState(entry?.type ?? initialType ?? defaultFeedType); // 'breast' | 'bottle' | 'both' | 'solid'
  const [start, setStart] = useState(entry ? toLocalInput(entry.start_time) : nowLocalInput());

  // breast portion
  const [mode, setMode] = useState(initialMode); // 'timer' | 'manual'
  const [sides, setSides] = useState({ left: entry?.left_seconds ?? 0, right: entry?.right_seconds ?? 0 });

  // bottle portion
  const [amount, setAmount] = useState(entry?.amount != null ? String(entry.amount) : '');
  const [unit, setUnit] = useState(entry?.unit ?? defaultVolumeUnit);
  const [bottleMode, setBottleMode] = useState(initialMode); // 'timer' | 'manual'
  const [bottleSeconds, setBottleSeconds] = useState(entry?.bottle_seconds ?? 0);

  // solid portion: just what was eaten; the feed is logged at the start time
  const [food, setFood] = useState(entry?.food ?? '');
  const [pastFoods, setPastFoods] = useState([]);

  // shared
  const [milkType, setMilkType] = useState(entry?.milk_type ?? 'breast');
  const [comment, setComment] = useState(entry?.comment ?? '');
  const [saving, setSaving] = useState(false);
  const { requestFutureConfirm, futureConfirm } = useFutureEntryConfirm();

  // Most recent pump that recorded a volume — lets the user log "fed the bottle
  // we just pumped" without re-typing the amount.
  const [lastPump, setLastPump] = useState(null);
  useEffect(() => {
    if (babyId == null) return;
    let cancelled = false;
    api
      .listPumps(babyId)
      .then((pumps) => {
        if (cancelled) return;
        const withAmount = pumps
          .filter((p) => p.amount != null)
          .sort((a, b) => new Date(b.start_time) - new Date(a.start_time));
        setLastPump(withAmount[0] ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [babyId]);

  // Foods logged before, most recent first, so repeat foods are one tap away.
  useEffect(() => {
    if (babyId == null) return;
    let cancelled = false;
    api
      .listFeedings(babyId)
      .then((feeds) => {
        if (cancelled) return;
        const seen = new Map();
        for (const f of feeds) {
          const name = f.type === 'solid' ? f.food?.trim() : null;
          if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
        }
        setPastFoods([...seen.values()]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [babyId]);

  const isSolid = type === 'solid';
  const hasBreast = type === 'breast' || type === 'both';
  const hasBottle = type === 'bottle' || type === 'both';

  const updateSides = useCallback((updater) => {
    setSides((prev) => (typeof updater === 'function' ? updater(prev) : updater));
  }, []);

  const setManualMinutes = (side, minutes) => {
    const m = Math.max(0, Number(minutes) || 0);
    setSides((prev) => ({ ...prev, [side]: Math.round(m * 60) }));
  };

  const updateBottleSeconds = useCallback((updater) => {
    setBottleSeconds((prev) => (typeof updater === 'function' ? updater(prev) : updater));
  }, []);

  const setBottleManualMinutes = (minutes) => {
    setBottleSeconds(Math.round(Math.max(0, Number(minutes) || 0) * 60));
  };

  // Switching ml/oz converts whatever amount is already entered instead of
  // just relabeling it.
  const switchUnit = (next) => {
    if (next === unit) return;
    if (amount !== '' && Number.isFinite(Number(amount))) {
      setAmount(String(convertVolume(Number(amount), unit, next)));
    }
    setUnit(next);
  };

  const totalSeconds = sides.left + sides.right;
  // A breast feed can be logged with zero time (an attempt to nurse that didn't
  // take); it shows as "Attempted to feed". Bottle still needs an amount.
  const breastOk = true;
  const bottleOk = !hasBottle || (amount !== '' && Number(amount) > 0);
  const solidOk = !isSolid || food.trim() !== '';
  const valid = breastOk && bottleOk && solidOk;

  const requestClose = useRequestClose();
  // Dirty = changed from how the form opened.
  const sig = [type, start, sides.left, sides.right, amount, unit, bottleSeconds, milkType, food, comment].join('|');
  const initialSig = useRef(sig);
  useDirty(sig !== initialSig.current);

  const save = async () => {
    const startIso = fromLocalInput(start);
    const activeSeconds = (hasBreast ? totalSeconds : 0) + (hasBottle ? bottleSeconds : 0);
    const endIso = activeSeconds > 0 ? new Date(new Date(startIso).getTime() + activeSeconds * 1000).toISOString() : null;
    if (!(await requestFutureConfirm([startIso, endIso]))) return;
    setSaving(true);
    try {
      const payload = {
        type,
        start_time: startIso,
        end_time: endIso,
        left_seconds: hasBreast ? sides.left : 0,
        right_seconds: hasBreast ? sides.right : 0,
        bottle_seconds: hasBottle ? bottleSeconds : 0,
        amount: hasBottle && amount !== '' ? Number(amount) : null,
        unit,
        milk_type: milkType,
        food: isSolid ? food.trim() : null,
        comment: comment.trim() || null,
      };
      if (isEdit) await api.updateFeeding(entry.id, payload);
      else celebrateEntry('feed', await api.createFeeding(payload, babyId), { babyId });
      notify?.(isEdit ? 'Feed updated' : 'Feed saved');
      onSaved?.();
    } catch (e) {
      notify?.('Error: ' + e.message);
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="field">
        <label>What kind of feed?</label>
        <div className="segmented">
          {FEED_TYPES.map((t) => {
            const Icon = FEED_TYPE_ICONS[t.key];
            return (
              <button key={t.key} type="button" className={type === t.key ? 'active' : ''} onClick={() => setType(t.key)}>
                <Icon size={15} /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="field">
        <label>{isSolid ? 'Time' : 'Start time'}</label>
        <DateTimeField value={start} onChange={setStart} />
      </div>

      {/* Breast portion */}
      {hasBreast && (
        <>
          <div className="field">
            <label>Nursing time</label>
            <div className="segmented">
              <button type="button" className={mode === 'timer' ? 'active' : ''} onClick={() => setMode('timer')}>
                <Stopwatch size={15} /> Timer
              </button>
              <button type="button" className={mode === 'manual' ? 'active' : ''} onClick={() => setMode('manual')}>
                <Pencil size={15} /> Manual
              </button>
            </div>
          </div>

          {mode === 'timer' ? (
            <div className="field">
              <BreastTimer value={sides} onChange={updateSides} />
            </div>
          ) : (
            <div className="field">
              <div className="row">
                <div>
                  <label>Left (min)</label>
                  <input
                    type="number"
                    min="0"
                    inputMode="decimal"
                    value={sides.left ? +(sides.left / 60).toFixed(1) : ''}
                    placeholder="0"
                    onChange={(e) => setManualMinutes('left', e.target.value)}
                  />
                </div>
                <div>
                  <label>Right (min)</label>
                  <input
                    type="number"
                    min="0"
                    inputMode="decimal"
                    value={sides.right ? +(sides.right / 60).toFixed(1) : ''}
                    placeholder="0"
                    onChange={(e) => setManualMinutes('right', e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="field">
            <label>Nursing total: {formatDuration(totalSeconds)}</label>
          </div>
        </>
      )}

      {/* Bottle portion */}
      {hasBottle && (
        <>
          <div className="field">
            <label>Bottle time</label>
            <div className="segmented">
              <button
                type="button"
                className={bottleMode === 'timer' ? 'active' : ''}
                onClick={() => setBottleMode('timer')}
              >
                <Stopwatch size={15} /> Timer
              </button>
              <button
                type="button"
                className={bottleMode === 'manual' ? 'active' : ''}
                onClick={() => setBottleMode('manual')}
              >
                <Pencil size={15} /> Manual
              </button>
            </div>
          </div>

          {bottleMode === 'timer' ? (
            <div className="field">
              <DurationTimer value={bottleSeconds} onChange={updateBottleSeconds} accent="var(--c-bottle)" />
            </div>
          ) : (
            <div className="field">
              <label>Minutes</label>
              <input
                type="number"
                min="0"
                inputMode="decimal"
                value={bottleSeconds ? +(bottleSeconds / 60).toFixed(1) : ''}
                placeholder="0"
                onChange={(e) => setBottleManualMinutes(e.target.value)}
              />
            </div>
          )}

          <div className="field">
            <label>Bottle time: {formatDuration(bottleSeconds)}</label>
          </div>

          <div className="field">
            <label>Bottle amount</label>
            <div className="row">
              <input
                type="number"
                min="0"
                step="0.5"
                inputMode="decimal"
                value={amount}
                placeholder="0"
                onChange={(e) => setAmount(e.target.value)}
                style={{ flex: 2 }}
              />
              <div className="segmented" style={{ flex: 1 }}>
                <button type="button" className={unit === 'ml' ? 'active' : ''} onClick={() => switchUnit('ml')}>
                  ml
                </button>
                <button type="button" className={unit === 'oz' ? 'active' : ''} onClick={() => switchUnit('oz')}>
                  oz
                </button>
              </div>
            </div>
            {lastPump && (
              <button
                type="button"
                className="btn btn-ghost use-last-pump"
                onClick={() => {
                  setAmount(String(lastPump.amount));
                  setUnit(lastPump.unit);
                }}
              >
                Used last pump volume ({lastPump.amount} {lastPump.unit})
              </button>
            )}
          </div>
        </>
      )}

      {/* Solid portion */}
      {isSolid && (
        <div className="field">
          <label>What was fed?</label>
          <input
            type="text"
            list="past-foods"
            value={food}
            placeholder="e.g. mashed banana"
            onChange={(e) => setFood(e.target.value)}
          />
          <datalist id="past-foods">
            {pastFoods.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </div>
      )}

      {!isSolid && (
        <div className="field">
          <label>{hasBottle ? 'Bottle milk' : 'Milk type'}</label>
          <div className="segmented">
            <button
              type="button"
              className={milkType === 'breast' ? 'active' : ''}
              onClick={() => setMilkType('breast')}
            >
              Breast milk
            </button>
            <button
              type="button"
              className={milkType === 'formula' ? 'active' : ''}
              onClick={() => setMilkType('formula')}
            >
              Formula
            </button>
          </div>
        </div>
      )}

      <div className="field">
        <label>Comment</label>
        <textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Anything to note?" />
      </div>

      <button className="btn btn-primary" disabled={saving || !valid} onClick={save}>
        {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Save feed'}
      </button>
      <button className="btn btn-ghost" onClick={requestClose}>
        Cancel
      </button>
      {futureConfirm}
    </div>
  );
}
