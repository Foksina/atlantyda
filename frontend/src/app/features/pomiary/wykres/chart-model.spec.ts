import type { Measurement } from '../../../models/measurement';
import type { Series } from '../../../models/series';
import {
  appendMeasurement,
  buildChartModel,
  chartWasFocused,
  focusChartModel,
  formatAxisTick,
  formatStamp,
  formatValue,
} from './chart-model';

const temperature: Series = {
  id: 4,
  name: 'Temperatura wody',
  minValue: 4,
  maxValue: 28,
  color: '#1f77b4',
  unit: '°C',
};

const pressure: Series = {
  id: 5,
  name: 'Ciśnienie hydrostatyczne',
  minValue: 1,
  maxValue: 20,
  color: '#2ca02c',
  unit: 'bar',
};

const salinity: Series = {
  id: '6',
  name: 'Zasolenie',
  minValue: 30,
  maxValue: 40,
  color: '#ff7f0e',
  unit: 'PSU',
};

describe('buildChartModel', () => {
  it('assigns measurements to series and sorts them by time', () => {
    const model = buildChartModel(
      [temperature, pressure],
      [
        measurement(2, 4, 13, '2026-11-02T12:00:00Z'),
        measurement(1, 4, 12, '2026-11-01T12:00:00Z'),
        measurement(3, 5, 8, '2026-11-01T08:00:00Z'),
      ],
    );

    expect(model.lines.map((line) => line.name)).toEqual([
      'Temperatura wody',
      'Ciśnienie hydrostatyczne',
    ]);
    expect(model.lines[0]?.points.map((point) => point.value)).toEqual([12, 13]);
    expect(model.lines[0]?.color).toBe('#1f77b4');
    expect(model.lines[0]?.unit).toBe('°C');
    expect(model.lines[0]?.axisId).not.toBe(model.lines[1]?.axisId);
    expect(model.lines[0]?.pointStyle).not.toBe(model.lines[1]?.pointStyle);
  });

  it('gives each unit its own range and keeps an empty series off the chart', () => {
    const model = buildChartModel(
      [temperature, pressure, salinity],
      [
        measurement(1, 4, 10, '2026-11-01T12:00:00Z'),
        measurement(2, 4, 12, '2026-11-01T13:00:00Z'),
        measurement(3, 5, 1, '2026-11-01T12:00:00Z'),
        measurement(4, 5, 400, '2026-11-01T13:00:00Z'),
      ],
    );

    expect(model.lines.map((line) => line.seriesId)).toEqual(['4', '5']);
    expect(model.axes.map((axis) => [axis.unit, axis.position, axis.min, axis.max])).toEqual([
      ['°C', 'left', 10, 12],
      ['bar', 'right', 1, 400],
    ]);
    expect(model.axes[0]?.color).toBe('#1f77b4');
    expect(model.axes[1]?.color).toBe('#2ca02c');
  });

  it('matches a string series id with a numeric measurement id', () => {
    const model = buildChartModel([salinity], [measurement(7, 6, 35.1, '2026-11-01T12:00:00Z')]);

    expect(model.lines).toHaveLength(1);
    expect(model.lines[0]?.seriesId).toBe('6');
    expect(model.lines[0]?.points[0]?.value).toBe(35.1);
  });

  it('shares one axis when series use the same unit', () => {
    const second: Series = {
      ...temperature,
      id: 8,
      name: 'Temperatura przy dnie',
      color: '#9467bd',
    };
    const model = buildChartModel(
      [temperature, second],
      [
        measurement(1, 4, 12, '2026-11-01T12:00:00Z'),
        measurement(2, 8, 11, '2026-11-01T12:00:00Z'),
      ],
    );

    expect(model.axes).toHaveLength(1);
    expect(model.lines[0]?.axisId).toBe(model.lines[1]?.axisId);
    expect(model.axes[0]?.color).toBeNull();
    expect(model.axes[0]?.min).toBe(11);
    expect(model.axes[0]?.max).toBe(12);
  });

  it('keeps measurements that share a timestamp in their original order', () => {
    const model = buildChartModel(
      [temperature],
      [
        measurement(1, 4, 10, '2026-11-01T12:00:00Z'),
        measurement(2, 4, 11, '2026-11-01T12:00:00Z'),
      ],
    );

    expect(model.lines[0]?.points.map((point) => point.value)).toEqual([10, 11]);
  });

  it('drops unknown series, invalid times and non-finite values', () => {
    const model = buildChartModel(
      [temperature],
      [
        measurement(1, 4, Number.NaN, '2026-11-01T12:00:00Z'),
        measurement(2, 4, 12, 'wczoraj'),
        measurement(3, 99, 12, '2026-11-01T12:00:00Z'),
        measurement(4, 4, 13, '2026-11-01T13:00:00Z'),
      ],
    );

    expect(model.lines[0]?.points.map((point) => point.value)).toEqual([13]);
  });

  it('returns no lines for an empty response', () => {
    expect(buildChartModel([temperature], []).lines).toEqual([]);
    expect(buildChartModel([], [measurement(1, 4, 12, '2026-11-01T12:00:00Z')]).lines).toEqual([]);
  });

  it('keeps a color defined by the series and trims the unit', () => {
    const model = buildChartModel(
      [{ ...temperature, color: '  #1f77b4  ', unit: ' °C ' }],
      [measurement(1, 4, 12, '2026-11-01T12:00:00Z')],
    );

    expect(model.lines[0]?.color).toBe('#1f77b4');
    expect(model.lines[0]?.unit).toBe('°C');
    expect(model.axes[0]?.unit).toBe('°C');
  });

  it('uses a stable fallback color when the series color is blank', () => {
    const model = buildChartModel(
      [{ ...temperature, color: '   ' }],
      [measurement(1, 4, 12, '2026-11-01T12:00:00Z')],
    );

    expect(model.lines[0]?.color).toBe('#1f77b4');
  });
});

