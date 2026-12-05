/**
 * The walk through the woodland (Walk.tsx): who stands where, how the camera
 * moves as the page scrolls, and how a place in the wood lands on screen.
 * Pure maths, shared by the renderer and by the captions laid over it.
 *
 * Screen units are fractions of the view's height, measured from its centre,
 * y upwards. The camera looks along z; something at distance d appears at
 * 1/d of its size.
 */

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export interface Walker {
  key: string;
  /** Pixel size of the cut-out (public/assets/cut-<key>-<look>.webp). */
  w: number;
  h: number;
  /** Real height of what the cut-out shows, so sizes stay true. */
  cm: number;
  stop: number;
  side: -1 | 1;
}

export const CAST: Walker[] = [
  { key: 'fox', w: 526, h: 323, cm: 61, stop: 0, side: -1 },
  { key: 'marten', w: 554, h: 426, cm: 40, stop: 0, side: 1 },
  { key: 'deer', w: 664, h: 866, cm: 117, stop: 1, side: -1 },
  { key: 'hare', w: 391, h: 315, cm: 42, stop: 1, side: 1 },
  { key: 'boar', w: 463, h: 366, cm: 90, stop: 2, side: -1 },
  { key: 'badger', w: 648, h: 297, cm: 38, stop: 2, side: 1 },
  { key: 'squirrel', w: 678, h: 494, cm: 27, stop: 3, side: -1 },
  { key: 'hedgehog', w: 466, h: 346, cm: 22, stop: 3, side: 1 },
];

export interface Stop {
  /** Scroll progress at which the camera is here. */
  at: number;
  /** Where this pair stands, and how far the camera stops short of them. */
  z: number;
  focus: number;
  /** Eye height: the camera crouches for the two smallest. */
  eye: number;
}

export const STOPS: Stop[] = [
  { at: 0.27, z: 1.6, focus: 1.45, eye: 0.55 },
  { at: 0.49, z: 3.35, focus: 1.75, eye: 0.56 },
  { at: 0.71, z: 5.1, focus: 1.62, eye: 0.54 },
  { at: 0.93, z: 6.45, focus: 1.08, eye: 0.39 },
];

const HORIZON = -0.04;
const START_Z = -0.75;
const PER_CM = 0.0068;

export interface View {
  /** Camera position along the walk, focus distance, eye height. */
  z: number;
  focus: number;
  eye: number;
}

/** The camera at scroll progress p. Below 0 is the approach from the hero. */
export function viewAt(p: number): View {
  const first = STOPS[0];
  const last = STOPS[STOPS.length - 1];
  const keys = [
    { at: 0, z: START_Z, focus: 2.2, eye: first.eye },
    ...STOPS.map((s) => ({ ...s, z: s.z - s.focus })),
    { at: 1, z: last.z - last.focus + 0.1, focus: last.focus, eye: last.eye },
  ];
  if (p <= 0) return { z: START_Z + p * 0.7, focus: 2.2, eye: first.eye };
  let i = 0;
  while (i < keys.length - 2 && p > keys[i + 1].at) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const t = clamp((p - a.at) / (b.at - a.at));
  // Slows at each stop without ever quite standing still.
  const e = 0.82 * smooth(0.06, 0.94, t) + 0.18 * t;
  const mix = (x: number, y: number) => x + (y - x) * e;
  return {
    z: mix(a.z, b.z),
    focus: mix(a.focus, b.focus),
    eye: mix(a.eye, b.eye),
  };
}

export interface Placed {
  /** Distance ahead of the camera. */
  d: number;
  /** Centre of the feet, and size, in screen units. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** 0 when behind the lens or lost in the distance. */
  alpha: number;
}

/** Where one animal appears, for a view and a screen of this aspect. */
export function place(who: Walker, view: View, aspect: number): Placed {
  const stop = STOPS[who.stop];
  const narrow = aspect < 0.9;
  // On a tall screen the pair cannot stand side by side at full size: they
  // are smaller, closer to the middle, and the second a step further back.
  const size = clamp(aspect / 1.35, 0.5, 1);
  const spread = Math.min(0.5, (aspect / 2) * 0.52);
  const z = stop.z + (narrow && who.side > 0 ? 0.42 : 0);
  const d = z - view.z;
  const k = 1 / Math.max(d, 0.05);
  const height = who.cm * PER_CM * size * k;
  return {
    d,
    x: who.side * spread * stop.focus * k,
    y: HORIZON - view.eye * k,
    width: height * (who.w / who.h),
    height,
    alpha: smooth(0.42, 0.85, d) * (1 - smooth(4.6, 6.2, d)),
  };
}

/** How present a stop's captions are at progress p. The last one stays. */
export function captionAt(stop: number, p: number): number {
  const { at } = STOPS[stop];
  const out =
    stop === STOPS.length - 1 ? 1 : 1 - smooth(at + 0.065, at + 0.11, p);
  return smooth(at - 0.1, at - 0.045, p) * out;
}
