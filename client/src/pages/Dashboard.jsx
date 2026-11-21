import { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  ReferenceLine,
} from 'recharts';
import { api } from '../api.js';
import {
  formatMinutes,
  formatDate,
  formatWeight,
  formatHeight,
  weightValue,
  heightValue,
  weightUnitLabel,
  weightPctFromBirth,
  todayStr,
  yesterdayStr,
  convertVolume,
  formatVolume,
  dailyVolumes,
  rollingVolumeAvg,
  MEASUREMENT_SOURCE_LABELS,
} from '../utils.js';
import { useToast } from '../components/Toast.jsx';
import { useBaby } from '../context/BabyContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { Breast, CupStraw, Droplet, DropletHalf, Diaper, GraphUp, Rulers } from '../icons.jsx';
import CaregiverDashboard from './CaregiverDashboard.jsx';
import { FilterMenu, useToggleSet } from '../components/EntryFilter.jsx';

// CSS-var references (not hardcoded hex) so every chart color follows the
// light/dark theme automatically, same as the rest of the app.
const COLORS = {
  breast: 'var(--c-breast)',
  bottle: 'var(--c-bottle)',
  pump: 'var(--c-pump)',
  diaper: 'var(--c-diaper)',
  wet: 'var(--c-wet)',
  dirty: 'var(--c-dirty)',
  diaperBoth: 'var(--c-both)',
  left: 'var(--c-breast)',
  right: 'var(--c-pump)',
  weight: 'var(--c-measure)',
  length: 'var(--c-sleep)',
};

// Series on the volume chart that its filter can switch on and off. Hidden
// choices persist (localStorage) so a decluttered chart stays that way.
const VOLUME_SERIES = [
  { key: 'bottle', label: 'Bottle fed', color: COLORS.bottle, Icon: CupStraw },
  { key: 'pump', label: 'Pumped', color: COLORS.pump, Icon: DropletHalf },
  { key: 'bottleAvg', label: 'Bottle 7-day avg', color: COLORS.bottle, Icon: GraphUp },
  { key: 'pumpAvg', label: 'Pumped 7-day avg', color: COLORS.pump, Icon: GraphUp },
];
const VOLUME_SERIES_KEYS = VOLUME_SERIES.map((v) => v.key);

// "Jun 28" — short calendar label for growth-chart x-axis ticks and tooltips.
const shortDate = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

const DAY_MS = 86400000;

// Local midnight of an instant, as epoch ms. The growth axis is a real time
// scale, so points need a numeric x — and measurements are a per-day thing, so
// the time of day is dropped to keep every point on a clean day boundary.
const dayStamp = (iso) => {
  const d = new Date(iso);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

// Evenly spaced whole-day ticks across the growth span. The step is always a
// whole number of days, so gaps between ticks are uniform; it widens only as
// far as needed to keep labels from colliding, so short spans tick once a day.
function dayTicks(points, maxTicks = 6) {
  if (!points || points.length === 0) return [];
  const min = points[0].t;
  const max = points[points.length - 1].t;
  const span = Math.max(1, Math.round((max - min) / DAY_MS));
  const step = Math.max(1, Math.ceil(span / Math.max(1, maxTicks - 1)));
  const ticks = [];
  for (let t = min; t <= max; t += step * DAY_MS) ticks.push(t);
  return ticks;
}

// Custom tooltip for the growth chart: shows the formatted weight with its signed
// % change from birth weight, plus the length, in the baby's display units.
function GrowthTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="growth-tip">
      <div className="growth-tip-date">
        {row.label}
        {row.isBirth ? ' · birth' : ''}
        {row.source ? ` · ${MEASUREMENT_SOURCE_LABELS[row.source].toLowerCase()}` : ''}
      </div>
      {row.weightText && (
        <div style={{ color: COLORS.weight }}>
          {row.weightText}
          {row.pct != null && (
            <span className="growth-pct">
              {' '}
              ({row.pct >= 0 ? '+' : ''}
              {row.pct}% from birth)
            </span>
          )}
        </div>
      )}
      {row.lengthText && <div style={{ color: COLORS.length }}>{row.lengthText}</div>}
    </div>
  );
}

