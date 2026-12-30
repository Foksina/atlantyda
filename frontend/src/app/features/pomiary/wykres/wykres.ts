import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  InjectionToken,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, map, of, startWith } from 'rxjs';

import { toApiError } from '../../../core/api/api-error';
import { MEASUREMENT_STREAM } from '../../../core/api/measurement-stream';
import { MeasurementService } from '../../../core/api/measurement.service';
import { SeriesService } from '../../../core/api/series.service';
import type { Measurement, MeasurementQuery } from '../../../models/measurement';
import type { Series } from '../../../models/series';
import { CLOCK, measurementVisible } from '../zakres';
import {
  appendMeasurement,
  buildChartModel,
  chartWasFocused,
  focusChartModel,
  formatStamp,
  formatValue,
  type ChartLine,
  type ChartModel,
  type ChartReading,
} from './chart-model';
import { mountPlot, type PlotHandle } from './plot';

export const MEASUREMENT_PLOT = new InjectionToken<
  (canvas: HTMLCanvasElement, model: ChartModel) => PlotHandle
>('MEASUREMENT_PLOT', { factory: () => mountPlot });

const RESULT_LIMIT = 10_000;

export interface ChartSnapshot {
  status: ViewState['status'];
  series: readonly Series[];
  measurements: readonly Measurement[];
}

type ViewState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'empty'; series: readonly Series[]; measurements: readonly Measurement[] }
  | {
      status: 'ready';
      model: ChartModel;
      summary: ChartModel;
      note: string | null;
      series: readonly Series[];
      measurements: readonly Measurement[];
    };

@Component({
  selector: 'app-wykres-pomiarow',
  templateUrl: './wykres.html',
  styleUrl: './wykres.scss',
})
export class WykresPomiarow {
  /** Zapytanie pomiarów. Filtry widoku podstawiają zakres czasu i wybrane serie. */
  readonly query = input<MeasurementQuery>({});
  readonly slideMs = input<number | null>(null);
  readonly focusLatest = input(true);
  readonly selectedId = input<string | null>(null);
  readonly reloadToken = input(0);
  readonly snapshot = output<ChartSnapshot>();

  private readonly seriesApi = inject(SeriesService);
  private readonly measurementsApi = inject(MeasurementService);
  private readonly streams = inject(MEASUREMENT_STREAM);
  private readonly plot = inject(MEASUREMENT_PLOT);
  private readonly clock = inject(CLOCK);
  private readonly destroyRef = inject(DestroyRef);
  private readonly attempt = signal(0);
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('plot');
  private readonly request = computed(() => ({
    query: this.query(),
    slideMs: this.slideMs(),
    focusLatest: this.focusLatest(),
    attempt: this.attempt(),
    reloadToken: this.reloadToken(),
  }));
  private readonly listening = computed(() => {
    const status = this.state().status;
    return this.live() && (status === 'ready' || status === 'empty');
  });
  private readonly chartVisible = computed(() => this.state().status === 'ready');
  private handle: PlotHandle | null = null;

  protected readonly state = signal<ViewState>({ status: 'loading' });
  protected readonly live = signal(true);

  constructor() {
    effect((onCleanup) => {
      const { query, slideMs, focusLatest } = this.request();
      const subscription = this.load(query, slideMs, focusLatest).subscribe((next) => {
        this.state.set(next);
      });
      onCleanup(() => subscription.unsubscribe());
    });

    effect(() => {
      this.snapshot.emit(snapshotOf(this.state()));
    });

    effect((onCleanup) => {
      const query = this.query();
      if (!this.listening()) {
        return;
      }
      const subscription = this.streams.listen(query).subscribe((measurement) => {
        this.add(measurement);
      });
      onCleanup(() => subscription.unsubscribe());
    });

    effect((onCleanup) => {
      const canvas = this.canvas()?.nativeElement;
      if (canvas === undefined || !this.chartVisible()) {
        return;
      }
      const current = untracked(() => this.state());
      if (current.status !== 'ready') {
        return;
      }
      const handle = this.plot(canvas, current.model);
      this.handle = handle;
      handle.highlight(untracked(() => this.selectedId()));
      onCleanup(() => {
        handle.destroy();
        if (this.handle === handle) {
          this.handle = null;
        }
      });
    });

    effect(() => {
      const selected = this.selectedId();
      this.handle?.highlight(selected);
    });
  }

  protected reload(): void {
    this.attempt.update((value) => value + 1);
  }

  protected toggleLive(): void {
    if (this.live()) {
      this.live.set(false);
      return;
    }
    this.live.set(true);
    this.catchUp();
  }

