/**
 * The landing's held sequences (the camera, the flight, the day) follow the
 * scroll both ways while the reader is part-way through them. Once the reader
 * has seen the whole sequence through (the day set), scrolling back up never
 * winds it backwards, and each section keeps the screen for a while on the way:
 *
 *  1. Turning back, the frame on screen is held still for a stretch (HOLD),
 *     whatever it is: the day's dial, say.
 *  2. Then the stretch of track already travelled is cut away, and the
 *     section behind stands still for a while (DWELL) before it scrolls off.
 *     Turning back from the day, that section is the map itself.
 *  3. Above it the camera rests on its screen, held for the same while.
 *
 * What is still ahead plays as before, and once the reader is back at the top
 * the whole track is restored, unseen.
 *
 * The state is kept on the track element itself (`data-cut`, `data-dwell`,
 * `data-held`, in pixels), and everything that reads the scroll goes through
 * `travelled`.
 */
import { useEffect, type RefObject } from 'react';
import { LEAD } from './cameraRig';

/** Screens of scrolling the map's flight takes, after the camera's. */
const FLIGHT = 1.5;
/** Where the flight has landed: the map as itself, panels and all. */
const LANDED = LEAD + FLIGHT;
/** Screens of upward scroll the frame turned back on is held. */
const HOLD = 0.7;
/** Screens each section behind it then stands still. */
const DWELL = 0.8;

const read = (el: HTMLElement, key: 'cut' | 'dwell') =>
  Number(el.dataset[key] ?? 0);

function setCut(track: HTMLElement, cut: number, dwell: number) {
  track.dataset.cut = String(cut);
  track.dataset.dwell = String(dwell);
  // What the layout sees: the track is shorter by the cut, longer again by
  // the stretch it stands still.
  track.style.setProperty('--cut', `${cut - dwell}px`);
  delete track.dataset.held;
}

/** How far into the whole sequence the track is, in pixels: negative while it
 * is still arriving. It never falls back below a cut, or below the frame that
 * is being held. */
export function travelled(track: HTMLElement): number {
  const { top } = track.getBoundingClientRect();
  const cut = read(track, 'cut');
  const now = cut ? cut + Math.max(0, -top - read(track, 'dwell')) : -top;
  const held = track.dataset.held;
  return held === undefined ? now : Math.max(now, Number(held));
}

/** The whole sequence's length, cut or not. */
export const wholeHeight = (track: HTMLElement) =>
  track.getBoundingClientRect().height +
  read(track, 'cut') -
  read(track, 'dwell');

/** A scroll the page itself asked for, which must not count as turning back. */
let asked: { to: number; until: number } | null = null;

/** Scrolls to a point of the sequence, even one that has been cut away. */
export function scrollToTravel(
  track: HTMLElement,
  px: number,
  smoothly: boolean,
) {
  delete track.dataset.held;
  const cut = read(track, 'cut');
  const dwell = read(track, 'dwell');
  const behind = px < cut;
  if (behind) setCut(track, Math.max(0, px), dwell);
  const to =
    window.scrollY +
    track.getBoundingClientRect().top +
    (cut ? dwell + Math.max(0, px - cut) : px);
  const glide = smoothly && !behind;
  asked = { to, until: performance.now() + (glide ? 1500 : 400) };
  window.scrollTo({ top: to, behavior: glide ? 'smooth' : 'instant' });
  // The frame may change though the page has not moved.
  if (behind) window.dispatchEvent(new Event('scroll'));
}

export function useRewind({
  track,
  live,
  rest,
  camera,
  onRest,
  off,
}: {
  track: RefObject<HTMLElement | null>;
  /** Where the camera sits while it plays, inside the held view. */
  live: RefObject<HTMLElement | null>;
  /** Where it rests as a screen of its own above the track, once cut away. */
  rest: RefObject<HTMLElement | null>;
  /** The camera's own element, moved between the two without remounting. */
  camera: HTMLElement;
  /** Called as the camera takes its place above the track. */
  onRest?: () => void;
  off: boolean;
}) {
  useEffect(() => {
    const el = track.current;
    const above = rest.current;
    const inside = live.current;
    if (!el || !above || !inside || off) return;
    /** The furthest down since the reader last went that way. */
    let peak = window.scrollY;
    const restore = () => {
      setCut(el, 0, 0);
      inside.appendChild(camera);
    };

    const onScroll = () => {
      const y = window.scrollY;
      const vh = window.innerHeight;
      if (asked) {
        peak = y;
        if (Math.abs(y - asked.to) < 2 || performance.now() > asked.until)
          asked = null;
        return;
      }
      const cut = read(el, 'cut');
      // Nothing of the sequence on screen: put it all back for next time.
      const first = above.firstChild ? above : el;
      if (
        (cut || el.dataset.held !== undefined) &&
        first.getBoundingClientRect().top >= vh - 2
      ) {
        restore();
        peak = y;
        return;
      }
      if (y >= peak) {
        peak = y;
        delete el.dataset.held;
        return;
      }
      const r = el.getBoundingClientRect();
      // Still below the held view (the footer on screen): nothing has begun
      // to wind back yet.
      if (r.bottom < vh - 1) return;
      /** Where in the track the furthest frame was, and how far above it the
       * page has come. */
      const from = Math.min(peak - y - r.top, r.height - vh);
      const up = from + r.top;
      const dwell = read(el, 'dwell');
      // Nothing has played there: above the track, or in a still stretch.
      if (from <= (cut ? dwell + 1 : 1)) {
        delete el.dataset.held;
        return;
      }
      const furthest = cut ? cut + from - dwell : from;
      // Turning back from the middle of the sequence, it simply plays in
      // reverse with the scroll. Only a reader who has seen it through to the
      // end (the day set) is carried back over the finished sections.
      if (
        !cut &&
        el.dataset.held === undefined &&
        furthest < wholeHeight(el) - vh - 2
      )
        return;
      el.dataset.held = String(furthest);
      // Hold that frame while there is track left to hold it on.
      const hold = HOLD * vh;
      if (up < hold && r.top < -2) return;
      const keep = Math.min(Number(el.dataset.held), LANDED * vh);
      const still = DWELL * vh;
      setCut(el, keep, still);
      above.style.setProperty('--dwell', `${still}px`);
      if (keep >= LEAD * vh && !above.firstChild) {
        above.appendChild(camera);
        onRest?.();
      }
      // The section now behind starts its still stretch from its far end;
      // only the pixels scrolled past the hold move on into it.
      const past = Math.max(0, up - Math.min(hold, from));
      window.scrollBy({
        top: el.getBoundingClientRect().top - (past - still),
        behavior: 'instant',
      });
      peak = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      setCut(el, 0, 0);
    };
    // `onRest` is only read when the camera moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, live, rest, camera, off]);
}
