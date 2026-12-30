import { InjectionToken } from '@angular/core';

import type { Measurement, MeasurementQuery } from '../../models/measurement';
import type { ResourceId } from '../../models/resource-id';

export const CLOCK = new InjectionToken<() => number>('CLOCK', {
  factory: () => () => Date.now(),
});

export type RangePreset = '30m' | '1h' | '24h' | 'all' | 'custom';

export const RANGE_PRESETS: readonly { id: RangePreset; label: string }[] = [
  { id: '30m', label: 'Ostatnie 30 minut' },
  { id: '1h', label: 'Ostatnia godzina' },
  { id: '24h', label: 'Ostatnie 24 godziny' },
  { id: 'all', label: 'Cały zakres' },
  { id: 'custom', label: 'Własny zakres' },
];

const PRESET_MS: Record<Exclude<RangePreset, 'all' | 'custom'>, number> = {
  '30m': 30 * 60 * 1000,
  '1h': 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
};

export interface RangeChoice {
  preset: RangePreset;
  fromLocal: string;
  toLocal: string;
}

export function slideMs(preset: RangePreset): number | null {
  if (preset === 'all' || preset === 'custom') {
    return null;
  }
  return PRESET_MS[preset];
}

export function seriesQuery(
  selected: readonly string[],
  available: readonly ResourceId[],
): string | undefined {
  if (selected.length === 0 || selected.length === available.length) {
    return undefined;
  }
  return selected.join(',');
}

export function queryForRange(
  choice: RangeChoice,
  selected: readonly string[],
  available: readonly ResourceId[],
  now: number,
): { query: MeasurementQuery; error: string | null } {
  const series = seriesQuery(selected, available);
  if (choice.preset !== 'custom') {
    const window = slideMs(choice.preset);
    return {
      query: {
        ...(series === undefined ? {} : { series }),
        ...(window === null ? {} : { from: new Date(now - window).toISOString() }),
      },
      error: null,
    };
  }

  const from = parseLocalInput(choice.fromLocal);
  const to = parseLocalInput(choice.toLocal);
  if (from === null || to === null) {
    return { query: {}, error: 'Podaj początek i koniec zakresu.' };
  }
  if (from > to) {
    return { query: {}, error: 'Początek zakresu nie może być późniejszy niż koniec.' };
  }
  return {
    query: {
      ...(series === undefined ? {} : { series }),
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
    },
    error: null,
  };
}

export function measurementVisible(
  measurement: Measurement,
  query: MeasurementQuery,
  windowMs: number | null,
  now: number,
): boolean {
  if (query.series !== undefined) {
    const allowed = new Set(query.series.split(',').filter((item) => item.length > 0));
    if (!allowed.has(String(measurement.seriesId))) {
      return false;
    }
  }
  const time = Date.parse(measurement.timestamp);
  if (!Number.isFinite(time)) {
    return false;
  }
  const from =
    windowMs !== null ? now - windowMs : query.from === undefined ? null : Date.parse(query.from);
  const to = query.to === undefined ? null : Date.parse(query.to);
  if (from !== null && Number.isFinite(from) && time < from) {
    return false;
  }
  if (to !== null && Number.isFinite(to) && time > to) {
    return false;
  }
  return true;
}

export function parseLocalInput(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const time = Date.parse(trimmed);
  return Number.isFinite(time) ? time : null;
}

export function localInputValue(time: number): string {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
