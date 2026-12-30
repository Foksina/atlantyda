import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { catchError, of } from 'rxjs';

import { toApiError } from '../../core/api/api-error';
import { SeriesService } from '../../core/api/series.service';
import type { Measurement, MeasurementQuery } from '../../models/measurement';
import type { Series } from '../../models/series';
import { formatStamp, formatValue } from './wykres/chart-model';
import { WykresPomiarow, type ChartSnapshot } from './wykres/wykres';
import {
  CLOCK,
  RANGE_PRESETS,
  localInputValue,
  queryForRange,
  slideMs,
  type RangePreset,
} from './zakres';

@Component({
  selector: 'app-pomiary',
  imports: [FormsModule, WykresPomiarow],
  templateUrl: './pomiary.html',
  styleUrl: './pomiary.scss',
})
export class Pomiary {
  private readonly seriesApi = inject(SeriesService);
  private readonly clock = inject(CLOCK);

  protected readonly presets = RANGE_PRESETS;
  protected readonly series = signal<readonly Series[]>([]);
  protected readonly seriesError = signal<string | null>(null);
  protected readonly selected = signal<readonly string[]>([]);
  protected readonly preset = signal<RangePreset>('30m');
  protected readonly fromLocal = signal('');
  protected readonly toLocal = signal('');
  protected readonly rangeError = signal<string | null>(null);
  protected readonly applied = signal<MeasurementQuery>({});
  protected readonly reloadToken = signal(0);
  protected readonly selectedId = signal<string | null>(null);
  protected readonly snapshot = signal<ChartSnapshot>({
    status: 'loading',
    series: [],
    measurements: [],
  });

  protected readonly windowMs = computed(() => slideMs(this.preset()));
  protected readonly focusLatest = computed(() => this.preset() === 'all');
  protected readonly rows = computed(() => {
    const names = new Map(this.snapshot().series.map((item) => [String(item.id), item]));
    return [...this.snapshot().measurements]
      .slice()
      .sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp))
      .map((measurement) => rowOf(measurement, names.get(String(measurement.seriesId))));
  });

  constructor() {
    this.seriesApi
      .list()
      .pipe(catchError((error: unknown) => of(error)))
      .subscribe((result) => {
        if (!Array.isArray(result)) {
          this.seriesError.set(toApiError(result).message);
          return;
        }
        this.series.set(result);
        this.selected.set(result.map((item) => String(item.id)));
        this.applyRange();
      });
  }

  protected toggleSeries(id: string, checked: boolean): void {
    const next = checked ? [...this.selected(), id] : this.selected().filter((item) => item !== id);
    this.selected.set(next);
    this.selectedId.set(null);
    this.applyRange();
  }

  protected changePreset(preset: RangePreset): void {
    this.preset.set(preset);
    if (preset === 'custom' && this.fromLocal().length === 0 && this.toLocal().length === 0) {
      const now = this.clock();
      this.fromLocal.set(localInputValue(now - 30 * 60 * 1000));
      this.toLocal.set(localInputValue(now));
    }
    if (preset !== 'custom') {
      this.applyRange();
    }
  }

  protected applyRange(): void {
    if (this.series().length > 0 && this.selected().length === 0) {
      this.rangeError.set('Wybierz co najmniej jedną serię.');
      return;
    }
    const result = queryForRange(
      { preset: this.preset(), fromLocal: this.fromLocal(), toLocal: this.toLocal() },
      this.selected(),
      this.series().map((item) => item.id),
      this.clock(),
    );
    this.rangeError.set(result.error);
    if (result.error !== null) {
      return;
    }
    this.applied.set(result.query);
    this.selectedId.set(null);
  }

  protected refresh(): void {
    this.applyRange();
    this.reloadToken.update((value) => value + 1);
  }

  protected choose(id: string): void {
    this.selectedId.update((current) => (current === id ? null : id));
  }

  protected onSnapshot(snapshot: ChartSnapshot): void {
    this.snapshot.set(snapshot);
    const selected = this.selectedId();
    if (selected !== null && !snapshot.measurements.some((item) => String(item.id) === selected)) {
      this.selectedId.set(null);
    }
  }

  protected printView(): void {
    window.print();
  }

  protected seriesChecked(id: string): boolean {
    return this.selected().includes(id);
  }

  protected idOf(series: Series): string {
    return String(series.id);
  }

  protected checkedOf(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected showChart(): boolean {
    return this.series().length === 0 || this.selected().length > 0;
  }
}

function rowOf(measurement: Measurement, series: Series | undefined) {
  const time = Date.parse(measurement.timestamp);
  return {
    id: String(measurement.id),
    time: Number.isFinite(time) ? formatStamp(time) : measurement.timestamp,
    series: series?.name ?? String(measurement.seriesId),
    value: formatValue(measurement.value),
    unit: series?.unit?.trim() || '—',
    color: series?.color ?? '#1f77b4',
  };
}
