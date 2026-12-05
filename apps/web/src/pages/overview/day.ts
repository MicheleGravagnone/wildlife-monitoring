/**
 * "A day over the map": after the flight lands, the city stays on screen and
 * the scroll runs one day over it. These are its sums; DayClock.tsx draws it.
 *
 * `s` is how many screens the page has scrolled past the landing.
 */
import { getPosition } from 'suncalc';
import { LODZ } from '../../lib/sun';
import { daylightAt, type Daylight } from '../../lib/timeTheme';
import { smooth } from './flight';

/** Screens of scroll the day adds to the end of the map's track. */
export const TAIL = 1.85;

/** The landed map holds this long as itself, then hands over to the day; the
 * hours start to run as the handover ends. */
const HANDOVER_FROM = 0.25;
const HANDOVER = 0.85;
const SWEEP_FROM = 0.75;
const SWEEP_FOR = 1;

/** How far the day has taken over the screen from the map's own panels, how
 * far through its hours it is (0..1), and the time it shows. The day starts
 * at the present hour (`first`), so the light does not jump, and runs once
 * round: `hour` may pass 24. */
export function dayAt(
  s: number,
  first: number,
): { ui: number; run: number; hour: number } {
  const run = Math.min(1, Math.max(0, (s - SWEEP_FROM) / SWEEP_FOR));
  return {
    ui: smooth(HANDOVER_FROM, HANDOVER, s),
    run,
    hour: first + 23 * run,
  };
}

/** Where along that day (0 at its first hour, 1 at its last) an hour sits. */
export const alongDay = (hour: number, first: number) =>
  ((hour - first + 24) % 24) / 23;

/** The scroll, in screens past the landing, that shows an hour. */
export const scrollFor = (hour: number, first: number) =>
  SWEEP_FROM + alongDay(hour, first) * SWEEP_FOR;

const at = (hour: number, now: number) => {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime() + hour * 3_600_000;
};

/** How dark it is over Łódź at an hour of today, 0 (day) to 1 (night): the
 * city's lights come up as the real sun goes down. */
export function darkAt(hour: number, now: number): number {
  const deg = getPosition(
    new Date(at(hour % 24, now)),
    LODZ.lat,
    LODZ.lon,
  ).altitude;
  return 1 - smooth(-7, 5, deg);
}

const LOOK_DARK = { day: 0, dawn: 0.5, dusk: 0.65, night: 1 };

/** The same, for the page's current light. */
export const darkOf = (d: Daylight) =>
  LOOK_DARK[d.from] + (LOOK_DARK[d.to] - LOOK_DARK[d.from]) * d.t;

/** The page's light at an hour of today, from the real sun over Łódź. In
 * quarter steps: every change repaints the map. */
export function lightAt(hour: number, now: number): Daylight {
  const d = daylightAt(at(hour % 24, now));
  const t = Math.round(d.t * 4) / 4;
  if (d.from === d.to || t === 0) return { from: d.from, to: d.from, t: 0 };
  if (t === 1) return { from: d.to, to: d.to, t: 0 };
  return { from: d.from, to: d.to, t };
}

/** A park's glow at a moment between two hourly counts, 0..1 of the busiest
 * park-hour. Lifted a little, so a quiet park still shows. */
export function glowAt(counts: number[], hour: number, max: number): number {
  const a = Math.floor(hour) % 24;
  const t = hour - Math.floor(hour);
  const n = counts[a] * (1 - t) + counts[(a + 1) % 24] * t;
  return max > 0 ? Math.pow(n / max, 0.7) : 0;
}
