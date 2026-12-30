import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { API_URL } from '../config/api-url';
import { MEASUREMENT_STREAM, streamUrl } from './measurement-stream';

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private readonly listeners = new Map<string, (event: { data: string }) => void>();

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: { data: string }) => void): void {
    this.listeners.set(type, listener);
  }

  close(): void {
    this.closed = true;
  }

  open(): void {
    this.onopen?.();
  }

  fail(): void {
    this.onerror?.();
  }

  emit(data: string): void {
    this.listeners.get('measurement')?.({ data });
  }
}

describe('streamUrl', () => {
  it('builds the public measurements stream address', () => {
    expect(streamUrl('http://api.test/api', {})).toBe('http://api.test/api/measurements/stream');
    expect(streamUrl('http://api.test/api/', { series: '4,5' })).toBe(
      'http://api.test/api/measurements/stream?series=4%2C5',
    );
  });
});

describe('MEASUREMENT_STREAM', () => {
  beforeEach(() => {
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    TestBed.configureTestingModule({
      providers: [{ provide: API_URL, useValue: 'http://api.test/api' }],
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses a measurement and closes when the stream never opens', () => {
    const received: unknown[] = [];
    let completed = false;
    const subscription = TestBed.inject(MEASUREMENT_STREAM)
      .listen({})
      .subscribe({
        next: (item) => received.push(item),
        complete: () => {
          completed = true;
        },
      });
    const source = FakeEventSource.instances[0];

    source?.emit(
      JSON.stringify({ id: 1, seriesId: 4, value: 12.5, timestamp: '2026-11-01T12:00:00Z' }),
    );
    source?.emit('nie-json');
    source?.fail();

    expect(received).toEqual([
      { id: 1, seriesId: 4, value: 12.5, timestamp: '2026-11-01T12:00:00Z' },
    ]);
    expect(completed).toBe(true);
    expect(source?.closed).toBe(true);
    subscription.unsubscribe();
  });

  it('leaves an opened stream to reconnect on its own', () => {
    let completed = false;
    const subscription = TestBed.inject(MEASUREMENT_STREAM)
      .listen({ series: '4' })
      .subscribe({
        complete: () => {
          completed = true;
        },
      });
    const source = FakeEventSource.instances[0];

    source?.open();
    source?.fail();

    expect(source?.url).toBe('http://api.test/api/measurements/stream?series=4');
    expect(completed).toBe(false);
    expect(source?.closed).toBe(false);
    subscription.unsubscribe();
    expect(source?.closed).toBe(true);
  });
});
