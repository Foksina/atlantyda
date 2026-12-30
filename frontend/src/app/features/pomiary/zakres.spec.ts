import { measurementVisible, parseLocalInput, queryForRange, seriesQuery, slideMs } from './zakres';

describe('measurement range', () => {
  it('builds a sliding window and a custom closed range', () => {
    const now = Date.parse('2026-11-01T12:00:00Z');
    const sliding = queryForRange(
      { preset: '30m', fromLocal: '', toLocal: '' },
      ['4', '5'],
      [4, 5],
      now,
    );
    const custom = queryForRange(
      { preset: 'custom', fromLocal: '2026-11-01T10:00', toLocal: '2026-11-01T11:00' },
      ['4'],
      [4, 5],
      now,
    );

    expect(slideMs('30m')).toBe(30 * 60 * 1000);
    expect(sliding.error).toBeNull();
    expect(sliding.query.from).toBe('2026-11-01T11:30:00.000Z');
    expect(sliding.query.series).toBeUndefined();
    expect(custom.query.series).toBe('4');
    expect(custom.query.from).toBe(
      new Date(parseLocalInput('2026-11-01T10:00') ?? 0).toISOString(),
    );
    expect(custom.query.to).toBe(new Date(parseLocalInput('2026-11-01T11:00') ?? 0).toISOString());
  });

  it('rejects an inverted custom range', () => {
    const result = queryForRange(
      { preset: 'custom', fromLocal: '2026-11-01T12:00', toLocal: '2026-11-01T11:00' },
      ['4'],
      [4],
      Date.now(),
    );

    expect(result.error).toContain('Początek zakresu');
  });

  it('keeps a measurement inside the selected series and time window', () => {
    const measurement = {
      id: 1,
      seriesId: 4,
      value: 12,
      timestamp: '2026-11-01T11:45:00Z',
    };

    expect(seriesQuery(['4'], [4, 5])).toBe('4');
    expect(parseLocalInput('')).toBeNull();
    expect(
      measurementVisible(
        measurement,
        { series: '4' },
        30 * 60 * 1000,
        Date.parse('2026-11-01T12:00:00Z'),
      ),
    ).toBe(true);
    expect(
      measurementVisible(
        measurement,
        { series: '5' },
        30 * 60 * 1000,
        Date.parse('2026-11-01T12:00:00Z'),
      ),
    ).toBe(false);
    expect(
      measurementVisible(measurement, {}, 30 * 60 * 1000, Date.parse('2026-11-01T12:20:00Z')),
    ).toBe(false);
  });
});
