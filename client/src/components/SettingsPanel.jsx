import { useSettings, COLOR_THEMES } from '../context/SettingsContext.jsx';
import { MoonStars, Sun, ClockHistory, Stopwatch, Pencil, CapsulePill, FEED_TYPE_ICONS } from '../icons.jsx';
import { FEED_TYPES } from '../forms/FeedForm.jsx';

// Global display-unit preferences: what charts, history, and new-entry forms
// default to. Distinct from a baby's own weight_unit/height_unit (which just
// remembers what that baby's profile was last entered in).
export default function SettingsPanel({ onBack, onManageMedications }) {
  const {
    weightUnit,
    volumeUnit,
    theme,
    autoDarkStart,
    autoDarkEnd,
    isDark,
    timingMode,
    defaultFeedType,
    colorTheme,
    setWeightUnit,
    setVolumeUnit,
    setTheme,
    setAutoDarkStart,
    setAutoDarkEnd,
    setTimingMode,
    setDefaultFeedType,
    setColorTheme,
  } = useSettings();

  return (
    <div>
      <div className="field">
        <label>Color theme</label>
        <div className="segmented segmented-wrap">
          {COLOR_THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={colorTheme === t.id ? 'active' : ''}
              onClick={() => setColorTheme(t.id)}
            >
              <span className="theme-swatch" style={{ background: t.swatch }} aria-hidden="true" /> {t.label}
            </button>
          ))}
        </div>
        <p className="selector-empty" style={{ marginTop: 6, marginBottom: 0 }}>
          {colorTheme === 'default'
            ? "Default follows the baby's profile: pink for girls, blue for boys."
            : 'Applies to every baby, in both light and dark mode.'}
        </p>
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
        <div className="field">
          <div className="label-row">
            <label>Dark hours</label>
            <span className="mini-toggle" style={{ cursor: 'default' }}>
              {isDark ? 'Dark now' : 'Light now'}
            </span>
          </div>
          <div className="row">
            <div className="suffix-input" style={{ flex: 1 }}>
              <input
                type="time"
                value={autoDarkStart}
                onChange={(e) => e.target.value && setAutoDarkStart(e.target.value)}
              />
            </div>
            <div className="suffix-input" style={{ flex: 1 }}>
              <input type="time" value={autoDarkEnd} onChange={(e) => e.target.value && setAutoDarkEnd(e.target.value)} />
            </div>
          </div>
          <p className="selector-empty" style={{ marginTop: 6, marginBottom: 0 }}>
            Dark from {autoDarkStart} to {autoDarkEnd}
            {autoDarkStart > autoDarkEnd ? ', overnight' : ''}. Light the rest of the day.
          </p>
        </div>
      )}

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

      <div className="field">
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
      </div>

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
        <p className="selector-empty" style={{ marginTop: 6, marginBottom: 0 }}>
          New feeds open with this type selected. You can switch on any entry.
        </p>
      </div>

      <div className="field">
        <label>Timing for feeds &amp; pumps</label>
        <div className="segmented">
          <button type="button" className={timingMode === 'timer' ? 'active' : ''} onClick={() => setTimingMode('timer')}>
            <Stopwatch size={15} /> Timer
          </button>
          <button
            type="button"
            className={timingMode === 'manual' ? 'active' : ''}
            onClick={() => setTimingMode('manual')}
          >
            <Pencil size={15} /> Manual
          </button>
        </div>
        <p className="selector-empty" style={{ marginTop: 6, marginBottom: 0 }}>
          {timingMode === 'timer'
            ? 'New feeds and pumps open with a running-timer control.'
            : 'New feeds and pumps open with minutes typed in by hand.'}{' '}
          You can switch on any entry.
        </p>
      </div>

      <p className="selector-empty" style={{ marginTop: 4 }}>
        Units apply to charts, history, and dashboards, and are preselected whenever you log a new entry.
      </p>

      <button className="btn btn-ghost btn-add-row" onClick={onManageMedications}>
        <CapsulePill size={16} /> Manage medications
      </button>

      <button className="btn btn-ghost" onClick={onBack}>
        Back
      </button>
    </div>
  );
}
