import { useEffect, useSyncExternalStore } from 'react';
import { useNow } from './hooks';
import { getPosition, getTimes } from 'suncalc';
import type { TimeOfDay } from '../api/types';
import { LODZ } from './sun';

/**
 * A gradual daylight cycle for the whole site.
 *
 * Instead of four hard buckets, the sun's height over Łódź says where we are
 * between two neighbouring "looks" (night, dawn, day, dusk) and how far
 * along: `{ from: 'night', to: 'dawn', t: 0.4 }` means 40% of the way from the
 * night photo and palette to the dawn ones. The hero stacks the two photos
 * and the page palette is mixed in the same proportion, refreshed every
 * minute, so the page drifts with the real light.
 *
 * Previews: `?look=dusk` pins one look, `?hour=17.5` pretends it is 17:30 today.
 * The preview sticks for the rest of the visit, so you can browse every page
 * in it.
 */
export interface Daylight {
  from: TimeOfDay;
  to: TimeOfDay;
  /** 0 = all `from`, 1 = all `to`. */
  t: number;
}

export const PERIODS: TimeOfDay[] = ['dawn', 'day', 'dusk', 'night'];

// Sun heights (degrees) where the looks hand over. Full night below -12°
// (nautical dusk), the dawn/dusk look from -4° to 2°, full day above 10°;
// Łódź's winter sun only reaches ~15°, so day has to start low.
const NIGHT_END = -12;
const TWILIGHT_START = -4;
const TWILIGHT_END = 2;
const DAY_START = 10;

const ramp = (h: number, a: number, b: number) =>
  Math.min(1, Math.max(0, (h - a) / (b - a)));

/** Where the day is at time `now`, from the real sun over Łódź. */
export function daylightAt(now: number): Daylight {
  // suncalc 2.x reports the (refraction-corrected) altitude in degrees.
  const deg = getPosition(new Date(now), LODZ.lat, LODZ.lon).altitude;
  const noon = getTimes(new Date(now), LODZ.lat, LODZ.lon).solarNoon.getTime();
  const twilight: TimeOfDay = now < noon ? 'dawn' : 'dusk';
  if (deg <= NIGHT_END) return { from: 'night', to: 'night', t: 0 };
  if (deg < TWILIGHT_START)
    return {
      from: 'night',
      to: twilight,
      t: ramp(deg, NIGHT_END, TWILIGHT_START),
    };
  if (deg <= TWILIGHT_END) return { from: twilight, to: twilight, t: 0 };
  if (deg < DAY_START)
    return { from: twilight, to: 'day', t: ramp(deg, TWILIGHT_END, DAY_START) };
  return { from: 'day', to: 'day', t: 0 };
}

let preview: { tod?: TimeOfDay; hour?: number } | null = null;

function readPreview() {
  if (preview) return preview;
  const q = new URLSearchParams(window.location.search);
  const forced = q.get('look') as TimeOfDay | null;
  const hour = Number(q.get('hour'));
  preview = {
    tod: forced && PERIODS.includes(forced) ? forced : undefined,
    hour: q.has('hour') && Number.isFinite(hour) ? hour : undefined,
  };
  return preview;
}

/**
 * The site's daylight at `now`, honouring the ?look= and ?hour= previews.
 * (Not ?tod=: that is the Journal's time-of-day filter, and a shared filter
 * link must not relight the whole site.)
 */
export function siteDaylight(now: number): Daylight {
  const { tod, hour } = readPreview();
  if (tod) return { from: tod, to: tod, t: 0 };
  if (hour !== undefined) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return daylightAt(d.getTime() + hour * 3_600_000);
  }
  return daylightAt(now);
}

let borrowed: Daylight | null = null;
const borrowers = new Set<() => void>();
const watchBorrowed = (f: () => void) => {
  borrowers.add(f);
  return () => borrowers.delete(f);
};

/** Lights the whole site as another moment, while something is showing that
 * moment (the day that runs over the landing map). `null` hands it back. */
