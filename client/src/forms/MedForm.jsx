import { useState, useEffect, useRef } from 'react';
import { api } from '../api.js';
import { toLocalInput, fromLocalInput, nowLocalInput, formatTime, timeAgo } from '../utils.js';
import DateTimeField from '../components/DateTimeField.jsx';
import { useDirty, useRequestClose } from '../components/Modal.jsx';
import { useFutureEntryConfirm } from '../components/useFutureEntryConfirm.jsx';
import { useCelebrateEntry } from '../celebrations.js';
import { useConfirm } from '../components/useConfirm.jsx';
import { doseProblems, doseStatus, limitsText } from '../doseRules.js';

export const UNITS = ['pills', 'mg', 'drops', 'ml'];
const CUSTOM = '__custom__';

// "3:40 PM", with the day when it isn't today ("Tue 3:40 PM").
function okAt(ms) {
  const d = new Date(ms);
  const time = formatTime(d.toISOString());
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${time}`;
}

// initialMed: a medication name to start with (a reminder notification opens
// the form this way).
export default function MedForm({ onSaved, onCancel, notify, babyId, caregiverId, entry, initialMed }) {
  const celebrateEntry = useCelebrateEntry();
  const isEdit = !!entry;
  const forCaregiver = !!caregiverId;
  const category = forCaregiver ? 'caregiver' : 'baby';
  const [meds, setMeds] = useState([]); // catalog, hidden ones included
  const [selected, setSelected] = useState('');
  // The medication an edited dose was logged as, kept in the dropdown even if hidden.
  const [entryMedId, setEntryMedId] = useState(null);
  const [customName, setCustomName] = useState(entry?.name ?? '');
  const [time, setTime] = useState(entry ? toLocalInput(entry.time) : nowLocalInput());
  const [amount, setAmount] = useState(entry?.amount != null ? String(entry.amount) : '');
  const [unit, setUnit] = useState(entry?.unit ?? (forCaregiver ? 'pills' : 'ml'));
  const [comment, setComment] = useState(entry?.comment ?? '');
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(!isEdit);
  const { requestFutureConfirm, futureConfirm } = useFutureEntryConfirm();
  const { confirm, confirmDialog } = useConfirm();
  const [doses, setDoses] = useState([]); // this person's logged doses, for the dose limits

  useEffect(() => {
    (forCaregiver ? api.listCaregiverMedDoses(caregiverId) : api.listMedDoses(babyId))
      .then(setDoses)
      .catch(() => {}); // only feeds the hints and warnings below
  }, [forCaregiver, caregiverId, babyId]);

  useEffect(() => {
    api
      .listMedications(category, { includeHidden: true })
      .then((list) => {
        setMeds(list);
        if (isEdit) {
          const match = list.find((m) => m.name.toLowerCase() === entry.name.toLowerCase());
          if (match) setEntryMedId(String(match.id));
          setSelected(match ? String(match.id) : CUSTOM);
          setReady(true);
        } else if (initialMed) {
          const match = list.find((m) => !m.hidden && m.name.toLowerCase() === initialMed.toLowerCase());
          if (match) {
            setSelected(String(match.id));
            setCustomName(match.name);
            if (match.default_unit && UNITS.includes(match.default_unit)) setUnit(match.default_unit);
            if (match.default_amount != null) setAmount(String(match.default_amount));
          }
        }
      })
      .catch((e) => notify?.('Error: ' + e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Prefill the medication's default dose (set in Settings). Picking from the
  // dropdown always takes it; a typed name only fills an empty amount.
  const applyDefaults = (med, { keepAmount }) => {
    if (med.default_unit && UNITS.includes(med.default_unit)) setUnit(med.default_unit);
    if (med.default_amount != null && !(keepAmount && amount !== '')) setAmount(String(med.default_amount));
  };

  const syncFromName = (nextName) => {
    const match = meds.find((m) => m.name.toLowerCase() === nextName.trim().toLowerCase());
    if (match) applyDefaults(match, { keepAmount: true });
  };

  const onSelect = (value) => {
    // Switching from one medication to another never carries the first one's
    // dose over: the new one's default, or an empty amount.
    const switching = selected !== '' && selected !== CUSTOM;
    setSelected(value);
    if (value === CUSTOM || value === '') return;
    const med = meds.find((m) => String(m.id) === value);
    if (med) {
      setCustomName(med.name);
      if (switching && med.default_amount == null) setAmount('');
      applyDefaults(med, { keepAmount: false });
    }
  };

  const options = meds.filter((m) => !m.hidden || String(m.id) === entryMedId);

  const isCustom = selected === CUSTOM;
  const resolvedName = isCustom ? customName.trim() : meds.find((m) => String(m.id) === selected)?.name?.trim() ?? '';

  const requestClose = useRequestClose();
  const sig = [resolvedName, amount, unit, comment, time].join('|');
  const initialSig = useRef(null);
  useEffect(() => {
    if (ready && initialSig.current === null) initialSig.current = sig;
  }, [ready, sig]);
  useDirty(ready && initialSig.current !== null && sig !== initialSig.current);

  const valid = resolvedName !== '';
  const selectedMed = meds.find((m) => m.name.toLowerCase() === resolvedName.toLowerCase()) ?? null;
  const status = selectedMed ? doseStatus(selectedMed, doses, Date.now(), entry?.id) : null;

  const save = async () => {
    if (!valid) return;
    const timeIso = fromLocalInput(time);
    if (!(await requestFutureConfirm([timeIso]))) return;
    const problems = selectedMed ? doseProblems(selectedMed, doses, Date.parse(timeIso), entry?.id) : [];
    if (
      problems.length &&
      !(await confirm({
        title: `Outside the limits for ${selectedMed.name}`,
        message: problems.join(' '),
        confirmLabel: 'Save anyway',
        cancelLabel: 'Go back',
        danger: true,
      }))
    ) {
      return;
    }
    setSaving(true);
    try {
      // A hidden medication typed in again as a new one comes back to the list.
      await api.createMedication({ name: resolvedName, default_unit: unit, category, unhide: isCustom });
      const payload = {
        name: resolvedName,
        amount: amount === '' ? null : Number(amount),
        unit,
        time: timeIso,
        comment: comment.trim() || null,
      };
      if (isEdit) await api.updateMedDose(entry.id, payload);
      else if (forCaregiver) celebrateEntry('med', await api.createCaregiverMedDose(payload, caregiverId), { caregiverId });
      else celebrateEntry('med', await api.createMedDose(payload, babyId), { babyId });
      notify?.(isEdit ? 'Medication updated' : 'Medication saved');
      onSaved?.();
    } catch (e) {
      notify?.('Error: ' + e.message);
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="field">
        <label>Medication</label>
        <select className="select" value={selected} onChange={(e) => onSelect(e.target.value)}>
          <option value="" disabled>
            Choose a medication…
          </option>
          {options.map((m) => (
            <option key={m.id} value={String(m.id)}>
              {m.name}
            </option>
          ))}
          <option value={CUSTOM}>+ Add new medication…</option>
        </select>
        {status && (status.last !== null || status.nextOk) && (
          <p className={`dose-status ${status.nextOk && !isEdit ? 'wait' : ''}`}>
            {status.last !== null ? `Last given ${timeAgo(new Date(status.last).toISOString())}` : 'Not given yet'}
            {status.nextOk ? ` · next dose OK after ${okAt(status.nextOk)}` : limitsText(selectedMed) ? ' · OK to give now' : ''}
          </p>
        )}
      </div>

      {isCustom && (
        <div className="field">
          <label>New medication</label>
          <input
            type="text"
            value={customName}
            placeholder="e.g. Children's Benadryl"
            onChange={(e) => setCustomName(e.target.value)}
            onBlur={() => syncFromName(customName)}
            autoFocus
          />
        </div>
      )}

      <div className="field">
        <label>Time</label>
        <DateTimeField value={time} onChange={setTime} />
      </div>

      <div className="field">
        <label>Dose</label>
        <div className="row">
          <input
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={amount}
            placeholder="0"
            onChange={(e) => setAmount(e.target.value)}
            style={{ flex: 2 }}
          />
          <div className="segmented" style={{ flex: 1.6 }}>
            {UNITS.map((u) => (
              <button key={u} type="button" className={unit === u ? 'active' : ''} onClick={() => setUnit(u)}>
                {u}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="field">
        <label>Comment</label>
        <textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Reason, reaction, anything to note?" />
      </div>

      <button className="btn btn-primary" disabled={saving || !valid} onClick={save}>
        {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Save medication'}
      </button>
      <button className="btn btn-ghost" onClick={requestClose}>
        Cancel
      </button>
      {futureConfirm}
      {confirmDialog}
    </div>
  );
}
