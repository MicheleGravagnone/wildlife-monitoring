/**
 * The choreography of the trail camera that opens the map section, as pure
 * numbers. `s` is how far the section has scrolled, in screens: negative
 * while it is still arriving, 0 once its view sticks.
 */

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Screens of held scrolling the camera takes before the map flight starts. */
export const LEAD = 1.3;

/** The scroll position (in screens) where the screen faces the reader. */
export const FACING = 0.44;

/** Moving from the first instant, settling gently at the end. */
const easeOut = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * (2 - t);
};

/**
 * How far (in screens) to shift the camera from where the page has scrolled
 * its view, while that view is still arriving. The page would carry it up at
 * a steady pace and stop dead when the view sticks; this brings it in ahead
 * of the page and lets it glide to rest instead.
 */
export const arrivalShift = (s: number) => (s > -1 && s < 0 ? s * s + s : 0);

/** Until here the camera shows its lens to the reader. */
export const TURN_FROM = -0.4;

export interface Pose {
  /** 0 = still below the view, 1 = up and centred. */
  rise: number;
  /** Turn about the upright axis: 0 shows the lens, π the screen. */
  yaw: number;
  /** 0 = the whole camera, 1 = up close on its back screen. */
  zoom: number;
  /** How usable the screen is: its picture and buttons are laid over it. */
  live: number;
  /** 0 = in front of the reader, 1 = gone back into the woods of the map. */
  away: number;
}

export function poseAt(s: number): Pose {
  // It comes into view lens first, and only once it is well on screen does
  // it start round, easing into the turn and out into the close-up.
  const turn = smooth(TURN_FROM, 0.32, s);
  return {
    rise: easeOut(-1.0, 0.1, s),
    // One turn, from the lens round to the screen.
    yaw: Math.PI * turn,
    zoom: smooth(-0.15, 0.32, s) * (1 - smooth(0.68, 0.98, s)),
    live: smooth(0.32, 0.4, s) * (1 - smooth(0.6, 0.67, s)),
    away: smooth(0.76, LEAD, s),
  };
}
