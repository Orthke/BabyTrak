import { useState, useEffect } from 'react';
import { api } from '../api.js';
import { formatDate, tile, KIND_META } from '../utils.js';
import { UNITS } from '../forms/MedForm.jsx';
import { CapsulePill, Eye, EyeSlash } from '../icons.jsx';

const GROUPS = [
  { category: 'baby', label: 'Baby medications' },
  { category: 'caregiver', label: 'Caregiver medications' },
];

const doseText = (m) => (m.default_amount != null ? `${m.default_amount} ${m.default_unit} by default` : 'No default dose');

function medSub(m) {
  const bits = [doseText(m)];
  bits.push(m.dose_count === 1 ? '1 dose' : `${m.dose_count} doses`);
  if (m.last_dose_at) bits.push(`last ${formatDate(m.last_dose_at)}`);
  return bits.join(' · ');
}

// Settings → Manage medications: every medication ever entered, with the dose
// that fills in when it's picked, and hiding the ones no longer used from the
// dropdown (their logged doses stay in history).
export default function MedicationsPanel({ onBack, notify }) {
  const [meds, setMeds] = useState(null);
  const [editing, setEditing] = useState(null); // the med being edited
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .listMedications(undefined, { includeHidden: true })
      .then(setMeds)
      .catch((e) => notify?.('Error: ' + e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async (med, changes) => {
    setSaving(true);
    try {
      const updated = await api.updateMedication(med.id, {
        default_amount: med.default_amount,
        default_unit: med.default_unit,
        hidden: !!med.hidden,
        ...changes,
      });
      setMeds((list) => list.map((m) => (m.id === updated.id ? updated : m)));
      return updated;
    } catch (e) {
      notify?.('Error: ' + e.message);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const toggleHidden = async (med) => {
    const updated = await save(med, { hidden: !med.hidden });
    if (updated) notify?.(updated.hidden ? `${updated.name} hidden` : `${updated.name} shown`);
  };

  if (editing) {
    return (
      <MedicationEditor
        med={editing}
        saving={saving}
        onCancel={() => setEditing(null)}
        onSave={async (changes) => {
          const updated = await save(editing, changes);
          if (updated) {
            notify?.('Medication updated');
            setEditing(null);
          }
        }}
      />
    );
  }

  return (
    <div>
      <p className="selector-empty">
        Set the dose that fills in when you pick a medication, or hide ones you no longer use. Hidden medications keep
        their history.
      </p>

      {meds === null && <p className="selector-empty">Loading…</p>}
      {meds?.length === 0 && <p className="selector-empty">No medications yet. They appear here once you log one.</p>}

      {meds &&
        GROUPS.map(({ category, label }) => {
          const group = meds.filter((m) => m.category === category);
          if (group.length === 0) return null;
          // Shown first, hidden after; each alphabetical (the server's order).
          const ordered = [...group.filter((m) => !m.hidden), ...group.filter((m) => m.hidden)];
          return (
            <div key={category} style={{ marginBottom: 18 }}>
              <p className="selector-group-label">{label}</p>
              {ordered.map((m) => (
                <div key={m.id} className={`baby-row ${m.hidden ? 'med-hidden' : ''}`}>
                  <button className="baby-row-main" onClick={() => setEditing(m)}>
                    <span className="icon-tile" style={{ width: 42, height: 42, ...tile(KIND_META.med.color) }}>
                      <CapsulePill size={18} />
                    </span>
                    <span className="baby-row-text">
                      <span className="baby-row-name">
                        {m.name}
                        {!!m.hidden && <span className="mini-toggle med-hidden-tag">Hidden</span>}
                      </span>
                      <span className="baby-row-sub">{medSub(m)}</span>
                    </span>
                  </button>
                  <button
                    className="baby-row-edit"
                    disabled={saving}
                    onClick={() => toggleHidden(m)}
                    aria-label={m.hidden ? `Show ${m.name}` : `Hide ${m.name}`}
                    title={m.hidden ? 'Show in the medication list' : 'Hide from the medication list'}
                  >
                    {m.hidden ? <EyeSlash size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              ))}
            </div>
          );
        })}

      <button className="btn btn-ghost" onClick={onBack}>
        Back
      </button>
    </div>
  );
}

function MedicationEditor({ med, saving, onSave, onCancel }) {
  const [amount, setAmount] = useState(med.default_amount != null ? String(med.default_amount) : '');
  const [unit, setUnit] = useState(UNITS.includes(med.default_unit) ? med.default_unit : 'ml');
  const [hidden, setHidden] = useState(!!med.hidden);

  const amountValue = amount.trim() === '' ? null : Number(amount);
  const valid = amountValue === null || (Number.isFinite(amountValue) && amountValue > 0);

  return (
    <div>
      <p className="selector-group-label">{med.name}</p>

      <div className="field">
        <label>Default dose</label>
        <div className="row">
          <input
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={amount}
            placeholder="None"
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
        <p className="selector-empty" style={{ marginTop: 6, marginBottom: 0 }}>
          {valid
            ? 'Fills in when you pick this medication. You can still change it on any dose. Leave it empty for none.'
            : 'Enter a dose above zero, or leave it empty.'}
        </p>
      </div>

      <div className="field">
        <label>Medication list</label>
        <div className="segmented">
          <button type="button" className={!hidden ? 'active' : ''} onClick={() => setHidden(false)}>
            <Eye size={15} /> Shown
          </button>
          <button type="button" className={hidden ? 'active' : ''} onClick={() => setHidden(true)}>
            <EyeSlash size={15} /> Hidden
          </button>
        </div>
        <p className="selector-empty" style={{ marginTop: 6, marginBottom: 0 }}>
          {hidden
            ? 'Left out of the list when logging a dose. Its past doses stay in history.'
            : 'Offered in the list when logging a dose.'}
        </p>
      </div>

      <button
        className="btn btn-primary"
        disabled={saving || !valid}
        onClick={() => onSave({ default_amount: amountValue, default_unit: unit, hidden })}
      >
        {saving ? 'Saving…' : 'Save'}
      </button>
      <button className="btn btn-ghost" onClick={onCancel}>
        Back
      </button>
    </div>
  );
}