  protected reading(line: ChartLine): string {
    const latest = this.latest(line);
    const unit = line.unit === null ? '' : ` ${line.unit}`;
    return `ostatnia wartość ${formatValue(latest.value)}${unit}, ${formatStamp(latest.time)}. Zakres ${formatValue(this.lowest(line))}–${formatValue(this.highest(line))}, ${line.points.length} pomiarów.`;
  }

  protected plotted(summary: ChartLine, model: ChartModel): boolean {
    return model.lines.some((line) => line.seriesId === summary.seriesId);
  }

  private latest(line: ChartLine): ChartReading {
    return line.points[line.points.length - 1];
  }

  private lowest(line: ChartLine): number {
    return line.points.reduce((min, point) => Math.min(min, point.value), Number.POSITIVE_INFINITY);
  }

  private highest(line: ChartLine): number {
    return line.points.reduce((max, point) => Math.max(max, point.value), Number.NEGATIVE_INFINITY);
  }

  private load(
    query: MeasurementQuery,
    slideMs: number | null,
    focusLatest: boolean,
    showLoading = true,
  ) {
    const request: MeasurementQuery = { sort: '-timestamp', limit: RESULT_LIMIT, ...query };
    const response = forkJoin({
      series: this.seriesApi.list(),
      measurements: this.measurementsApi.list(request),
    }).pipe(
      map(({ series, measurements }): ViewState =>
        this.present(series, measurements, request, slideMs, focusLatest),
      ),
      catchError((error: unknown) =>
        of({ status: 'error' as const, message: toApiError(error).message }),
      ),
    );
    return showLoading ? response.pipe(startWith({ status: 'loading' } as ViewState)) : response;
  }

  private catchUp(): void {
    const { query, slideMs, focusLatest } = this.request();
    this.load(query, slideMs, focusLatest, false)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((next) => {
        if (!this.live()) {
          return;
        }
        this.state.set(next);
        if (next.status === 'ready') {
          this.handle?.update(next.model);
          this.handle?.highlight(this.selectedId());
        }
      });
  }

  private add(measurement: Measurement): void {
    if (!this.live()) {
      return;
    }
    const current = this.state();
    if (current.status !== 'ready' && current.status !== 'empty') {
      return;
    }
    const next = appendMeasurement(current.series, current.measurements, measurement);
    if (next.measurements === current.measurements) {
      return;
    }
    const view = this.present(
      current.series,
      next.measurements,
      this.query(),
      this.slideMs(),
      this.focusLatest(),
    );
    this.state.set(view);
    if (view.status === 'ready') {
      this.handle?.update(view.model);
      this.handle?.highlight(this.selectedId());
    }
  }

  private present(
    series: readonly Series[],
    measurements: readonly Measurement[],
    query: MeasurementQuery,
    slideMs: number | null,
    focusLatest: boolean,
  ): ViewState {
    const visible = measurements.filter((item) =>
      measurementVisible(item, query, slideMs, this.clock()),
    );
    const summary = buildChartModel(series, visible);
    if (summary.lines.length === 0) {
      return { status: 'empty', series, measurements: visible };
    }
    const model = focusLatest ? focusChartModel(summary) : summary;
    return {
      status: 'ready',
      model,
      summary,
      note: chartNote(query, measurements, summary, model, focusLatest),
      series,
      measurements: visible,
    };
  }
}

function snapshotOf(state: ViewState): ChartSnapshot {
  if (state.status === 'loading' || state.status === 'error') {
    return { status: state.status, series: [], measurements: [] };
  }
  return { status: state.status, series: state.series, measurements: state.measurements };
}

function chartNote(
  request: MeasurementQuery,
  measurements: readonly Measurement[],
  summary: ChartModel,
  model: ChartModel,
  focusLatest: boolean,
): string | null {
  const limit = request.limit ?? RESULT_LIMIT;
  const limitNote =
    request.sort !== 'timestamp' && measurements.length >= limit
      ? `Pokazano najnowsze ${limit} pomiarów.`
      : null;
  const focus =
    focusLatest && chartWasFocused(summary, model)
      ? 'Wykres pokazuje najnowszy ciąg pomiarów, najwyżej z 30 minut. Odczyt serii podaje ostatnią wartość każdej serii.'
      : null;
  return joinNotes(limitNote, focus);
}

function joinNotes(...notes: Array<string | null>): string | null {
  const present = notes.filter((note): note is string => note !== null && note.length > 0);
  return present.length === 0 ? null : present.join(' ');
}
