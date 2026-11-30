// Shared rendering helpers for a single timeline entry: the one-line
// description shown in a row, the edit-modal header, and the map from kind to
// its edit form. Used by both the History and Timeline pages so an entry reads
// and edits identically wherever it appears.
import {
  formatTime,
  formatDuration,
  formatMinutes,
  sleepSeconds,
  KIND_META,
  FEED_TYPE_META,
  stoolAmountLabel,
  stoolTextureLabel,
  stoolColor,
  measurementSummary,
  MEASUREMENT_SOURCE_LABELS,
  formatVolume,
  formatTemp,
  tempMethodLabel,
  formatBP,
  formatBloodSugar,
  glucoseContextLabel,
  formatDayHalf,
  formatDays,
  halfLabel,
  periodLengthDays,
  severityLabel,
} from './utils.js';
import { KIND_ICONS, FEED_TYPE_ICONS, CONTENT_ICONS } from './icons.jsx';
import FeedForm from './forms/FeedForm.jsx';
import PumpForm from './forms/PumpForm.jsx';
import DiaperForm from './forms/DiaperForm.jsx';
import MedForm from './forms/MedForm.jsx';
import MilestoneForm from './forms/MilestoneForm.jsx';
import MeasurementForm from './forms/MeasurementForm.jsx';
import TemperatureForm from './forms/TemperatureForm.jsx';
import BloodPressureForm from './forms/BloodPressureForm.jsx';
import BloodSugarForm from './forms/BloodSugarForm.jsx';
import PeriodForm from './forms/PeriodForm.jsx';
import SymptomForm from './forms/SymptomForm.jsx';
import SleepForm from './forms/SleepForm.jsx';

const WetIcon = CONTENT_ICONS.wet;
const DirtyIcon = CONTENT_ICONS.dirty;

export const FORM_BY_KIND = {
  feed: FeedForm,
  pump: PumpForm,
  diaper: DiaperForm,
  med: MedForm,
  milestone: MilestoneForm,
  measurement: MeasurementForm,
  temperature: TemperatureForm,
  bp: BloodPressureForm,
  sugar: BloodSugarForm,
  sleep: SleepForm,
  // Both period events edit the same row from opposite ends; PeriodForm picks
  // which one off the entry's kind.
  period: PeriodForm,
  period_end: PeriodForm,
  symptom: SymptomForm,
};

// What goes in a row's time column. Everything is logged to the minute except a
// period's start and end, which are only ever recorded as a day and which half
// of it — showing "9:00 PM" there would claim a precision that was never
// collected.
export function whenLabel(item) {
  if (item.kind === 'period') return halfLabel(item.start_half);
  if (item.kind === 'period_end') return halfLabel(item.end_half);
  return formatTime(item.when);
}

// Title + icon for the edit modal header, per timeline item.
export function editHeader(item) {
  if (item.kind === 'feed') {
    return { label: FEED_TYPE_META[item.type].label, color: FEED_TYPE_META[item.type].color, Icon: FEED_TYPE_ICONS[item.type] };
  }
  const meta = KIND_META[item.kind];
  return { label: meta.label, color: meta.color, Icon: KIND_ICONS[item.kind] };
}

