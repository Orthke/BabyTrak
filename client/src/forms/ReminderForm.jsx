import { useState, useEffect } from 'react';
import { api } from '../api.js';
import { useBaby } from '../context/BabyContext.jsx';
import { useConfirm } from '../components/useConfirm.jsx';
import { KIND_ICONS, Trash3 } from '../icons.jsx';

// What a reminder can be about, and the options for each. Mirrors
// REMINDER_KINDS in server/reminders.js.
const KINDS = [
  { key: 'sleep', label: 'Sleep', subjects: ['baby'] },
  { key: 'feed', label: 'Feed', subjects: ['baby'] },
  { key: 'diaper', label: 'Diaper', subjects: ['baby'] },
  { key: 'pump', label: 'Pump', subjects: ['baby'] },
  { key: 'med', label: 'Medication', subjects: ['baby', 'caregiver'] },
];
const FILTERS = {
  feed: [
    { value: '', label: 'Any feed' },
    { value: 'milk', label: 'Milk' },
    { value: 'solid', label: 'Solids' },
  ],
  diaper: [
    { value: '', label: 'Any' },
    { value: 'wet', label: 'Wet' },
    { value: 'dirty', label: 'Dirty' },
  ],
};
const MINUTE_STEPS = [0, 15, 30, 45];
const DEFAULT_QUIET = { start: '22:00', end: '07:00' };

export function reminderTitle(r) {
  switch (r.kind) {
    case 'sleep':
      return 'Time awake';
    case 'feed':
      return r.filter === 'milk' ? 'Milk feed' : r.filter === 'solid' ? 'Solids' : 'Feed';
    case 'diaper':
      return r.filter === 'wet' ? 'Wet diaper' : r.filter === 'dirty' ? 'Dirty diaper' : 'Diaper';
    case 'pump':
      return 'Pump';
    case 'med':
      return r.filter || 'Any medication';
    default:
      return r.kind;
  }
}

const span = (minutes) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
};

// "After 3h" / "After 3h awake"
export const reminderAfter = (r) => `After ${span(r.minutes)}${r.kind === 'sleep' ? ' awake' : ''}`;

const clock = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: m ? '2-digit' : undefined });
};
export const quietText = (start, end) => `${clock(start)}–${clock(end)}`;

// The sentence at the bottom of the form: what will actually happen.
function preview({ kind, filter, minutes, name }) {
  const t = span(minutes);
  switch (kind) {
    case 'sleep':
      return `When ${name} has been awake ${t} since the last sleep ended.`;
    case 'feed':
      return `When it's been ${t} since ${name}'s last ${filter === 'milk' ? 'milk feed' : filter === 'solid' ? 'solids' : 'feed'}.`;
    case 'diaper':
      return `When it's been ${t} since ${name}'s last ${filter ? `${filter} diaper` : 'diaper'}.`;
    case 'pump':
      return `When it's been ${t} since the last pump.`;
    case 'med':
      return `When it's been ${t} since ${name}'s last ${filter ? `dose of ${filter}` : 'medication'}.`;
    default:
      return '';
  }
}

