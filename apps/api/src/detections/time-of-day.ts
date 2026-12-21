import { getTimes } from 'suncalc';

/** The single source for the values: the type and the query validation derive from it */
export const timeOfDayValues = ['dawn', 'day', 'dusk', 'night'] as const;
export type TimeOfDay = (typeof timeOfDayValues)[number];

/** Every park is in Łódź, so one position serves all detections */
const LODZ = { latitude: 51.7592, longitude: 19.456 };
const HOUR_MS = 3_600_000;

/** Sunrise and sunset in Łódź on the date of `at`, in epoch milliseconds */
export function sunTimes(at: Date): { sunrise: number; sunset: number } {
  // suncalc picks the solar day from the given instant, so ask near solar noon for a consistent day
  const noon = new Date(at);
  noon.setUTCHours(11, 0, 0, 0);
  const { sunrise, sunset } = getTimes(noon, LODZ.latitude, LODZ.longitude);
  // null only during polar day or night, which Łódź does not have
  return { sunrise: sunrise!.getTime(), sunset: sunset!.getTime() };
}

/** Dawn and dusk reach one hour either side of sunrise and sunset */
export function timeOfDay(at: Date): TimeOfDay {
  const time = at.getTime();
  const { sunrise, sunset } = sunTimes(at);
  if (Math.abs(time - sunrise) <= HOUR_MS) return 'dawn';
  if (Math.abs(time - sunset) <= HOUR_MS) return 'dusk';
  return time > sunrise && time < sunset ? 'day' : 'night';
}

export type TimeRange = { gte: Date; lt: Date };

const DAY_MS = 24 * HOUR_MS;

/**
 * The instants in [from, to) whose `timeOfDay` is one of `values`, as
 * half-open ranges. `timeOfDay` is not a column, so a filter on it becomes a
 * set of `capturedAt` ranges instead. Each UTC day splits into five pieces,
 * following the rules of `timeOfDay` exactly:
 *   night | dawn | day | dusk | night
 * The `+ 1` turns the inclusive end of dawn and dusk into an exclusive one
 */
export function timeOfDayRanges(
  values: readonly TimeOfDay[],
  from: Date,
  to: Date,
): TimeRange[] {
  const ranges: TimeRange[] = [];
  const add = (value: TimeOfDay, start: number, end: number) => {
    if (values.includes(value) && start < end) {
      ranges.push({ gte: new Date(start), lt: new Date(end) });
    }
  };

  // `sunTimes` reads the UTC day of its argument, so the pieces follow UTC days
  const firstDay = Math.floor(from.getTime() / DAY_MS) * DAY_MS;
  for (let dayStart = firstDay; dayStart < to.getTime(); dayStart += DAY_MS) {
    const { sunrise, sunset } = sunTimes(new Date(dayStart));
    const dayEnd = dayStart + DAY_MS;
    add('night', dayStart, sunrise - HOUR_MS);
    add('dawn', sunrise - HOUR_MS, sunrise + HOUR_MS + 1);
    add('day', sunrise + HOUR_MS + 1, sunset - HOUR_MS);
    add('dusk', sunset - HOUR_MS, sunset + HOUR_MS + 1);
    add('night', sunset + HOUR_MS + 1, dayEnd);
  }
  return ranges;
}