// Tooltip for the volume chart. Reads the row directly instead of the series
// payload, so splitting each line into solid + dashed halves doesn't surface as
// duplicate (or null) entries.
// Only series switched on in the chart's filter (`shown`) are listed.
function VolumeTooltip({ active, payload, volumeUnit, todayKey, shown }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  // One source's lines: its total, then its 7-day average — "7-day avg: 900 ml
  // (+100)" against the total when both show, or a standalone colored line
  // naming the source when the total itself is filtered out.
  const source = (key, label, color, value, avg) => {
    const showValue = shown.has(key);
    const showAvg = shown.has(`${key}Avg`) && avg != null;
    const delta = Math.round((value - avg) * 10) / 10;
    const sign = delta > 0 ? '+' : delta < 0 ? '−' : '±';
    return (
      <>
        {showValue && (
          <div style={{ color }}>
            {label}: {value} {volumeUnit}
          </div>
        )}
        {showAvg &&
          (showValue ? (
            <div className="growth-tip-sub">
              7-day avg: {avg} {volumeUnit} ({sign}
              {Math.abs(delta)})
            </div>
          ) : (
            <div style={{ color }}>
              {label} 7-day avg: {avg} {volumeUnit}
            </div>
          ))}
      </>
    );
  };
  return (
    <div className="growth-tip">
      <div className="growth-tip-date">
        {row.label}
        {row.date === todayKey ? ' · so far today' : ''}
      </div>
      {source('bottle', 'Bottle fed', COLORS.bottle, row.bottleMl, row.bottleAvg)}
      {source('pump', 'Pumped', COLORS.pump, row.pumpMl, row.pumpAvg)}
    </div>
  );
}

// Growth-chart point marker, shaped by where the measurement was taken: a
// triangle for home, a square for the doctor's office, and a plain circle for
// the birth baseline or entries logged before the source was tracked.
// Recharts clones this element with each point's cx/cy/payload/stroke.
function MeasurementDot({ cx, cy, payload, stroke, size = 4 }) {
  if (cx == null || cy == null) return null;
  const common = { fill: stroke, stroke: 'var(--c-card)', strokeWidth: 1.5 };
  if (payload?.source === 'home') {
    const s = size * 1.25;
    return <polygon points={`${cx},${cy - s} ${cx + s},${cy + s * 0.8} ${cx - s},${cy + s * 0.8}`} {...common} />;
  }
  if (payload?.source === 'doctor') {
    return <rect x={cx - size} y={cy - size} width={size * 2} height={size * 2} {...common} />;
  }
  return <circle cx={cx} cy={cy} r={size * 0.85} {...common} />;
}

// Turn the raw measurement list into chronological chart rows. Prepends a birth
// baseline (from the profile birthdate + weight/height) when available so the
// lines start at birth, and computes each weight's % change from birth weight.
// Returns null while measurements are still loading.
function buildGrowth(measurements, baby, wUnit) {
  if (!measurements) return null;
  const hUnit = baby?.height_unit ?? 'in';

  const raw = [];
  if (baby?.birthdate && (baby.weight_grams != null || baby.height_cm != null)) {
    raw.push({ time: `${baby.birthdate}T00:00:00`, weightG: baby.weight_grams ?? null, heightC: baby.height_cm ?? null, isBirth: true, source: null });
  }
  for (const m of measurements) {
    raw.push({ time: m.time, weightG: m.weight_grams ?? null, heightC: m.height_cm ?? null, isBirth: false, source: m.source ?? null });
  }
  if (raw.length === 0) return [];
  raw.sort((a, b) => (a.time < b.time ? -1 : 1));

  // Baseline for the percentage: the profile (birth) weight if set, else the
  // earliest recorded weight.
  const birthWeightG = baby?.weight_grams ?? raw.find((p) => p.weightG != null)?.weightG ?? null;

  return raw.map((p) => ({
    t: dayStamp(p.time),
    label: shortDate(p.time),
    isBirth: p.isBirth,
    source: p.source,
    weight: weightValue(p.weightG, wUnit),
    length: heightValue(p.heightC, hUnit),
    weightText: formatWeight(p.weightG, wUnit),
    lengthText: formatHeight(p.heightC, hUnit),
    pct: weightPctFromBirth(p.weightG, birthWeightG),
  }));
}