// `unitPrefs` is the app-wide display-unit preference ({ weightUnit, volumeUnit }
// from SettingsContext). Falls back to the entry's own stored unit when omitted.
export function describe(item, unitPrefs = {}) {
  const volumeUnit = unitPrefs.volumeUnit ?? item.unit;
  if (item.kind === 'feed') {
    const total = item.left_seconds + item.right_seconds;
    const milk = item.milk_type === 'formula' ? 'Formula' : 'Breast milk';
    const nursing = `L ${formatDuration(item.left_seconds)} · R ${formatDuration(item.right_seconds)}`;
    const bottle = formatVolume(item.amount, item.unit, volumeUnit) ?? '';
    const bottleDur = item.bottle_seconds ? `${formatDuration(item.bottle_seconds)} · ` : '';
    if (item.type === 'solid') {
      return { title: `Solids · ${item.food || 'food n/a'}`, sub: 'Solid food' };
    }
    if (item.type === 'bottle') {
      return { title: `Bottle · ${bottle}`, sub: `${bottleDur}${milk}` };
    }
    if (item.type === 'both') {
      return {
        title: `Combo · ${formatDuration(total)} + ${bottle}`,
        sub: `${nursing} · ${bottleDur}${bottle} ${milk}`,
      };
    }
    // breast
    if (total === 0) return { title: 'Attempted to feed', sub: milk };
    return { title: `Breast feed · ${formatDuration(total)}`, sub: `${nursing} · ${milk}` };
  }
  if (item.kind === 'pump') {
    const vol = formatVolume(item.amount, item.unit, volumeUnit) ?? 'volume n/a';
    return {
      title: `Pump · ${vol}`,
      sub: item.duration_seconds ? `${formatDuration(item.duration_seconds)} session` : 'Pumping',
    };
  }
  if (item.kind === 'med') {
    const dose = item.amount != null ? `${item.amount} ${item.unit}` : 'dose n/a';
    return { title: item.name, sub: `Medication · ${dose}` };
  }
  if (item.kind === 'milestone') {
    return { title: item.name, sub: 'Milestone' };
  }
  if (item.kind === 'measurement') {
    const summary = measurementSummary(item, unitPrefs.weightUnit ?? item.weight_unit, item.height_unit);
    const source = MEASUREMENT_SOURCE_LABELS[item.source];
    return { title: summary ?? 'Measurement', sub: source ? `Measurement · ${source}` : 'Measurement' };
  }
  if (item.kind === 'temperature') {
    const method = tempMethodLabel(item.method);
    return {
      title: formatTemp(item.temp, item.unit) ?? 'Temperature',
      sub: method ? `Temperature · ${method}` : 'Temperature',
    };
  }
  if (item.kind === 'bp') {
    return {
      title: `${formatBP(item.systolic, item.diastolic) ?? 'Blood pressure'} mmHg`,
      sub: item.pulse != null ? `Blood pressure · ${item.pulse} bpm` : 'Blood pressure',
    };
  }
  if (item.kind === 'sugar') {
    const ctx = glucoseContextLabel(item.context);
    return {
      title: formatBloodSugar(item.value, item.unit) ?? 'Blood sugar',
      sub: ctx ? `Blood sugar · ${ctx}` : 'Blood sugar',
    };
  }
  if (item.kind === 'period') {
    // The start row carries the whole period's shape once it has an end, so the
    // history reads as a period rather than as an isolated "it began" note.
    const length = formatDays(periodLengthDays(item));
    return {
      title: item.end_time ? `Period · ${length}` : 'Period started',
      sub: item.end_time
        ? `${formatDayHalf(item.start_time, item.start_half)} – ${formatDayHalf(item.end_time, item.end_half)}`
        : `Started ${formatDayHalf(item.start_time, item.start_half)} · still going`,
    };
  }
  if (item.kind === 'period_end') {
    const length = formatDays(periodLengthDays(item));
    return {
      title: 'Period ended',
      sub: `${formatDayHalf(item.end_time, item.end_half)}${length ? ` · ${length} in all` : ''}`,
    };
  }
  if (item.kind === 'symptom') {
    const sev = severityLabel(item.severity);
    return { title: item.name, sub: sev ? `Symptom · ${sev}` : 'Symptom' };
  }
  if (item.kind === 'sleep') {
    if (!item.end_time) return { title: 'Sleep · in progress', sub: `Since ${formatTime(item.start_time)}` };
    return {
      title: `Sleep · ${formatMinutes(sleepSeconds(item))}`,
      sub: `${formatTime(item.start_time)} – ${formatTime(item.end_time)}`,
    };
  }
  // diaper
  const swatch = stoolColor(item.stool_color);
  const stoolBits = [stoolAmountLabel(item.stool_amount), stoolTextureLabel(item.stool_texture)].filter(Boolean);
  return {
    title: 'Diaper',
    sub: (
      <>
        {!!item.wet && (
          <span className="inline-ico">
            <WetIcon size={13} color="var(--c-wet)" /> Wet
          </span>
        )}
        {!!item.dirty && (
          <span className="inline-ico">
            <DirtyIcon size={12} color="var(--c-dirty)" /> Dirty
          </span>
        )}
        {!!item.dirty && swatch && (
          <span className="inline-ico">
            <span className="stool-dot" style={{ background: swatch.hex }} /> {swatch.label}
          </span>
        )}
        {!!item.dirty && stoolBits.length > 0 && <span className="inline-ico">{stoolBits.join(' · ')}</span>}
        {!item.wet && !item.dirty && '—'}
      </>
    ),
  };
}
