import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TestBed } from '@angular/core/testing';
import { EMPTY } from 'rxjs';

import { apiErrorInterceptor } from './core/api/api-error.interceptor';
import { MEASUREMENT_STREAM } from './core/api/measurement-stream';
import { API_TIMEOUT_MS, API_URL } from './core/config/api-url';
import { routes } from './app.routes';

describe('application routes', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(withInterceptors([apiErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_URL, useValue: 'http://api.test/api' },
        { provide: API_TIMEOUT_MS, useValue: 1000 },
        { provide: MEASUREMENT_STREAM, useValue: { listen: () => EMPTY } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const pending = http.match(() => true);
      if (pending.length === 0) {
        break;
      }
      for (const request of pending) {
        request.flush([]);
      }
    }
    http.verify();
  });

  it('shows the shell and the measurements view', async () => {
    const harness = await RouterTestingHarness.create('/pomiary');
    await flushMeasurements(harness, http);
    const page = harness.fixture.nativeElement as HTMLElement;

    expect(page.querySelector('h1')?.textContent).toContain('Pomiary');
    expect(page.textContent).toContain('Brak pomiarów do wyświetlenia.');
    expect(page.textContent).toContain('Niezalogowano');
    expect(page.querySelector('footer')?.textContent).toContain('Atlantyda');
    const current = page.querySelector('.nav__link.is-active');
    expect(current?.textContent).toContain('Pomiary');
    expect(current?.getAttribute('aria-current')).toBe('page');
  });

  it('opens series and administration as temporary views', async () => {
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/serie');
    expect(pageHeading(harness)).toContain('Serie pomiarowe');
    expect(pageText(harness)).toContain('nie są jeszcze pokazane');

    await harness.navigateByUrl('/admin');
    expect(pageHeading(harness)).toContain('Panel administratora');
    expect(pageText(harness)).toContain('nie jest jeszcze dostępny');
  });

  it('redirects the root and unknown paths to measurements', async () => {
    const harness = await RouterTestingHarness.create();
    const router = TestBed.inject(Router);

    await harness.navigateByUrl('/');
    expect(router.url).toBe('/pomiary');

    await harness.navigateByUrl('/nie-ma-takiej-trasy');
    expect(router.url).toBe('/pomiary');
    expect(pageHeading(harness)).toContain('Pomiary');
  });
});

function pageHeading(harness: RouterTestingHarness): string {
  return (harness.fixture.nativeElement as HTMLElement).querySelector('h1')?.textContent ?? '';
}

function pageText(harness: RouterTestingHarness): string {
  return (harness.fixture.nativeElement as HTMLElement).textContent ?? '';
}

async function flushMeasurements(
  harness: RouterTestingHarness,
  http: HttpTestingController,
): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await harness.fixture.whenStable();
    const pending = http.match(() => true);
    if (pending.length === 0) {
      break;
    }
    for (const request of pending) {
      request.flush([]);
    }
    harness.fixture.detectChanges();
  }
  await harness.fixture.whenStable();
}
