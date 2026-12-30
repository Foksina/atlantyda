import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { vi } from 'vitest';

import { apiErrorInterceptor } from '../../../core/api/api-error.interceptor';
import { MEASUREMENT_STREAM } from '../../../core/api/measurement-stream';
import { API_TIMEOUT_MS, API_URL } from '../../../core/config/api-url';
import type { Measurement } from '../../../models/measurement';
import type { ChartModel } from './chart-model';
import type { PlotHandle } from './plot';
import { MEASUREMENT_PLOT, WykresPomiarow } from './wykres';

const update = vi.fn();
const destroy = vi.fn();
const highlight = vi.fn();
const mount = vi.fn<(canvas: HTMLCanvasElement, model: ChartModel) => PlotHandle>(() => ({
  destroy,
  update,
  highlight,
}));

const apiUrl = 'http://api.test/api';

describe('WykresPomiarow', () => {
  let fixture: ComponentFixture<WykresPomiarow>;
  let http: HttpTestingController;
  let events: Subject<Measurement>;

  beforeEach(() => {
    mount.mockClear();
    update.mockClear();
    highlight.mockClear();
    destroy.mockClear();
    events = new Subject<Measurement>();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_URL, useValue: apiUrl },
        { provide: API_TIMEOUT_MS, useValue: 1000 },
        { provide: MEASUREMENT_PLOT, useValue: mount },
        { provide: MEASUREMENT_STREAM, useValue: { listen: () => events.asObservable() } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(WykresPomiarow);
  });

  afterEach(() => {
    http.verify();
  });

  it('shows a loading message before the responses arrive', () => {
    fixture.detectChanges();

    expect(text(fixture)).toContain('Pobieranie pomiarów');
    flush({ series: [], measurements: [] });
  });

  it('draws several series from the API payloads', async () => {
    fixture.detectChanges();
    flush({
      series: [
        {
          id: 4,
          name: 'Temperatura wody',
          minValue: 4,
          maxValue: 28,
          color: '#1f77b4',
          unit: '°C',
        },
        { id: 5, name: 'Zasolenie', minValue: 30, maxValue: 40, color: '#ff7f0e', unit: 'PSU' },
      ],
      measurements: [
        { id: 2, seriesId: 4, value: 12.5, timestamp: '2026-11-01T12:10:00Z' },
        { id: 1, seriesId: 4, value: 12, timestamp: '2026-11-01T12:00:00Z' },
        { id: 3, seriesId: 5, value: 35, timestamp: '2026-11-01T12:00:00Z' },
      ],
    });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(text(fixture)).toContain('Temperatura wody');
    expect(text(fixture)).toContain('Zasolenie');
    expect(text(fixture)).toContain('°C');
    expect(text(fixture)).toContain('PSU');
    expect(text(fixture)).toContain('12,5');
    const model = mount.mock.calls[0][1];
    expect(model.lines.map((line) => line.seriesId)).toEqual(['4', '5']);
    expect(model.lines[0]?.points.map((point) => point.value)).toEqual([12, 12.5]);
    expect(model.lines[0]?.color).toBe('#1f77b4');
    expect(model.lines[0]?.axisId).not.toBe(model.lines[1]?.axisId);
  });

  it('shows an empty state when the API returns no measurements', async () => {
    fixture.detectChanges();
    flush({ series: [], measurements: [] });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(text(fixture)).toContain('Brak pomiarów do wyświetlenia.');
    expect(mount).not.toHaveBeenCalled();
  });

  it('shows the API error and loads again after retry', async () => {
    fixture.detectChanges();
    const series = http.expectOne(`${apiUrl}/series`);
    const measurements = http.expectOne((request) =>
      request.url.startsWith(`${apiUrl}/measurements`),
    );
    measurements.flush([]);
    series.flush(
      { title: 'Awaria', status: 500, detail: 'Serwer pomiarów nie odpowiada.' },
      { status: 500, statusText: 'Server Error' },
    );
    await fixture.whenStable();
    fixture.detectChanges();

    expect(text(fixture)).toContain('Serwer pomiarów nie odpowiada.');

    fixture.nativeElement.querySelector('button').click();
    fixture.detectChanges();
    flush({
      series: [
        {
          id: 4,
          name: 'Temperatura wody',
          minValue: 4,
          maxValue: 28,
          color: '#1f77b4',
          unit: '°C',
        },
      ],
      measurements: [{ id: 1, seriesId: 4, value: 12.5, timestamp: '2026-11-01T12:00:00Z' }],
    });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(text(fixture)).toContain('Temperatura wody');
    expect(mount).toHaveBeenCalledTimes(1);
  });

  it('appends a live measurement and updates the existing chart', async () => {
    fixture.detectChanges();
    flush({
      series: [
        {
          id: 4,
          name: 'Temperatura wody',
          minValue: 4,
          maxValue: 28,
          color: '#1f77b4',
          unit: '°C',
        },
      ],
      measurements: [{ id: 1, seriesId: 4, value: 12, timestamp: '2026-11-01T12:00:00Z' }],
    });
    await fixture.whenStable();
    fixture.detectChanges();

    events.next({ id: 2, seriesId: 4, value: 13, timestamp: '2026-11-01T12:05:00Z' });
    fixture.detectChanges();

    expect(text(fixture)).toContain('13');
    expect(text(fixture)).toContain('°C');
    expect(mount).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    const updated = update.mock.calls[0][0] as ChartModel;
    expect(updated.lines[0]?.points.map((point) => point.value)).toEqual([12, 13]);

    events.next({ id: 2, seriesId: 4, value: 99, timestamp: '2026-11-01T12:06:00Z' });
    events.next({ id: 3, seriesId: 9, value: 1, timestamp: '2026-11-01T12:06:00Z' });
    fixture.detectChanges();

    expect(update).toHaveBeenCalledTimes(1);
    expect(text(fixture)).not.toContain('99');
  });

  it('stops live updates until the preview is resumed', async () => {
    fixture.detectChanges();
    flush({
      series: [
        {
          id: 4,
          name: 'Temperatura wody',
          minValue: 4,
          maxValue: 28,
          color: '#1f77b4',
          unit: '°C',
        },
      ],
      measurements: [{ id: 1, seriesId: 4, value: 12, timestamp: '2026-11-01T12:00:00Z' }],
    });
    await fixture.whenStable();
    fixture.detectChanges();

    const toggle = fixture.nativeElement.querySelector('.live__toggle') as HTMLButtonElement;
    toggle.click();
    fixture.detectChanges();

    expect(text(fixture)).toContain('Podgląd zatrzymany');
    expect(text(fixture)).toContain('Wznów');
    expect(fixture.nativeElement.querySelector('canvas')).not.toBeNull();
    expect(destroy).not.toHaveBeenCalled();
    expect(mount).toHaveBeenCalledTimes(1);

    events.next({ id: 2, seriesId: 4, value: 13, timestamp: '2026-11-01T12:05:00Z' });
    fixture.detectChanges();

    expect(text(fixture)).toContain('ostatnia wartość 12 °C');
    expect(update).not.toHaveBeenCalled();

    toggle.click();
    fixture.detectChanges();
    flush({
      series: [
        {
          id: 4,
          name: 'Temperatura wody',
          minValue: 4,
          maxValue: 28,
          color: '#1f77b4',
          unit: '°C',
        },
      ],
      measurements: [
        { id: 1, seriesId: 4, value: 12, timestamp: '2026-11-01T12:00:00Z' },
        { id: 2, seriesId: 4, value: 13, timestamp: '2026-11-01T12:05:00Z' },
      ],
    });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(text(fixture)).toContain('Podgląd na żywo');
    expect(text(fixture)).toContain('ostatnia wartość 13 °C');

    events.next({ id: 3, seriesId: 4, value: 14, timestamp: '2026-11-01T12:06:00Z' });
    fixture.detectChanges();

    expect(text(fixture)).toContain('ostatnia wartość 14 °C');
  });

  it('highlights the selected measurement on the mounted chart', async () => {
    fixture.detectChanges();
    flush({
      series: [
        {
          id: 4,
          name: 'Temperatura wody',
          minValue: 4,
          maxValue: 28,
          color: '#1f77b4',
          unit: '°C',
        },
      ],
      measurements: [{ id: 1, seriesId: 4, value: 12, timestamp: '2026-11-01T12:00:00Z' }],
    });
    await fixture.whenStable();
    fixture.detectChanges();

    fixture.componentRef.setInput('selectedId', '1');
    fixture.detectChanges();

    expect(highlight).toHaveBeenCalledWith('1');
  });
});

function text(fixture: ComponentFixture<WykresPomiarow>): string {
  return (fixture.nativeElement as HTMLElement).textContent ?? '';
}

function flush(body: { series: object[]; measurements: object[] }): void {
  const http = TestBed.inject(HttpTestingController);
  http.expectOne(`${apiUrl}/series`).flush(body.series);
  http
    .expectOne((request) => request.url.startsWith(`${apiUrl}/measurements`))
    .flush(body.measurements);
}
