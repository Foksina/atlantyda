import { InjectionToken, inject } from '@angular/core';
import { EMPTY, Observable } from 'rxjs';

import type { Measurement, MeasurementQuery } from '../../models/measurement';
import { API_URL } from '../config/api-url';
import { parseMeasurement } from './parse-measurement';
import { joinApiUrl } from './api-path';

export interface MeasurementStream {
  listen(query: MeasurementQuery): Observable<Measurement>;
}

export const MEASUREMENT_STREAM = new InjectionToken<MeasurementStream>('MEASUREMENT_STREAM', {
  factory: () => new BrowserMeasurementStream(inject(API_URL)),
});

class BrowserMeasurementStream implements MeasurementStream {
  constructor(private readonly apiUrl: string) {}

  listen(query: MeasurementQuery): Observable<Measurement> {
    if (typeof EventSource === 'undefined') {
      return EMPTY;
    }
    return new Observable((subscriber) => {
      const source = new EventSource(streamUrl(this.apiUrl, query));
      let opened = false;
      source.onopen = () => {
        opened = true;
      };
      source.addEventListener('measurement', (event) => {
        const message = event as MessageEvent<string>;
        try {
          subscriber.next(parseMeasurement(JSON.parse(message.data)));
        } catch {
          // Uszkodzone zdarzenie nie przerywa strumienia.
        }
      });
      source.onerror = () => {
        if (!opened) {
          source.close();
          subscriber.complete();
        }
      };
      return () => source.close();
    });
  }
}

export function streamUrl(apiUrl: string, query: MeasurementQuery): string {
  const url = new URL(joinApiUrl(apiUrl, 'measurements/stream'));
  if (query.series !== undefined) {
    url.searchParams.set('series', query.series);
  }
  return url.toString();
}
