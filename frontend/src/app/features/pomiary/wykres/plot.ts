import { Chart, LinearScale, LineController, LineElement, PointElement, Tooltip } from 'chart.js';

import {
  CHART_GAP_MS,
  formatAxisTick,
  formatStamp,
  formatValue,
  type ChartModel,
} from './chart-model';

Chart.register(LineController, LineElement, PointElement, LinearScale, Tooltip);

const FONT = "'Segoe UI', system-ui, sans-serif";
const INK = '#132033';
const MUTED = '#4d6073';
const GRID = '#d5e1ec';

export interface PlotHandle {
  update(model: ChartModel): void;
  highlight(measurementId: string | null): void;
  destroy(): void;
}

export function mountPlot(canvas: HTMLCanvasElement, model: ChartModel): PlotHandle {
  let current = model;
  let selectedId: string | null = null;
  const chart = new Chart(canvas, {
    type: 'line',
    data: { datasets: datasets(current, selectedId) },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'nearest', intersect: false, axis: 'x' },
      layout: { padding: { top: 8, right: 8, left: 8, bottom: 4 } },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#0b1c33',
          titleColor: '#f5f9fc',
          bodyColor: '#f5f9fc',
          titleFont: { family: FONT },
          bodyFont: { family: FONT },
          callbacks: {
            title: (items) => formatStamp(items[0]?.parsed.x ?? 0),
            label: (item) => {
              const line = current.lines[item.datasetIndex];
              const unit = line?.unit == null ? '' : ` ${line.unit}`;
              const name = line?.name ?? '';
              return `${name}: ${formatValue(Number(item.parsed.y))}${unit}`;
            },
          },
        },
      },
      scales: scalesFor(current),
    },
  });

  return {
    update(next) {
      current = next;
      chart.data.datasets = datasets(next, selectedId);
      chart.options.scales = scalesFor(next) as never;
      chart.update();
    },
    highlight(measurementId) {
      selectedId = measurementId;
      chart.data.datasets = datasets(current, selectedId);
      chart.update();
    },
    destroy: () => chart.destroy(),
  };
}

export function scalesFor(model: ChartModel): Record<string, object> {
  const span = timeSpan(model);
  const window = model.window;
  const pad = window === null ? 0 : Math.max(30_000, (window.end - window.start) * 0.03);
  const scales: Record<string, object> = {
    x: {
      type: 'linear',
      min: window === null ? undefined : window.start,
      max: window === null ? undefined : window.end + pad,
      ticks: {
        maxTicksLimit: 6,
        maxRotation: 0,
        minRotation: 0,
        autoSkip: true,
        autoSkipPadding: 16,
        padding: 8,
        color: MUTED,
        font: { family: FONT },
        callback: (value: string | number) => formatAxisTick(Number(value), span),
      },
      grid: { color: GRID, drawTicks: false },
    },
  };
  for (const axis of model.axes) {
    const ink = axis.color ?? INK;
    scales[axis.id] = {
      type: 'linear',
      position: axis.position,
      beginAtZero: false,
      suggestedMin: axis.min,
      suggestedMax: axis.max,
      grace: '8%',
      title: {
        display: axis.unit !== null,
        text: axis.unit ?? '',
        color: ink,
        padding: { top: 10, bottom: 0 },
        font: { family: FONT, size: 12 },
      },
      border: { color: ink, width: 2 },
      ticks: {
        maxTicksLimit: 6,
        padding: 6,
        color: axis.color ?? MUTED,
        font: { family: FONT, size: 11 },
        callback: (value: string | number) => formatValue(Number(value)),
      },
      grid: {
        color: GRID,
        drawOnChartArea: axis.id === model.axes[0]?.id,
        drawTicks: false,
      },
      afterFit: (scale: { width: number }) => {
        scale.width += 8;
      },
    };
  }
  return scales;
}

function datasets(model: ChartModel, selectedId: string | null) {
  const front = model.lines.length;
  return model.lines.map((line, index) => ({
    label: line.name,
    data: lineData(line.points),
    borderColor: line.color,
    backgroundColor: line.color,
    pointStyle: line.pointStyle,
    borderDash: line.dash,
    borderDashOffset: index * 6,
    yAxisID: line.axisId,
    // Niższy numer jest rysowany później, więc późniejsza seria nie ginie pod ciągłą linią.
    order: front - index,
    tension: 0.15,
    borderWidth: 2,
    borderCapStyle: 'round' as const,
    pointRadius: (context: { raw: unknown }) =>
      pointId(context.raw) === selectedId ? 8 : line.points.length > 40 ? 0 : 4,
    pointHoverRadius: 6,
    pointBorderWidth: (context: { raw: unknown }) => (pointId(context.raw) === selectedId ? 3 : 2),
    pointBorderColor: '#ffffff',
    pointBackgroundColor: line.color,
    spanGaps: false,
  }));
}

function lineData(points: ChartModel['lines'][number]['points']) {
  const data: { x: number; y: number | null; id?: string }[] = [];
  for (const [index, point] of points.entries()) {
    const previous = points[index - 1];
    if (previous !== undefined && point.time - previous.time > CHART_GAP_MS) {
      data.push({ x: previous.time + 1, y: null });
    }
    data.push({ x: point.time, y: point.value, id: point.id });
  }
  return data;
}

function pointId(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null || !('id' in raw)) {
    return null;
  }
  const id = (raw as { id?: unknown }).id;
  return typeof id === 'string' ? id : null;
}

function timeSpan(model: ChartModel): number {
  if (model.window !== null) {
    return model.window.end - model.window.start;
  }
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const line of model.lines) {
    for (const point of line.points) {
      min = Math.min(min, point.time);
      max = Math.max(max, point.time);
    }
  }
  return Number.isFinite(min) && Number.isFinite(max) ? max - min : 0;
}