export function borrowDaylight(d: Daylight | null): void {
  if (
    d?.from === borrowed?.from &&
    d?.to === borrowed?.to &&
    d?.t === borrowed?.t
  )
    return;
  borrowed = d;
  borrowers.forEach((f) => f());
}

/** The current daylight, re-read every minute (or the borrowed one). */
export function useDaylight(): Daylight {
  const own = siteDaylight(useNow(60_000));
  return useSyncExternalStore(watchBorrowed, () => borrowed) ?? own;
}

/** The look that dominates right now (for anything that needs one label). */
export const dominant = (d: Daylight): TimeOfDay => (d.t < 0.5 ? d.from : d.to);

/** The hero aerial relit for each period (public/assets, see CREDITS.md). */
export const HERO_ART: Record<TimeOfDay, { forest: string; crowns: string }> = {
  dawn: {
    forest: '/assets/hero-forest-dawn.jpg',
    crowns: '/assets/hero-crowns-dawn.webp',
  },
  day: {
    forest: '/assets/hero-forest.jpg',
    crowns: '/assets/hero-crowns.webp',
  },
  dusk: {
    forest: '/assets/hero-forest-dusk.jpg',
    crowns: '/assets/hero-crowns-dusk.webp',
  },
  night: {
    forest: '/assets/hero-forest-night.jpg',
    crowns: '/assets/hero-crowns-night.webp',
  },
};

/**
 * One palette per look. Day matches the defaults in global.css (:root).
 * Components never hardcode these colours: they use the tokens, or
 * color-mix() on them, so every page follows the light.
 */
const PALETTES: Record<TimeOfDay, Record<string, string>> = {
  day: {
    bg: '#0b1711',
    panel: '#10221a',
    'panel-glass': 'rgba(16,34,26,0.86)',
    mint: '#bee3c9',
    frame: '#cde8d4',
    text: '#e7f0ea',
    muted: '#9fb5a8',
    label: '#cfe0d5',
    body: '#b9cbbf',
    hairline: 'rgba(190,227,201,0.18)',
    shade: '#060e0a',
    title: '#d7eedd',
    'title-hi': '#ddf1e2',
    'title-lo': '#a9d7b8',
    tint: 'rgba(0,0,0,0)',
  },
  dawn: {
    bg: '#16121a',
    panel: '#221b26',
    'panel-glass': 'rgba(34,27,38,0.86)',
    mint: '#f1c7bc',
    frame: '#f4dcd3',
    text: '#f3e9e6',
    muted: '#ab9a9f',
    label: '#ead6d2',
    body: '#cdbcbd',
    hairline: 'rgba(241,199,188,0.18)',
    shade: '#120c12',
    title: '#f6e2dc',
    'title-hi': '#fbebe5',
    'title-lo': '#e8b9ae',
    tint: 'rgba(241,199,188,0.4)',
  },
  dusk: {
    bg: '#1a110e',
    panel: '#281a14',
    'panel-glass': 'rgba(40,26,20,0.86)',
    mint: '#f3c28a',
    frame: '#f6dbb6',
    text: '#f5ebe1',
    muted: '#b29a84',
    label: '#ecd4bd',
    body: '#d2bda7',
    hairline: 'rgba(243,194,138,0.18)',
    shade: '#140a08',
    title: '#f8e3cc',
    'title-hi': '#fdebd4',
    'title-lo': '#eeb27a',
    tint: 'rgba(243,194,138,0.4)',
  },
  night: {
    bg: '#090e19',
    panel: '#111a2c',
    'panel-glass': 'rgba(17,26,44,0.86)',
    mint: '#b6cbf0',
    frame: '#c9d6f1',
    text: '#e6ecf6',
    muted: '#8d98ae',
    label: '#ccd5e6',
    body: '#b0bacb',
    hairline: 'rgba(182,203,240,0.18)',
    shade: '#050810',
    title: '#dbe5f7',
    'title-hi': '#e4ecfa',
    'title-lo': '#9fb7e3',
    tint: 'rgba(182,203,240,0.4)',
  },
};

