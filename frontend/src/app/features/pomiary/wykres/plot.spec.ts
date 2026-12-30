import { buildChartModel } from './chart-model';
import { scalesFor } from './plot';
import type { Series } from '../../../models/series';
import type { Measurement } from '../../../models/measurement';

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
  id: 6,
  name: 'Zasolenie',
  minValue: 30,
  maxValue: 40,
  color: '#ff7f0e',
  unit: 'PSU',
};

describe('scalesFor', () => {
  it('keeps unit scales in separate columns and colors them like their series', () => {
    const model = buildChartModel(
      [temperature, pressure, salinity],
      [
        point(1, 4, 10),
        point(2, 5, 6),
        point(3, 6, 34),
      ],
    );
    const scales = scalesFor(model);

    expect(scales['y0']).toMatchObject({
      position: 'left',
      beginAtZero: false,
      suggestedMin: 10,
      suggestedMax: 10,
      grace: '8%',
    });
    expect(scales['y0']).not.toHaveProperty('stack');
    expect(scales['y1']).toMatchObject({ position: 'right', suggestedMin: 6, suggestedMax: 6 });
    expect(scales['y2']).toMatchObject({ position: 'left', suggestedMin: 34, suggestedMax: 34 });
    expect(scales['y2']).not.toHaveProperty('stack');
    expect(title(scales['y0']).text).toBe('°C');
    expect(title(scales['y0']).color).toBe('#1f77b4');
    expect(title(scales['y1']).color).toBe('#2ca02c');
    expect(title(scales['y2']).color).toBe('#ff7f0e');
    expect(grid(scales['y0']).drawOnChartArea).toBe(true);
    expect(grid(scales['y1']).drawOnChartArea).toBe(false);
    expect(grid(scales['y2']).drawOnChartArea).toBe(false);
    expect(scales['x']).toMatchObject({
      min: Date.parse('2026-11-01T12:00:00Z'),
    });
  });
});

function point(id: number, seriesId: number, value: number): Measurement {
  return { id, seriesId, value, timestamp: '2026-11-01T12:00:00Z' };
}

function title(scale: object): { text: string; color: string } {
  return (scale as { title: { text: string; color: string } }).title;
}

function grid(scale: object): { drawOnChartArea: boolean } {
  return (scale as { grid: { drawOnChartArea: boolean } }).grid;
}
