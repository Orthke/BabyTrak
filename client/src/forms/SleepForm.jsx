import { useState, useRef } from 'react';
import DateTimeField from '../components/DateTimeField.jsx';
import { api, serverNow } from '../api.js';
import { toLocalInput, fromLocalInput, nowLocalInput, formatDuration } from '../utils.js';
import { useDirty, useRequestClose } from '../components/Modal.jsx';
import { useFutureEntryConfirm } from '../components/useFutureEntryConfirm.jsx';
import { Trash3 } from '../icons.jsx';
import { useCelebrateEntry } from '../celebrations.js';

export default function SleepForm({ onSaved, onCancel, onDiscarded, notify, babyId, entry }) {
  const celebrateEntry = useCelebrateEntry();
  const isEdit = !!entry;
  const [start, setStart] = useState(entry ? toLocalInput(entry.start_time) : nowLocalInput());
  // An in-progress nap (no end_time yet) defaults its end to now so the duration
  // reflects how long it's been running; otherwise use the recorded end.
  const [end, setEnd] = useState(
    entry ? toLocalInput(entry.end_time ?? serverNow()) : nowLocalInput()
  );
  const [comment, setComment] = useState(entry?.comment ?? '');
  const [saving, setSaving] = useState(false);
  const { requestFutureConfirm, futureConfirm } = useFutureEntryConfirm();

  // Duration is always derived from the two timestamps.
  const seconds = Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 1000));
  const endBeforeStart = new Date(end).getTime() <= new Date(start).getTime();

  const save = async () => {
    const startIso = fromLocalInput(start);
    const endIso = fromLocalInput(end);
    if (!(await requestFutureConfirm([startIso, endIso]))) return;
    setSaving(true);
    try {
      const payload = {
        start_time: startIso,
        end_time: endIso,
        comment: comment.trim() || null,
      };
      if (isEdit) await api.updateSleep(entry.id, payload);
      else celebrateEntry('sleep', await api.createSleep(payload, babyId), { babyId });
      notify?.(isEdit ? 'Sleep updated' : 'Sleep saved');
      onSaved?.();
    } catch (e) {
      notify?.('Error: ' + e.message);
      setSaving(false);
    }
  };

  const discard = async () => {
    if (!isEdit || !onDiscarded) return;
    setSaving(true);
    try {
      await api.deleteSleep(entry.id);
      notify?.('Nap discarded');
      onDiscarded();
    } catch (e) {
      notify?.('Error: ' + e.message);
      setSaving(false);
    }
  };

  const valid = !endBeforeStart;

  const requestClose = useRequestClose();
  // Dirty = changed from how the form opened.
  const sig = [start, end, comment].join('|');
  const initialSig = useRef(sig);
  useDirty(sig !== initialSig.current);

  return (
    <div>
      <div className="field">
        <label>Start time</label>
        <DateTimeField value={start} onChange={setStart} />
      </div>

      <div className="field">
        <label>End time</label>
        <DateTimeField value={end} onChange={setEnd} />
      </div>

      <div className="field">
        <label>
          Duration: {endBeforeStart ? 'End must be after start' : formatDuration(seconds)}
        </label>
      </div>

      <div className="field">
        <label>Comment</label>
        <textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Where, how it went, anything to note?" />
      </div>

      <button className="btn btn-primary" disabled={saving || !valid} onClick={save}>
        {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Save sleep'}
      </button>
      <button className="btn btn-ghost" onClick={requestClose}>
        Cancel
      </button>
      {isEdit && onDiscarded && (
        <button className="btn btn-danger-solid" disabled={saving} onClick={discard}>
          <Trash3 size={15} /> Discard nap
        </button>
      )}
      {futureConfirm}
    </div>
  );
}
