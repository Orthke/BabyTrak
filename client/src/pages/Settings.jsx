import { useState, useEffect, useCallback } from 'react';
import { Link, useParams, Navigate } from 'react-router-dom';
import { useSettings, COLOR_THEMES } from '../context/SettingsContext.jsx';
import { useToast } from '../components/Toast.jsx';
import Modal from '../components/Modal.jsx';
import MedicationsPanel from '../components/MedicationsPanel.jsx';
import ReminderForm, { reminderTitle, reminderAfter, quietText } from '../forms/ReminderForm.jsx';
import { pushStatus, turnOnPush, turnOffPush, sendTestPush } from '../push.js';
import { api } from '../api.js';
import { tile, KIND_META, timeAgo } from '../utils.js';
import { FEED_TYPES } from '../forms/FeedForm.jsx';
import {
  KIND_ICONS,
  FEED_TYPE_ICONS,
  MoonStars,
  Sun,
  ClockHistory,
  Stopwatch,
  Pencil,
  CapsulePill,
  BellFill,
  BellSlash,
  Palette,
  Rulers,
  PlusCircleFill,
  ChevronLeft,
  ChevronRight,
  Plus,
} from '../icons.jsx';

// Settings: a menu of sections, each its own page (/settings/<section>).
const SECTIONS = [
  { key: 'look', label: 'Look & feel', sub: 'Color theme, light and dark', Icon: Palette, color: 'var(--c-primary)' },
  { key: 'units', label: 'Units', sub: 'Volume and weight', Icon: Rulers, color: 'var(--c-measure)' },
  { key: 'logging', label: 'Logging', sub: 'Defaults for new feeds and pumps', Icon: PlusCircleFill, color: 'var(--c-breast)' },
  { key: 'medications', label: 'Medications', sub: 'Default doses, hide old ones', Icon: CapsulePill, color: 'var(--c-med)' },
  { key: 'notifications', label: 'Notifications', sub: 'Reminders sent to this phone', Icon: BellFill, color: 'var(--c-sleep)' },
];

export default function Settings() {
  const { section } = useParams();
  if (!section) return <SettingsMenu />;
  const meta = SECTIONS.find((s) => s.key === section);
  if (!meta) return <Navigate to="/settings" replace />;
  const Body = { look: LookSection, units: UnitsSection, logging: LoggingSection, medications: MedicationsSection, notifications: NotificationsSection }[section];
  return (
    <div>
      <div className="settings-head">
        <Link to="/settings" className="settings-back" aria-label="Back to settings">
          <ChevronLeft size={20} />
        </Link>
        <h2>{meta.label}</h2>
      </div>
      <Body />
    </div>
  );
}

function SettingsMenu() {
  return (
    <div>
      <div className="settings-head">
        <h2>Settings</h2>
      </div>
      <div className="settings-menu">
        {SECTIONS.map(({ key, label, sub, Icon, color }) => (
          <Link key={key} to={`/settings/${key}`} className="settings-row">
            <span className="icon-tile" style={{ width: 40, height: 40, ...tile(color) }}>
              <Icon size={19} />
            </span>
            <span className="settings-row-text">
              <span className="settings-row-label">{label}</span>
              <span className="settings-row-sub">{sub}</span>
            </span>
            <ChevronRight size={16} className="settings-row-chevron" />
          </Link>
        ))}
      </div>
    </div>
  );
}

const Hint = ({ children }) => (
  <p className="selector-empty" style={{ marginTop: 6, marginBottom: 0, textAlign: 'left' }}>
    {children}
  </p>
);

