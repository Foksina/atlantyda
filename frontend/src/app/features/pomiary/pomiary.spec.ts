import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EMPTY } from 'rxjs';
import { vi } from 'vitest';

import { apiErrorInterceptor } from '../../core/api/api-error.interceptor';
import { MEASUREMENT_STREAM } from '../../core/api/measurement-stream';
import { API_TIMEOUT_MS, API_URL } from '../../core/config/api-url';
import { Pomiary } from './pomiary';
import { MEASUREMENT_PLOT } from './wykres/wykres';
import { CLOCK } from './zakres';

const highlight = vi.fn();
const apiUrl = 'http://api.test/api';
const now = Date.parse('2026-11-01T12:10:00Z');

const series = [
  {
    id: 4,
    name: 'Temperatura wody',
    minValue: 4,
    maxValue: 28,
    color: '#1f77b4',
    unit: '°C',
  },
  { id: 5, name: 'Zasolenie', minValue: 30, maxValue: 40, color: '#ff7f0e', unit: 'PSU' },
];

describe('Pomiary', () => {
  let fixture: ComponentFixture<Pomiary>;
  let http: HttpTestingController;

  beforeEach(() => {
    highlight.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_URL, useValue: apiUrl },
        { provide: API_TIMEOUT_MS, useValue: 1000 },
        { provide: CLOCK, useValue: () => now },
        { provide: MEASUREMENT_STREAM, useValue: { listen: () => EMPTY } },
        {
          provide: MEASUREMENT_PLOT,
          useValue: () => ({ destroy: vi.fn(), update: vi.fn(), highlight }),
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Pomiary);
  });

  afterEach(() => {
    http.verify();
  });

  it('shows filters, the chart series and a table of measurements', async () => {
    fixture.detectChanges();
    await flushPage(fixture, http, {
      series,
      measurements: [
        { id: 1, seriesId: 4, value: 12.5, timestamp: '2026-11-01T12:00:00Z' },
        { id: 2, seriesId: 5, value: 35.1, timestamp: '2026-11-01T12:05:00Z' },
      ],
    });

    const page = fixture.nativeElement as HTMLElement;
    expect(page.textContent).toContain('Zakres czasu');
    expect(page.textContent).toContain('Tabela pomiarów');
    expect(page.textContent).toContain('Temperatura wody');
    expect(page.textContent).toContain('35,1');
    expect(page.querySelectorAll('tbody tr')).toHaveLength(2);
  });

  it('highlights the chart point after a table row is chosen', async () => {
    fixture.detectChanges();
    await flushPage(fixture, http, {
      series,
      measurements: [{ id: 1, seriesId: 4, value: 12.5, timestamp: '2026-11-01T12:00:00Z' }],
    });

    const row = fixture.nativeElement.querySelector('tbody tr') as HTMLTableRowElement;
    row.click();
    fixture.detectChanges();

    expect(row.classList.contains('is-selected')).toBe(true);
    expect(highlight).toHaveBeenCalledWith('1');
  });

  it('asks for a series when every checkbox is cleared', async () => {
    fixture.detectChanges();
    await flushPage(fixture, http, {
      series,
      measurements: [{ id: 1, seriesId: 4, value: 12.5, timestamp: '2026-11-01T12:00:00Z' }],
    });

    for (const box of fixture.nativeElement.querySelectorAll('.filters__check input')) {
      (box as HTMLInputElement).checked = false;
      box.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      await flushPage(fixture, http, {
        series,
        measurements: [{ id: 1, seriesId: 4, value: 12.5, timestamp: '2026-11-01T12:00:00Z' }],
      });
    }

    expect(fixture.nativeElement.textContent).toContain('Wybierz co najmniej jedną serię.');
  });
});

async function flushPage(
  fixture: ComponentFixture<Pomiary>,
  http: HttpTestingController,
  body: { series: object[]; measurements: object[] },
): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await fixture.whenStable();
    const pending = http.match(() => true);
    if (pending.length === 0) {
      break;
    }
    for (const request of pending) {
      if (request.request.url.startsWith(`${apiUrl}/measurements`)) {
        request.flush(body.measurements);
      } else {
        request.flush(body.series);
      }
    }
    fixture.detectChanges();
  }
  await fixture.whenStable();
  fixture.detectChanges();
}
