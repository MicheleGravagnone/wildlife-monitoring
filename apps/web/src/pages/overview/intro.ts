/**
 * The hero draws itself in as the page loads. Heavy work for further down (the
 * map, the camera model) waits until that is over, so it cannot make the
 * drawing stutter.
 */
let settled = false;
const waiting = new Set<() => void>();

export function settleIntro(): void {
  if (settled) return;
  settled = true;
  waiting.forEach((f) => f());
  waiting.clear();
}

/** Runs `f` once the hero has drawn (or after a few seconds regardless).
 * Returns a function that calls it off. */
export function afterIntro(f: () => void): () => void {
  if (settled) {
    f();
    return () => {};
  }
  const run = () => {
    clearTimeout(timer);
    waiting.delete(run);
    f();
  };
  const timer = setTimeout(run, 4000);
  waiting.add(run);
  return () => {
    clearTimeout(timer);
    waiting.delete(run);
  };
}