export default function ReminderForm({ reminder, notify, onDone }) {
  const { babies, caregivers, subjectType, selectedBaby, selectedCaregiver } = useBaby();
  const { confirm, confirmDialog } = useConfirm();
  const subjects = [
    ...babies.map((b) => ({ type: 'baby', id: b.id, name: b.name })),
    ...caregivers.map((c) => ({ type: 'caregiver', id: c.id, name: c.name })),
  ];
  const current = subjectType === 'caregiver' ? selectedCaregiver : selectedBaby;
  const [subjectKey, setSubjectKey] = useState(
    reminder ? `${reminder.subject_type}:${reminder.subject_id}` : current ? `${subjectType}:${current.id}` : subjects[0] ? `${subjects[0].type}:${subjects[0].id}` : ''
  );
  const subject = subjects.find((s) => `${s.type}:${s.id}` === subjectKey) ?? null;
  const kinds = KINDS.filter((k) => subject && k.subjects.includes(subject.type));

  const [kind, setKind] = useState(reminder?.kind ?? (subjectType === 'caregiver' ? 'med' : 'sleep'));
  const [filter, setFilter] = useState(reminder?.filter ?? '');
  const [hours, setHours] = useState(String(Math.floor((reminder?.minutes ?? 180) / 60)));
  const [mins, setMins] = useState((reminder?.minutes ?? 180) % 60);
  const [quiet, setQuiet] = useState(!!reminder?.quiet_start);
  const [quietStart, setQuietStart] = useState(reminder?.quiet_start ?? DEFAULT_QUIET.start);
  const [quietEnd, setQuietEnd] = useState(reminder?.quiet_end ?? DEFAULT_QUIET.end);
  const [meds, setMeds] = useState([]);
  const [saving, setSaving] = useState(false);

  // A kind this person can't have (switching to a caregiver) falls back to the first they can.
  useEffect(() => {
    if (kinds.length && !kinds.some((k) => k.key === kind)) {
      setKind(kinds[0].key);
      setFilter('');
    }
  }, [kinds, kind]);

  const medCategory = subject?.type === 'caregiver' ? 'caregiver' : 'baby';
  useEffect(() => {
    if (kind !== 'med') return;
    api
      .listMedications(medCategory)
      .then(setMeds)
      .catch((e) => notify?.('Error: ' + e.message));
  }, [kind, medCategory, notify]);

  const pickKind = (k) => {
    setKind(k);
    setFilter('');
  };

  const minutes = (Number(hours) || 0) * 60 + mins;
  const hoursValid = /^\d{1,3}$/.test(hours.trim() || '0') && Number(hours || 0) <= 168;
  const valid = !!subject && hoursValid && minutes >= 15 && minutes <= 7 * 24 * 60 && (!quiet || quietStart !== quietEnd);

  // A medication the reminder names that is now hidden still shows as an option.
  const medOptions = filter && kind === 'med' && !meds.some((m) => m.name.toLowerCase() === filter.toLowerCase())
    ? [...meds, { id: 'current', name: filter }]
    : meds;

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    const payload = {
      subject_type: subject.type,
      subject_id: subject.id,
      kind,
      filter: filter || null,
      minutes,
      quiet_start: quiet ? quietStart : null,
      quiet_end: quiet ? quietEnd : null,
      enabled: reminder ? reminder.enabled : true,
    };
    try {
      if (reminder) await api.updateReminder(reminder.id, payload);
      else await api.createReminder(payload);
      notify?.(reminder ? 'Reminder updated' : 'Reminder added');
      onDone();
    } catch (e) {
      notify?.('Error: ' + e.message);
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!(await confirm({ title: 'Delete this reminder?', confirmLabel: 'Delete', danger: true }))) return;
    try {
      await api.deleteReminder(reminder.id);
      notify?.('Reminder deleted');
      onDone();
    } catch (e) {
      notify?.('Error: ' + e.message);
    }
  };

  return (
    <div>
      {subjects.length > 1 && (
        <div className="field">
          <label>For</label>
          <div className="segmented segmented-wrap">
            {subjects.map((s) => (
              <button
                key={`${s.type}:${s.id}`}
                type="button"
                className={subjectKey === `${s.type}:${s.id}` ? 'active' : ''}
                onClick={() => setSubjectKey(`${s.type}:${s.id}`)}
              >
                {s.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="field">
        <label>Remind me about</label>
        <div className="chip-row wrap">
          {kinds.map((k) => {
            const Icon = KIND_ICONS[k.key];
            return (
              <button key={k.key} type="button" className={`chip ${kind === k.key ? 'active' : ''}`} onClick={() => pickKind(k.key)}>
                <Icon size={16} /> {k.label}
              </button>
            );
          })}
        </div>
      </div>

      {FILTERS[kind] && (
        <div className="field">
          <label>{kind === 'feed' ? 'Kind of feed' : 'Kind of diaper'}</label>
          <div className="segmented">
            {FILTERS[kind].map((f) => (
              <button key={f.value} type="button" className={filter === f.value ? 'active' : ''} onClick={() => setFilter(f.value)}>
                {f.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {kind === 'med' && (
        <div className="field">
          <label>Medication</label>
          <select className="select" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">Any medication</option>
            {medOptions.map((m) => (
              <option key={m.id} value={m.name}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="field">
        <label>{kind === 'sleep' ? 'Notify after awake for' : 'Notify after'}</label>
        <div className="row">
          <div className="suffix-input">
            <input
              type="number"
              min="0"
              max="168"
              step="1"
              inputMode="numeric"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              aria-label="Hours"
            />
            <span className="suffix">hours</span>
          </div>
          <div className="segmented">
            {MINUTE_STEPS.map((m) => (
              <button key={m} type="button" className={mins === m ? 'active' : ''} onClick={() => setMins(m)}>
                :{String(m).padStart(2, '0')}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="field">
        <div className="label-row">
          <label>Quiet hours</label>
          <button
            type="button"
            role="switch"
            aria-checked={quiet}
            aria-label="Quiet hours"
            className={`switch ${quiet ? 'on' : ''}`}
            onClick={() => setQuiet((q) => !q)}
          >
            <span />
          </button>
        </div>
        {quiet && (
          <div className="row">
            <div className="suffix-input">
              <input type="time" value={quietStart} onChange={(e) => e.target.value && setQuietStart(e.target.value)} aria-label="Quiet from" />
            </div>
            <div className="suffix-input">
              <input type="time" value={quietEnd} onChange={(e) => e.target.value && setQuietEnd(e.target.value)} aria-label="Quiet until" />
            </div>
          </div>
        )}
        <p className="selector-empty" style={{ marginTop: 6, marginBottom: 0, textAlign: 'left' }}>
          {quiet
            ? `No notifications ${quietText(quietStart, quietEnd)}. If it's still due when they end, it comes then.`
            : 'Notifies at any time of day or night.'}
        </p>
      </div>

      {subject && valid && <p className="reminder-preview">{preview({ kind, filter, minutes, name: subject.name })} Once per entry: logging a new one starts the clock again.</p>}
      {!valid && hoursValid && minutes < 15 && <p className="reminder-preview">Pick at least 15 minutes.</p>}

      <button className="btn btn-primary" disabled={saving || !valid} onClick={save}>
        {saving ? 'Saving…' : reminder ? 'Save changes' : 'Add reminder'}
      </button>
      {reminder && (
        <button className="btn btn-danger" onClick={remove}>
          <Trash3 size={16} /> Delete reminder
        </button>
      )}
      {confirmDialog}
    </div>
  );
}
