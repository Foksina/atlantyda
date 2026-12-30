import type { Measurement } from '../../../models/measurement';
import type { Series } from '../../../models/series';
import type { ResourceId } from '../../../models/resource-id';

const POINT_STYLES = ['circle', 'rect', 'triangle', 'rectRot', 'crossRot', 'star'] as const;
const DASHES: readonly (readonly number[])[] = [[], [8, 5], [4, 4], [10, 4, 2, 4]];
const FALLBACK_COLORS = ['#1f77b4', '#2ca02c', '#ff7f0e', '#9467bd', '#17becf', '#d62728'];
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Najdłuższy zakres osi czasu. Dłuższa historia ściska bieżące punkty w jedną kreskę. */
export const CHART_WINDOW_MS = 30 * 60 * 1000;
/** Przerwa dłuższa od tego progu zaczyna nowy ciąg i nie jest łączona linią. */
export const CHART_GAP_MS = 10 * 60 * 1000;

export type ChartPointStyle = (typeof POINT_STYLES)[number];

export interface ChartReading {
  id: string;
  time: number;
  value: number;
}

export interface ChartLine {
  seriesId: string;
  name: string;
  unit: string | null;
  color: string;
  pointStyle: ChartPointStyle;
  dash: number[];
  axisId: string;
  points: ChartReading[];
}

export interface ChartAxis {
  id: string;
  unit: string | null;
  position: 'left' | 'right';
  /** Kolor jedynej serii na tej osi. Puste, gdy oś jest wspólna dla kilku serii. */
  color: string | null;
  min: number;
  max: number;
}

export interface ChartWindow {
  start: number;
  end: number;
}

export interface ChartModel {
  lines: ChartLine[];
  axes: ChartAxis[];
  window: ChartWindow | null;
}

export function buildChartModel(
  series: readonly Series[],
  measurements: readonly Measurement[],
): ChartModel {
  const known = new Map(series.map((item) => [idKey(item.id), item]));
  const grouped = new Map<string, { reading: ChartReading; order: number }[]>();

  measurements.forEach((measurement, order) => {
    const key = idKey(measurement.seriesId);
    if (!known.has(key) || !Number.isFinite(measurement.value)) {
      return;
    }
    const time = parseTime(measurement.timestamp);
    if (time === null) {
      return;
    }
    const bucket = grouped.get(key) ?? [];
    bucket.push({ reading: { id: idKey(measurement.id), time, value: measurement.value }, order });
    grouped.set(key, bucket);
  });

  const lines: ChartLine[] = [];
  const axes = new Map<string, ChartAxis>();

  for (const item of series) {
    const bucket = grouped.get(idKey(item.id));
    if (bucket === undefined || bucket.length === 0) {
      continue;
    }
    const unit = blankToNull(item.unit);
    const color = seriesColor(item.color, lines.length);
    const axis = axisFor(axes, unit, color);
    const points = bucket
      .slice()
      .sort((left, right) => left.reading.time - right.reading.time || left.order - right.order)
      .map((entry) => entry.reading);
    lines.push({
      seriesId: idKey(item.id),
      name: item.name,
      unit,
      color,
      pointStyle: POINT_STYLES[lines.length % POINT_STYLES.length],
      dash: [...DASHES[lines.length % DASHES.length]],
      axisId: axis.id,
      points,
    });
  }

  for (const axis of axes.values()) {
    const values = lines
      .filter((line) => line.axisId === axis.id)
      .flatMap((line) => line.points.map((point) => point.value));
    axis.min = Math.min(...values);
    axis.max = Math.max(...values);
  }

  const built = { lines, axes: [...axes.values()], window: null as ChartWindow | null };
  built.window = fullWindow(built);
  return built;
}

export function focusChartModel(model: ChartModel): ChartModel {
  const window = chartWindow(model);
  if (window === null) {
    return model;
  }
  const axes = new Map<string, ChartAxis>();
  const lines: ChartLine[] = [];
  for (const line of model.lines) {
    const points = line.points.filter(
      (point) => point.time >= window.start && point.time <= window.end,
    );
    if (points.length === 0) {
      continue;
    }
    const axis = axisFor(axes, line.unit, line.color);
    lines.push({ ...line, points, axisId: axis.id });
  }
  for (const axis of axes.values()) {
    const values = lines
      .filter((line) => line.axisId === axis.id)
      .flatMap((line) => line.points.map((point) => point.value));
    axis.min = Math.min(...values);
    axis.max = Math.max(...values);
  }
  return { lines, axes: [...axes.values()], window };
}

