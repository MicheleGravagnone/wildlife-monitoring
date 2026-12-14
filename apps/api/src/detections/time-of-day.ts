import { getTimes } from 'suncalc';

export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night';

/** Every park is in Łódź, so one position serves all detections. */
const LODZ = { latitude: 51.7592, longitude: 19.456 };
const HOUR_MS = 3_600_000;

/** Sunrise and sunset in Łódź on the date of `at`, in epoch milliseconds. */
export function sunTimes(at: Date): { sunrise: number; sunset: number } {
  // suncalc picks the solar day from the instant given, so ask at about solar
  // noon to get the same day for every capture on that date.
  const noon = new Date(at);
  noon.setUTCHours(11, 0, 0, 0);
  const { sunrise, sunset } = getTimes(noon, LODZ.latitude, LODZ.longitude);
  // null only during polar day or night, which Łódź does not have.
  return { sunrise: sunrise!.getTime(), sunset: sunset!.getTime() };
}

/** Dawn and dusk reach one hour either side of sunrise and sunset. */
export function timeOfDay(at: Date): TimeOfDay {
  const time = at.getTime();
  const { sunrise, sunset } = sunTimes(at);
  if (Math.abs(time - sunrise) <= HOUR_MS) return 'dawn';
  if (Math.abs(time - sunset) <= HOUR_MS) return 'dusk';
  return time > sunrise && time < sunset ? 'day' : 'night';
}