function StatCard({ Icon, color, value, label }) {
  return (
    <div className="stat-card">
      <div className="stat-icon" style={{ color }}>
        <Icon size={20} />
      </div>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

const tooltipStyle = {
  borderRadius: 12,
  border: 'none',
  boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
  fontWeight: 700,
  fontSize: 13,
  // Recharts' default tooltip box is hardcoded white — without these it
  // wouldn't follow dark mode and would show white-on-white.
  backgroundColor: 'var(--c-card)',
  color: 'var(--c-text)',
};

// Recharts renders axis ticks/grid lines with its own defaults (a mid-gray),
// which doesn't track the app theme — pass these explicitly everywhere so
// charts stay legible in dark mode.
const axisTick = { fontSize: 11, fill: 'var(--c-muted)' };
const axisTickBold = { fontSize: 11, fontWeight: 700, fill: 'var(--c-muted)' };
const gridStroke = 'var(--c-border)';

// Caregivers get a medication-only dashboard; babies get the full one. Branching
// at this level (rather than inside one component) keeps hook order stable.
export default function Dashboard() {
  const { subjectType, selectedCaregiver } = useBaby();
  if (subjectType === 'caregiver') {
    return <CaregiverDashboard caregiver={selectedCaregiver} />;
  }
  return <BabyDashboard />;
}

function BabyDashboard() {
  const [days, setDays] = useState(7); // 7 | 14 | 30 | 'all' (every logged day, no cutoff)
  const [date, setDate] = useState(''); // '' = rolling range; 'YYYY-MM-DD' = single day
  const [data, setData] = useState(null);
  const [measurements, setMeasurements] = useState(null);
  const [volumes, setVolumes] = useState(null); // per-day volumes over all time, for rolling averages
  const notify = useToast();
  const { selectedId, selectedBaby } = useBaby();
  const { weightUnit, volumeUnit } = useSettings();

  const isDay = date !== '';
  const today = todayStr();
  const yesterday = yesterdayStr();

  useEffect(() => {
    setData(null);
    api.stats(selectedId, days, date || null).then(setData).catch((e) => notify('Error: ' + e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, date, selectedId]);

  // Growth tracks the full history regardless of the range/day filter — weight and
  // length are charted over all time, not bucketed per day.
  useEffect(() => {
    setMeasurements(null);
    api.listMeasurements(selectedId).then(setMeasurements).catch(() => setMeasurements([]));
  }, [selectedId]);

  // The 7-day rolling average needs the days before the range's first day too,
  // so it's computed from the full timeline rather than the range's stats.
  useEffect(() => {
    setVolumes(null);
    api
      .timeline(selectedId)
      .then((items) => setVolumes(dailyVolumes(items)))
      .catch(() => setVolumes(null));
  }, [selectedId]);

  const volumeFilter = useToggleSet(VOLUME_SERIES_KEYS, 'babytrak.volumeSeries');
  const shownVolume = volumeFilter.shown;

  const growth = buildGrowth(measurements, selectedBaby, weightUnit);

  if (!data) return <p className="empty">Loading…</p>;

  const { daily, totals } = data;

  const hasSideData = totals.leftMinutes + totals.rightMinutes > 0;
  const hasBreastMinutes = totals.breastMinutes > 0;

  const hasData = totals.breastCount + totals.bottleCount + totals.diaperCount + totals.pumpCount > 0;

  const hUnit = selectedBaby?.height_unit ?? 'in';
  const latest = growth && growth.length ? growth[growth.length - 1] : null;
  const growthTicks = dayTicks(growth);
  // A single point has no span to scale; give it a day on either side so the
  // dot lands mid-chart instead of collapsing onto the axis edge.
  const growthDomain =
    growth && growth.length
      ? growth.length === 1
        ? [growth[0].t - DAY_MS, growth[0].t + DAY_MS]
        : [growth[0].t, growth[growth.length - 1].t]
      : ['dataMin', 'dataMax'];
  // Show the chart once at least one measurement is logged; the birth baseline
  // alone (a single point) isn't worth a chart.
  const hasGrowth = !!(measurements && measurements.some((m) => m.weight_grams != null || m.height_cm != null));
  const hasSourcedMeasurement = !!measurements?.some((m) => m.source);
  // Daily volume totals come from the server in ml; re-express in the display unit.
  //
  // Today's bucket is still filling up, so its segment is drawn dashed. Recharts
  // can't dash part of one line, so each series is split in two: the solid half
  // stops at the last complete day and the dashed half starts from that same
  // point, so they meet without a gap. -1 when the range has no today to mark
  // (Yesterday, a past date, or an all-time range whose last day isn't today).
  const todayIdx = daily.findIndex((d) => d.date === today);
  // Stacked bars get too thin to read over a month or more; switch the
  // per-day count charts to lines instead.
  const countsAsLines = daily.length >= 30;
  const dailyVolume = daily.map((d, i) => {
    const bottle = convertVolume(d.bottleMl, 'ml', volumeUnit);
    const pump = convertVolume(d.pumpMl, 'ml', volumeUnit);
    const complete = todayIdx === -1 || i <= todayIdx - 1;
    const partial = todayIdx !== -1 && i >= todayIdx - 1;
    const avg = volumes ? rollingVolumeAvg(volumes, d.date) : null;
    return {
      ...d,
      bottleMl: bottle,
      pumpMl: pump,
      bottleDone: complete ? bottle : null,
      pumpDone: complete ? pump : null,
      bottleToday: partial ? bottle : null,
      pumpToday: partial ? pump : null,
      bottleAvg: avg ? convertVolume(avg.bottleMl, 'ml', volumeUnit) : null,
      pumpAvg: avg ? convertVolume(avg.pumpMl, 'ml', volumeUnit) : null,
    };
  });

  return (
    <div>
      <p className="section-title">
        {isDay
          ? `${selectedBaby?.name ?? 'Baby'} on ${formatDate(`${date}T00:00:00`)}`
          : days === 'all'
            ? `${selectedBaby?.name ?? 'Baby'}'s full history`
            : `${selectedBaby?.name ?? 'Baby'}'s last ${days} days`}
      </p>
      <div className="range-tabs">
        <button
          className={isDay && date !== yesterday ? 'active' : ''}
          onClick={() => setDate(today)}
        >
          {isDay && date !== today && date !== yesterday ? 'Custom' : 'Today'}
        </button>
        <button className={date === yesterday ? 'active' : ''} onClick={() => setDate(yesterday)}>
          Yesterday
        </button>
        {[7, 14, 30].map((d) => (
          <button
            key={d}
            className={!isDay && days === d ? 'active' : ''}
            onClick={() => {
              setDate('');
              setDays(d);
            }}
          >
            {d}d
          </button>
        ))}
        <button
          className={!isDay && days === 'all' ? 'active' : ''}
          onClick={() => {
            setDate('');
            setDays('all');
          }}
        >
          All
        </button>
      </div>
      {isDay && (
        <div className="day-picker">
          <input type="date" value={date} max={todayStr()} onChange={(e) => setDate(e.target.value || todayStr())} />
        </div>
      )}

      <div className="stat-grid">
        <StatCard Icon={Breast} color={COLORS.breast} value={totals.breastCount} label="Breast feeds" />
        <StatCard Icon={CupStraw} color={COLORS.bottle} value={totals.bottleCount} label="Bottles" />
        <StatCard Icon={DropletHalf} color={COLORS.pump} value={totals.pumpCount} label="Pump sessions" />
        <StatCard Icon={Droplet} color={COLORS.pump} value={formatVolume(totals.pumpMl, 'ml', volumeUnit)} label="Pumped total" />
        <StatCard Icon={Droplet} color={COLORS.bottle} value={formatVolume(totals.bottleMl, 'ml', volumeUnit)} label="Bottle total" />
        <StatCard Icon={Diaper} color={COLORS.diaper} value={totals.diaperCount} label="Diapers" />
      </div>

      {hasGrowth && (
        <div className="chart-card">
          <p className="chart-title">
            <Rulers size={14} /> Weight &amp; length
            {latest && (
              <span className="chart-sub">
                {' — '}
                {latest.weightText}
                {latest.pct != null && ` (${latest.pct >= 0 ? '+' : ''}${latest.pct}% from birth)`}
                {latest.lengthText ? ` · ${latest.lengthText}` : ''}
              </span>
            )}
          </p>
          <ResponsiveContainer width="100%" height={230}>
            <LineChart data={growth} margin={{ top: 4, right: 8, bottom: 0, left: -12 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
              {/* Time scale, not category: spacing is proportional to the days
                  actually elapsed, so a month-long gap reads as a month-long gap. */}
              <XAxis
                dataKey="t"
                type="number"
                scale="time"
                domain={growthDomain}
                ticks={growthTicks}
                tickFormatter={shortDate}
                tick={axisTickBold}
              />
              <YAxis yAxisId="w" tick={axisTick} domain={['auto', 'auto']} />
              <YAxis yAxisId="l" orientation="right" tick={axisTick} domain={['auto', 'auto']} />
              <Tooltip content={<GrowthTooltip />} />
              <Legend wrapperStyle={{ fontSize: 12, fontWeight: 700 }} />
              <Line
                yAxisId="w"
                type="monotone"
                dataKey="weight"
                name={`Weight (${weightUnitLabel(weightUnit)})`}
                stroke={COLORS.weight}
                strokeWidth={3}
                dot={<MeasurementDot />}
                activeDot={<MeasurementDot size={6} />}
                connectNulls
              />
              <Line
                yAxisId="l"
                type="monotone"
                dataKey="length"
                name={`Length (${hUnit})`}
                stroke={COLORS.length}
                strokeWidth={3}
                dot={<MeasurementDot />}
                activeDot={<MeasurementDot size={6} />}
                connectNulls
              />
            </LineChart>
          </ResponsiveContainer>
          {hasSourcedMeasurement && (
            <p className="chart-key">
              <span>▲ Home</span>
              <span>■ Doctor</span>
            </p>
          )}
        </div>
      )}

      {!hasData ? (
        <div className="empty">
          <GraphUp className="empty-icon" size={44} />
          <p>
            {isDay
              ? 'Nothing logged on this day.'
              : days === 'all'
                ? 'Nothing logged yet. Add some entries.'
                : 'No data for this range yet. Add some entries.'}
          </p>
        </div>
      ) : (
        <>
          <div className="chart-card">
            <p className="chart-title">Feeds per day</p>
            <ResponsiveContainer width="100%" height={220}>
              {countsAsLines ? (
                <LineChart data={daily} margin={{ top: 4, right: 16, bottom: 0, left: -16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="label" tick={axisTickBold} interval="preserveStartEnd" />
                  <YAxis allowDecimals={false} tick={axisTick} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12, fontWeight: 700 }} />
                  <Line type="monotone" dataKey="breastCount" name="Breast" stroke={COLORS.breast} strokeWidth={3} dot={false} />
                  <Line type="monotone" dataKey="bottleCount" name="Bottle" stroke={COLORS.bottle} strokeWidth={3} dot={false} />
                </LineChart>
              ) : (
                <BarChart data={daily} margin={{ top: 4, right: 16, bottom: 0, left: -16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="label" tick={axisTickBold} interval="preserveStartEnd" />
                  <YAxis allowDecimals={false} tick={axisTick} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12, fontWeight: 700 }} />
                  <Bar dataKey="breastCount" name="Breast" stackId="f" fill={COLORS.breast} radius={[0, 0, 0, 0]} />
                  <Bar dataKey="bottleCount" name="Bottle" stackId="f" fill={COLORS.bottle} radius={[6, 6, 0, 0]} />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>

          <div className="chart-card">
            <div className="chart-head">
              <p className="chart-title">Volume per day ({volumeUnit})</p>
              <FilterMenu options={VOLUME_SERIES} compact label="Show series" {...volumeFilter} />
            </div>
            <ResponsiveContainer width="100%" height={210}>
              <LineChart data={dailyVolume} margin={{ top: 4, right: 16, bottom: 0, left: -16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="label" tick={axisTickBold} interval="preserveStartEnd" />
                <YAxis allowDecimals={false} tick={axisTick} />
                <Tooltip content={<VolumeTooltip volumeUnit={volumeUnit} todayKey={today} shown={shownVolume} />} />
                <Legend wrapperStyle={{ fontSize: 12, fontWeight: 700 }} />
                {/* 7-day rolling averages: thin and translucent, drawn first so
                    the daily lines sit on top of them. A single-day view has one
                    point and so no line to draw — show the averages as flat
                    reference lines instead (the Lines below stay for the legend). */}
                {dailyVolume.length === 1 &&
                  [
                    ['bottleAvg', COLORS.bottle],
                    ['pumpAvg', COLORS.pump],
                  ].map(
                    ([key, color]) =>
                      shownVolume.has(key) &&
                      dailyVolume[0][key] != null && (
                        <ReferenceLine
                          key={key}
                          y={dailyVolume[0][key]}
                          stroke={color}
                          strokeWidth={2}
                          strokeOpacity={0.45}
                          ifOverflow="extendDomain"
                        />
                      )
                  )}
                {shownVolume.has('bottleAvg') && (
                  <Line
                    type="monotone"
                    dataKey="bottleAvg"
                    name="Bottle 7-day avg"
                    stroke={COLORS.bottle}
                    strokeWidth={2}
                    strokeOpacity={0.45}
                    dot={false}
                    activeDot={false}
                  />
                )}
                {shownVolume.has('pumpAvg') && (
                  <Line
                    type="monotone"
                    dataKey="pumpAvg"
                    name="Pumped 7-day avg"
                    stroke={COLORS.pump}
                    strokeWidth={2}
                    strokeOpacity={0.45}
                    dot={false}
                    activeDot={false}
                  />
                )}
                {shownVolume.has('bottle') && (
                  <Line
                    type="monotone"
                    dataKey="bottleDone"
                    name="Bottle fed"
                    stroke={COLORS.bottle}
                    strokeWidth={3}
                    dot={{ r: 3 }}
                  />
                )}
                {shownVolume.has('pump') && (
                  <Line
                    type="monotone"
                    dataKey="pumpDone"
                    name="Pumped"
                    stroke={COLORS.pump}
                    strokeWidth={3}
                    dot={{ r: 3 }}
                  />
                )}
                {/* Trailing partial day — same colors, dashed, hidden from the
                    legend so it reads as one series per source. The dots opt out
                    of the dash pattern they'd otherwise inherit from the line,
                    which would break up the marker outlines. */}
                {shownVolume.has('bottle') && (
                  <Line
                    type="monotone"
                    dataKey="bottleToday"
                    legendType="none"
                    stroke={COLORS.bottle}
                    strokeWidth={3}
                    strokeDasharray="5 4"
                    dot={{ r: 3, strokeDasharray: 'none' }}
                    activeDot={{ strokeDasharray: 'none' }}
                  />
                )}
                {shownVolume.has('pump') && (
                  <Line
                    type="monotone"
                    dataKey="pumpToday"
                    legendType="none"
                    stroke={COLORS.pump}
                    strokeWidth={3}
                    strokeDasharray="5 4"
                    dot={{ r: 3, strokeDasharray: 'none' }}
                    activeDot={{ strokeDasharray: 'none' }}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="chart-card">
            <p className="chart-title">Diapers per day</p>
            <ResponsiveContainer width="100%" height={200}>
              {countsAsLines ? (
                <LineChart data={daily} margin={{ top: 4, right: 16, bottom: 0, left: -16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="label" tick={axisTickBold} interval="preserveStartEnd" />
                  <YAxis allowDecimals={false} tick={axisTick} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12, fontWeight: 700 }} />
                  {/* Same mutually exclusive buckets as the stacked bars, one line each. */}
                  <Line type="monotone" dataKey="diaperWetOnly" name="Wet" stroke={COLORS.wet} strokeWidth={3} dot={false} />
                  <Line type="monotone" dataKey="diaperDirtyOnly" name="Dirty" stroke={COLORS.dirty} strokeWidth={3} dot={false} />
                  <Line type="monotone" dataKey="diaperBoth" name="Wet & dirty" stroke={COLORS.diaperBoth} strokeWidth={3} dot={false} />
                </LineChart>
              ) : (
                <BarChart data={daily} margin={{ top: 4, right: 16, bottom: 0, left: -16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="label" tick={axisTickBold} interval="preserveStartEnd" />
                  <YAxis allowDecimals={false} tick={axisTick} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12, fontWeight: 700 }} />
                  {/* Stacked on mutually exclusive buckets: a wet-and-dirty diaper is
                      one diaper, so the stack height is the day's diaper count. */}
                  <Bar dataKey="diaperWetOnly" name="Wet" stackId="d" fill={COLORS.wet} radius={[0, 0, 0, 0]} />
                  <Bar dataKey="diaperDirtyOnly" name="Dirty" stackId="d" fill={COLORS.dirty} radius={[0, 0, 0, 0]} />
                  <Bar dataKey="diaperBoth" name="Wet & dirty" stackId="d" fill={COLORS.diaperBoth} radius={[6, 6, 0, 0]} />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>

          {hasBreastMinutes && (
            <div className="chart-card">
              <p className="chart-title">
                Breastfeeding per day ({formatMinutes(totals.breastMinutes * 60)} total
                {hasSideData
                  ? ` — L ${formatMinutes(totals.leftMinutes * 60)} / R ${formatMinutes(totals.rightMinutes * 60)}`
                  : ''}
                )
              </p>
              <ResponsiveContainer width="100%" height={210}>
                <BarChart data={daily} margin={{ top: 4, right: 16, bottom: 0, left: -16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="label" tick={axisTickBold} interval="preserveStartEnd" />
                  <YAxis allowDecimals={false} tick={axisTick} unit="m" />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12, fontWeight: 700 }} />
                  {hasSideData ? (
                    <>
                      <Bar dataKey="leftMinutes" name="Left" stackId="b" fill={COLORS.left} radius={[0, 0, 0, 0]} />
                      <Bar dataKey="rightMinutes" name="Right" stackId="b" fill={COLORS.right} radius={[6, 6, 0, 0]} />
                    </>
                  ) : (
                    <Bar dataKey="breastMinutes" name="Minutes" fill={COLORS.breast} radius={[6, 6, 0, 0]} />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </>
      )}
    </div>
  );
}
