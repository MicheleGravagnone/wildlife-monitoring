import { flushSync } from 'react-dom';

/**
 * View Transitions helper.
 *
 * The browser snapshots the page, runs `update`, waits until `ready()` says
 * the new state is on screen, then animates between the two snapshots. That
 * lets one element (anything with the same `view-transition-name` before and
 * after) fly from its old box to its new one: a Journal photo growing into the
 * drawer, for example. Page-level slides are styled in global.css under
 * `::view-transition-*`.
 *
 * Falls back to a plain update when the API is missing or the person asked
 * for reduced motion.
 */

let morphing = false;

/** True while a transition is building its new state (components can skip
 * their own entrance animation so the two don't fight). */
export function isMorphing(): boolean {
  return morphing;
}

export function canTransition(): boolean {
  return (
    typeof document !== 'undefined' &&
    'startViewTransition' in document &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function withViewTransition(
  update: () => void,
  {
    kind = 'none',
    ready,
    maxWaitMs = 450,
    onDone,
  }: {
    /** Written to <html data-vt="…"> so CSS can pick the page animation. */
    kind?: string;
    /** Resolve once the new state is rendered (polled every 16 ms). */
    ready?: () => boolean;
    maxWaitMs?: number;
    /** Runs after the animation (or right away without one). */
    onDone?: () => void;
  } = {},
): void {
  if (!canTransition()) {
    update();
    onDone?.();
    return;
  }
  const root = document.documentElement;
  root.dataset.vt = kind;
  const t = document.startViewTransition(async () => {
    morphing = true;
    flushSync(update);
    if (ready) {
      const start = performance.now();
      while (!ready() && performance.now() - start < maxWaitMs) {
        // Not rAF: rendering is paused while the browser waits for us.
        await new Promise((r) => setTimeout(r, 16));
      }
    }
    morphing = false;
  });
  void t.finished.finally(() => {
    morphing = false;
    if (root.dataset.vt === kind) delete root.dataset.vt;
    onDone?.();
  });
}

/** Name shared by the photo that morphs between a list and the detail view. */
export const FOCUS_NAME = 'wm-focus';
