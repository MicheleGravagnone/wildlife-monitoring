import { sunTimes, timeOfDay, timeOfDayRanges } from './time-of-day.js';

const HOUR = 3_600_000;

const MINUTE_MS = 60_000;

describe('timeOfDay in Łódź', () => {
  const summer = new Date('2026-06-21T12:00:00.000Z');
  const winter = new Date('2026-12-21T12:00:00.000Z');

  // Łódź is UTC+2 in June and UTC+1 in December
  it.each([
    ['summer', summer, '2026-06-21T02:00', '2026-06-21T19:00'],
    ['winter', winter, '2026-12-21T06:30', '2026-12-21T14:30'],
  ])('finds the %s sun times', (_season, date, afterRise, afterSet) => {
    const { sunrise, sunset } = sunTimes(date);

    // Each event falls in the half hour that follows the given UTC time
    for (const [event, from] of [
      [sunrise, afterRise],
      [sunset, afterSet],
    ] as const) {
      const start = Date.parse(`${from}:00.000Z`);
      expect(event).toBeGreaterThan(start);
      expect(event).toBeLessThan(start + 30 * MINUTE_MS);
    }
  });

  it.each([
    ['03:00', 'dawn', 'night'],
    ['07:00', 'day', 'dawn'],
    ['15:00', 'day', 'dusk'],
    ['19:00', 'dusk', 'night'],
    ['12:00', 'day', 'day'],
    ['23:00', 'night', 'night'],
  ])('shifts with the seasons: %s UTC', (clock, inSummer, inWinter) => {
    expect(timeOfDay(new Date(`2026-06-21T${clock}:00.000Z`))).toBe(inSummer);
    expect(timeOfDay(new Date(`2026-12-21T${clock}:00.000Z`))).toBe(inWinter);
  });

  it.each([
    ['sunrise', 'dawn', 'night', 'day'],
    ['sunset', 'dusk', 'day', 'night'],
  ] as const)(
    'spans one hour either side of %s',
    (event, period, before, after) => {
      const at = sunTimes(winter)[event];
      const offset = (minutes: number) =>
        timeOfDay(new Date(at + minutes * MINUTE_MS));

      expect(offset(-61)).toBe(before);
      expect(offset(-60)).toBe(period);
      expect(offset(60)).toBe(period);
      expect(offset(61)).toBe(after);
    },
  );
});

describe('timeOfDayRanges', () => {
  const inRanges = (ranges: { gte: Date; lt: Date }[], at: Date) =>
    ranges.some((r) => at >= r.gte && at < r.lt);

  // The ranges are a second statement of the rules in `timeOfDay`, so check they agree
  it('selects exactly the instants that timeOfDay classifies the same way', () => {
    const from = new Date('2026-03-20T00:00:00.000Z');
    const to = new Date('2026-12-22T00:00:00.000Z');
    const ranges = {
      dawn: timeOfDayRanges(['dawn'], from, to),
      day: timeOfDayRanges(['day'], from, to),
      dusk: timeOfDayRanges(['dusk'], from, to),
      night: timeOfDayRanges(['night'], from, to),
    };

    for (let t = from.getTime(); t < to.getTime(); t += 53 * MINUTE_MS) {
      const at = new Date(t);
      const actual = timeOfDay(at);
      for (const [name, r] of Object.entries(ranges)) {
        expect(inRanges(r, at)).toBe(name === actual);
      }
    }
  }, 20_000);

  it('agrees on the exact edges around sunrise and sunset', () => {
    const { sunrise, sunset } = sunTimes(new Date('2026-06-21T12:00:00.000Z'));
    const from = new Date('2026-06-21T00:00:00.000Z');
    const to = new Date('2026-06-22T00:00:00.000Z');
    const all = (['dawn', 'day', 'dusk', 'night'] as const).map(
      (name) => [name, timeOfDayRanges([name], from, to)] as const,
    );

    for (const edge of [sunrise, sunset]) {
      for (const offset of [-1, 0, 1]) {
        for (const base of [-HOUR, 0, HOUR]) {
          const at = new Date(edge + base + offset);
          for (const [name, r] of all) {
            expect(inRanges(r, at)).toBe(name === timeOfDay(at));
          }
        }
      }
    }
  });

  it('returns nothing for an empty selection or an empty window', () => {
    const day = new Date('2026-06-21T00:00:00.000Z');
    expect(timeOfDayRanges([], day, new Date('2026-06-22T00:00:00Z'))).toEqual(
      [],
    );
    expect(timeOfDayRanges(['day'], day, day)).toEqual([]);
  });
});