function LookSection() {
  const { theme, autoDarkStart, autoDarkEnd, isDark, colorTheme, setTheme, setAutoDarkStart, setAutoDarkEnd, setColorTheme } =
    useSettings();
  return (
    <div className="card">
      <div className="field">
        <label>Color theme</label>
        <div className="segmented segmented-wrap">
          {COLOR_THEMES.map((t) => (
            <button key={t.id} type="button" className={colorTheme === t.id ? 'active' : ''} onClick={() => setColorTheme(t.id)}>
              <span className="theme-swatch" style={{ background: t.swatch }} aria-hidden="true" /> {t.label}
            </button>
          ))}
        </div>
        <Hint>
          {colorTheme === 'default'
            ? "Default follows the baby's profile: pink for girls, blue for boys."
            : 'Applies to every baby, in both light and dark mode.'}
        </Hint>
      </div>

      <div className="field">
        <label>Light / dark</label>
        <div className="segmented">
          <button type="button" className={theme === 'light' ? 'active' : ''} onClick={() => setTheme('light')}>
            <Sun size={15} /> Light
          </button>
          <button type="button" className={theme === 'dark' ? 'active' : ''} onClick={() => setTheme('dark')}>
            <MoonStars size={15} /> Dark
          </button>
          <button type="button" className={theme === 'auto' ? 'active' : ''} onClick={() => setTheme('auto')}>
            <ClockHistory size={15} /> Auto
          </button>
        </div>
      </div>

      {theme === 'auto' && (
        <div className="field" style={{ marginBottom: 0 }}>
          <div className="label-row">
            <label>Dark hours</label>
            <span className="mini-toggle" style={{ cursor: 'default' }}>
              {isDark ? 'Dark now' : 'Light now'}
            </span>
          </div>
          <div className="row">
            <div className="suffix-input">
              <input type="time" value={autoDarkStart} onChange={(e) => e.target.value && setAutoDarkStart(e.target.value)} />
            </div>
            <div className="suffix-input">
              <input type="time" value={autoDarkEnd} onChange={(e) => e.target.value && setAutoDarkEnd(e.target.value)} />
            </div>
          </div>
          <Hint>
            Dark from {autoDarkStart} to {autoDarkEnd}
            {autoDarkStart > autoDarkEnd ? ', overnight' : ''}. Light the rest of the day.
          </Hint>
        </div>
      )}
    </div>
  );
}

function UnitsSection() {
  const { weightUnit, volumeUnit, setWeightUnit, setVolumeUnit } = useSettings();
  return (
    <div className="card">
      <div className="field">
        <label>Volume (bottles, pumping)</label>
        <div className="segmented">
          <button type="button" className={volumeUnit === 'ml' ? 'active' : ''} onClick={() => setVolumeUnit('ml')}>
            ml
          </button>
          <button type="button" className={volumeUnit === 'oz' ? 'active' : ''} onClick={() => setVolumeUnit('oz')}>
            oz
          </button>
        </div>
      </div>

      <div className="field" style={{ marginBottom: 0 }}>
        <label>Weight</label>
        <div className="segmented">
          <button type="button" className={weightUnit === 'lb_oz' ? 'active' : ''} onClick={() => setWeightUnit('lb_oz')}>
            lb / oz
          </button>
          <button type="button" className={weightUnit === 'kg' ? 'active' : ''} onClick={() => setWeightUnit('kg')}>
            kg
          </button>
          <button type="button" className={weightUnit === 'g' ? 'active' : ''} onClick={() => setWeightUnit('g')}>
            grams
          </button>
        </div>
        <Hint>Units apply to charts, history, and dashboards, and are preselected whenever you log a new entry.</Hint>
      </div>
    </div>
  );
}

function LoggingSection() {
  const { timingMode, defaultFeedType, setTimingMode, setDefaultFeedType } = useSettings();
  return (
    <div className="card">
      <div className="field">
        <label>Default feed type</label>
        <div className="segmented">
          {FEED_TYPES.map((t) => {
            const Icon = FEED_TYPE_ICONS[t.key];
            return (
              <button
                key={t.key}
                type="button"
                className={defaultFeedType === t.key ? 'active' : ''}
                onClick={() => setDefaultFeedType(t.key)}
              >
                <Icon size={15} /> {t.label}
              </button>
            );
          })}
        </div>
        <Hint>New feeds open with this type selected. You can switch on any entry.</Hint>
      </div>

      <div className="field" style={{ marginBottom: 0 }}>
        <label>Timing for feeds &amp; pumps</label>
        <div className="segmented">
          <button type="button" className={timingMode === 'timer' ? 'active' : ''} onClick={() => setTimingMode('timer')}>
            <Stopwatch size={15} /> Timer
          </button>
          <button type="button" className={timingMode === 'manual' ? 'active' : ''} onClick={() => setTimingMode('manual')}>
            <Pencil size={15} /> Manual
          </button>
        </div>
        <Hint>
          {timingMode === 'timer'
            ? 'New feeds and pumps open with a running-timer control.'
            : 'New feeds and pumps open with minutes typed in by hand.'}{' '}
          You can switch on any entry.
        </Hint>
      </div>
    </div>
  );
}

function MedicationsSection() {
  const notify = useToast();
  return <MedicationsPanel notify={notify} />;
}

/* ---------------------------- notifications ---------------------------- */

const PUSH_HELP = {
  insecure: 'Notifications need the https address of BabyTrak. Open it from there to turn them on.',
  'ios-browser': 'On iPhone, add BabyTrak to the Home Screen (Share → Add to Home Screen) and open it from there.',
  unsupported: "This browser can't receive notifications.",
  blocked: 'Notifications are blocked for BabyTrak. Allow them in the phone settings, then come back here.',
  off: 'Turn on to get reminders on this phone. Each phone turns them on separately.',
  on: 'This phone gets every reminder below.',
};