type RGBA = [number, number, number, number];

export function rgba(c: string): RGBA {
  if (c.startsWith('#'))
    return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(1) as [
      number,
      number,
      number,
      number,
    ];
  const [r, g, b, a = 1] = c
    .slice(c.indexOf('(') + 1, -1)
    .split(',')
    .map(Number);
  return [r, g, b, a];
}

const DAY_RGBA: Record<string, RGBA> = Object.fromEntries(
  Object.entries(PALETTES.day).map(([k, v]) => [k, rgba(v)]),
);

function mix(a: string, b: string, t: number): string {
  const x = rgba(a);
  const y = rgba(b);
  const [r, g, bl, al] = x.map((v, i) => v + (y[i] - v) * t);
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(bl)}, ${al.toFixed(3)})`;
}

/** The blended palette as numbers, for code that cannot read CSS tokens
 * (MapLibre paints its maps on a canvas). */
export function paletteAt(d: Daylight): Record<string, RGBA> {
  const out: Record<string, RGBA> = {};
  for (const k of Object.keys(PALETTES.day))
    out[k] = rgba(mix(PALETTES[d.from][k], PALETTES[d.to][k], d.t));
  return out;
}

/**
 * Moves a colour picked for the day look into the current look: it keeps
 * its offset from the closest palette colour, so day is untouched and the
 * other looks shift it along with the rest of the page. Alpha is kept.
 */
export function retone(dayColor: string, pal: Record<string, RGBA>): string {
  const c = rgba(dayColor);
  const day = DAY_RGBA;
  let best = 'bg';
  let bestD = Infinity;
  for (const k of Object.keys(day)) {
    if (day[k][3] < 1) continue;
    const dist = day[k].slice(0, 3).reduce((s, v, i) => s + (v - c[i]) ** 2, 0);
    if (dist < bestD) [best, bestD] = [k, dist];
  }
  const ch = c
    .slice(0, 3)
    .map((v, i) =>
      Math.round(Math.min(255, Math.max(0, v + pal[best][i] - day[best][i]))),
    );
  return `rgba(${ch.join(', ')}, ${c[3]})`;
}

/**
 * Puts the blended palette on <html> as inline custom properties (they are
 * registered with @property in global.css, so each minute's small step fades
 * in). Mounted once, by the Layout.
 */
export function useDaylightPalette(d: Daylight): void {
  const { from, to, t } = d;
  useEffect(() => {
    const root = document.documentElement;
    const a = PALETTES[from];
    const b = PALETTES[to];
    for (const k of Object.keys(a))
      root.style.setProperty(`--${k}`, mix(a[k], b[k], t));
    root.dataset.tod = t < 0.5 ? from : to;
    paintBrowserChrome(mix(a.bg, b.bg, t));
  }, [from, to, t]);
  useEffect(
    () => () => {
      const root = document.documentElement;
      for (const k of Object.keys(PALETTES.day))
        root.style.removeProperty(`--${k}`);
      delete root.dataset.tod;
    },
    [],
  );
}

/** The tab icon's colour: a light leaf green in every look, so it reads
 * as Trop on any browser tab bar (the night blue read as purple there). */
export const FAVICON_GREEN = '#d4eedb';
let faviconDone = false;

/**
 * The parts of the browser outside the page: the phone's address bar
 * (theme-color) follows the page background; the tab icon is painted once
 * in FAVICON_GREEN. The icon is single-colour line art, so filling its shape
 * keeps the drawing. public/theme-init.js does the same before the app loads.
 */
function paintBrowserChrome(bg: string): void {
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', bg);
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link || faviconDone || link.href.startsWith('data:')) return;
  faviconDone = true;
  const img = new Image();
  img.onload = () => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, 64, 64);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = FAVICON_GREEN;
    ctx.fillRect(0, 0, 64, 64);
    link.href = cv.toDataURL('image/png');
  };
  img.src = '/assets/favicon.png';
}