export function chartWindow(model: ChartModel): ChartWindow | null {
  const times = uniqueTimes(model);
  if (times.length === 0) {
    return null;
  }
  const end = times[times.length - 1] ?? 0;
  let runStart = times[0] ?? end;
  for (let index = times.length - 1; index > 0; index -= 1) {
    const current = times[index] ?? end;
    const previous = times[index - 1] ?? current;
    if (current - previous > CHART_GAP_MS) {
      runStart = current;
      break;
    }
    runStart = previous;
  }
  return { start: Math.max(runStart, end - CHART_WINDOW_MS), end };
}

export function chartWasFocused(full: ChartModel, focused: ChartModel): boolean {
  const fullCount = full.lines.reduce((sum, line) => sum + line.points.length, 0);
  const focusedCount = focused.lines.reduce((sum, line) => sum + line.points.length, 0);
  return focusedCount < fullCount;
}

export function appendMeasurement(
  series: readonly Series[],
  measurements: readonly Measurement[],
  incoming: Measurement,
): { measurements: readonly Measurement[]; model: ChartModel } {
  const known =
    !measurements.some((item) => idKey(item.id) === idKey(incoming.id)) &&
    series.some((item) => idKey(item.id) === idKey(incoming.seriesId));
  if (!known) {
    return { measurements, model: buildChartModel(series, measurements) };
  }
  const next = [...measurements, incoming];
  return { measurements: next, model: buildChartModel(series, next) };
}

export function formatValue(value: number): string {
  return new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 2 }).format(value);
}

export function formatStamp(time: number, timeZone?: string): string {
  return new Intl.DateTimeFormat('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(time);
}

export function formatAxisTick(time: number, spanMs: number, timeZone?: string): string {
  if (spanMs <= 15 * 60 * 1000) {
    return new Intl.DateTimeFormat('pl-PL', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone,
    }).format(time);
  }
  const sameDay = spanMs <= 36 * 60 * 60 * 1000;
  return new Intl.DateTimeFormat(
    'pl-PL',
    sameDay
      ? { hour: '2-digit', minute: '2-digit', timeZone }
      : { day: '2-digit', month: '2-digit', timeZone },
  ).format(time);
}

function fullWindow(model: ChartModel): ChartWindow | null {
  const times = uniqueTimes(model);
  if (times.length === 0) {
    return null;
  }
  return { start: times[0] ?? 0, end: times[times.length - 1] ?? 0 };
}

function uniqueTimes(model: ChartModel): number[] {
  const times = new Set<number>();
  for (const line of model.lines) {
    for (const point of line.points) {
      times.add(point.time);
    }
  }
  return [...times].sort((left, right) => left - right);
}

function axisFor(axes: Map<string, ChartAxis>, unit: string | null, color: string): ChartAxis {
  const key = unit ?? '';
  const existing = axes.get(key);
  if (existing !== undefined) {
    if (existing.color !== color) {
      existing.color = null;
    }
    return existing;
  }
  const index = axes.size;
  const axis: ChartAxis = {
    id: `y${index}`,
    unit,
    position: index % 2 === 0 ? 'left' : 'right',
    color,
    min: Number.POSITIVE_INFINITY,
    max: Number.NEGATIVE_INFINITY,
  };
  axes.set(key, axis);
  return axis;
}

function seriesColor(color: string, index: number): string {
  const trimmed = color.trim();
  return trimmed.length > 0 ? trimmed : FALLBACK_COLORS[index % FALLBACK_COLORS.length];
}

function blankToNull(unit: string | null | undefined): string | null {
  const trimmed = unit?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

function parseTime(value: string): number | null {
  if (!TIMESTAMP.test(value)) {
    return null;
  }
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function idKey(id: ResourceId): string {
  return String(id);
}
