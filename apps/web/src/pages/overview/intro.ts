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

/** Runs `f` once the hero has drawn, or at once if `el` is already close to
 * the screen: a reader who has scrolled on (or reloaded part way down) must
 * not wait for an intro they are not looking at. Returns a way to call it
 * off. */
export function afterIntroOrNear(
  el: Element,
  f: () => void,
  margin = '60% 0px',
): () => void {
  let done = false;
  // afterIntro() runs `go` before it returns once the intro has settled, so
  // `off` must already exist then: start it as a no-op (nothing is queued to
  // call off) and swap in the real one below.
  let off = () => {};
  const go = () => {
    if (done) return;
    done = true;
    io.disconnect();
    off();
    f();
  };
  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) go();
    },
    { rootMargin: margin },
  );
  io.observe(el);
  off = afterIntro(go);
  return () => {
    done = true;
    io.disconnect();
    off();
  };
}
