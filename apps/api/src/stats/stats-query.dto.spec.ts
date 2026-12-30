import {
  dailyQuerySchema,
  hourlyQuerySchema,
  summaryQuerySchema,
} from './stats-query.dto.js';

describe('statistics query validation', () => {
  it('applies the defaults and wraps a single species', () => {
    expect(dailyQuerySchema.parse({ species: 'Red fox' })).toStrictEqual({
      days: 30,
      species: ['Red fox'],
      tz: 'Europe/Warsaw',
    });
  });

  it.each(['Mars/Olympus', '+01:00', ''])('rejects the time zone %j', (tz) => {
    expect(hourlyQuerySchema.safeParse({ tz }).success).toBe(false);
  });

  it.each([{ days: '0' }, { days: '91' }, { days: '1.5' }])(
    'rejects %j',
    (query) => {
      expect(dailyQuerySchema.safeParse(query).success).toBe(false);
    },
  );

  it('rejects an empty range and unknown parameters', () => {
    const instant = '2026-11-01T00:00:00Z';
    expect(
      summaryQuerySchema.safeParse({ from: instant, to: instant }).success,
    ).toBe(false);
    expect(summaryQuerySchema.safeParse({ parkName: 'A' }).success).toBe(false);
  });
});