function NotificationsSection() {
  return (
    <>
      <p className="section-title">This phone</p>
      <div className="card">
        <DeviceNotifications />
      </div>
      <Reminders />
    </>
  );
}

// Turning push notifications on or off for this device, and a test send.
function DeviceNotifications() {
  const notify = useToast();
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    pushStatus().then(setStatus, () => setStatus('unsupported'));
  }, []);

  const run = async (fn, done) => {
    setBusy(true);
    try {
      const next = await fn();
      if (typeof next === 'string') setStatus(next);
      if (done) notify(done);
    } catch (e) {
      notify('Error: ' + e.message);
    } finally {
      setBusy(false);
    }
  };

  if (status === null) return <p className="selector-empty">Checking…</p>;
  return (
    <div>
      {status === 'off' && (
        <button className="btn btn-primary" disabled={busy} onClick={() => run(turnOnPush)}>
          <BellFill size={15} /> Turn on notifications
        </button>
      )}
      {status === 'on' && (
        <div className="row">
          <button className="btn btn-primary" disabled={busy} onClick={() => run(sendTestPush, 'Test notification sent')}>
            <BellFill size={15} /> Send a test
          </button>
          <button className="btn btn-ghost" disabled={busy} onClick={() => run(turnOffPush)}>
            <BellSlash size={15} /> Turn off
          </button>
        </div>
      )}
      <Hint>{PUSH_HELP[status]}</Hint>
    </div>
  );
}

function reminderStatus(r) {
  if (r.kind === 'sleep' && r.asleep) return 'Asleep now';
  if (!r.last_at) return 'Nothing logged yet';
  return r.kind === 'sleep' ? `Woke up ${timeAgo(r.last_at)}` : `Last ${timeAgo(r.last_at)}`;
}

function Reminders() {
  const notify = useToast();
  const [reminders, setReminders] = useState(null);
  const [editing, setEditing] = useState(null); // null | 'new' | reminder

  const load = useCallback(() => {
    api
      .listReminders()
      .then(setReminders)
      .catch((e) => notify('Error: ' + e.message));
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (r) => {
    try {
      const updated = await api.updateReminder(r.id, { ...r, enabled: !r.enabled });
      setReminders((list) => list.map((x) => (x.id === updated.id ? updated : x)));
    } catch (e) {
      notify('Error: ' + e.message);
    }
  };

  return (
    <>
      <p className="section-title">Reminders</p>
      {reminders?.length === 0 && (
        <p className="selector-empty" style={{ textAlign: 'left' }}>
          No reminders yet. Add one to get a notification when it has been a while since a nap, a feed, a dose of a
          medication, and so on.
        </p>
      )}
      {reminders?.map((r) => {
        const Icon = KIND_ICONS[r.kind];
        return (
          <div key={r.id} className={`baby-row ${r.enabled ? '' : 'med-hidden'}`}>
            <button className="baby-row-main" onClick={() => setEditing(r)}>
              <span className="icon-tile" style={{ width: 42, height: 42, ...tile(KIND_META[r.kind].color) }}>
                <Icon size={19} />
              </span>
              <span className="baby-row-text">
                <span className="baby-row-name">{reminderTitle(r)}</span>
                <span className="baby-row-sub">
                  {r.subject_name} · {reminderAfter(r)}
                  {r.quiet_start ? ` · quiet ${quietText(r.quiet_start, r.quiet_end)}` : ''}
                </span>
                <span className="baby-row-sub">{reminderStatus(r)}</span>
              </span>
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={r.enabled}
              aria-label={r.enabled ? 'Turn this reminder off' : 'Turn this reminder on'}
              className={`switch ${r.enabled ? 'on' : ''}`}
              onClick={() => toggle(r)}
            >
              <span />
            </button>
          </div>
        );
      })}
      <button className="btn btn-ghost btn-add-row" onClick={() => setEditing('new')}>
        <Plus size={18} /> Add reminder
      </button>

      {editing && (
        <Modal
          title={editing === 'new' ? 'New reminder' : 'Edit reminder'}
          icon={<BellFill size={17} />}
          onClose={() => setEditing(null)}
        >
          <ReminderForm
            reminder={editing === 'new' ? null : editing}
            notify={notify}
            onDone={() => {
              setEditing(null);
              load();
            }}
          />
        </Modal>
      )}
    </>
  );
}