describe('measurement formatting', () => {
  it('formats values and timestamps in Polish', () => {
    expect(formatValue(12.5)).toBe('12,5');
    expect(formatStamp(Date.parse('2026-11-01T12:00:00Z'), 'UTC')).toContain('12:00');
    expect(formatStamp(Date.parse('2026-11-01T12:00:00Z'), 'UTC')).toContain('2026');
    expect(formatAxisTick(Date.parse('2026-11-01T12:00:00Z'), 60 * 60 * 1000, 'UTC')).toContain(
      '12:00',
    );
    expect(formatAxisTick(Date.parse('2026-11-01T12:00:05Z'), 5 * 60 * 1000, 'UTC')).toContain(
      '12:00:05',
    );
  });
});

describe('focusChartModel', () => {
  it('keeps the latest run when a long pause separates older measurements', () => {
    const full = buildChartModel(
      [temperature, pressure],
      [
        measurement(1, 4, 12, '2026-11-01T10:00:00Z'),
        measurement(2, 5, 8, '2026-11-01T10:01:00Z'),
        measurement(3, 4, 13, '2026-11-01T12:00:00Z'),
        measurement(4, 4, 13.2, '2026-11-01T12:01:00Z'),
      ],
    );
    const focused = focusChartModel(full);

    expect(focused.lines.map((line) => line.seriesId)).toEqual(['4']);
    expect(focused.lines[0]?.points.map((point) => point.value)).toEqual([13, 13.2]);
    expect(focused.window).toEqual({
      start: Date.parse('2026-11-01T12:00:00Z'),
      end: Date.parse('2026-11-01T12:01:00Z'),
    });
    expect(chartWasFocused(full, focused)).toBe(true);
  });

  it('keeps a short continuous history unchanged', () => {
    const full = buildChartModel(
      [temperature],
      [
        measurement(1, 4, 12, '2026-11-01T12:00:00Z'),
        measurement(2, 4, 13, '2026-11-01T12:10:00Z'),
      ],
    );

    expect(focusChartModel(full).lines[0]?.points.map((point) => point.value)).toEqual([12, 13]);
    expect(chartWasFocused(full, focusChartModel(full))).toBe(false);
  });
});

describe('appendMeasurement', () => {
  const stored = [measurement(1, 4, 12, '2026-11-01T12:00:00Z')];

  it('sorts a new point into its series', () => {
    const next = appendMeasurement(
      [temperature],
      stored,
      measurement(2, 4, 13, '2026-11-01T11:00:00Z'),
    );

    expect(next.model.lines[0]?.points.map((point) => point.value)).toEqual([13, 12]);
  });

  it('ignores a duplicate id and an unknown series', () => {
    const duplicate = appendMeasurement(
      [temperature],
      stored,
      measurement(1, 4, 99, '2026-11-02T12:00:00Z'),
    );
    const unknown = appendMeasurement(
      [temperature],
      stored,
      measurement(3, 5, 8, '2026-11-02T12:00:00Z'),
    );

    expect(duplicate.measurements).toBe(stored);
    expect(unknown.measurements).toBe(stored);
    expect(duplicate.model.lines[0]?.points).toHaveLength(1);
  });
});

function measurement(id: number, seriesId: number, value: number, timestamp: string): Measurement {
  return { id, seriesId, value, timestamp };
}
