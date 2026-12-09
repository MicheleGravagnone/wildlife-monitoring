import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Entry = { isIntersecting: boolean };

/** Stands in for the browser's IntersectionObserver, which Node lacks. Tests
 * call `fire()` to play the part of the element scrolling into view. */
class FakeObserver {
  static instances: FakeObserver[] = [];
  disconnected = false;
  constructor(private readonly cb: (entries: Entry[]) => void) {
    FakeObserver.instances.push(this);
  }
  observe() {}
  disconnect() {
    this.disconnected = true;
  }
  fire(isIntersecting: boolean) {
    this.cb([{ isIntersecting }]);
  }
}

// intro.ts keeps `settled` at module level, so each test loads a fresh copy.
async function freshIntro() {
  vi.resetModules();
  return import('./intro');
}

const el = {} as Element;

beforeEach(() => {
  vi.useFakeTimers();
  FakeObserver.instances = [];
  vi.stubGlobal('IntersectionObserver', FakeObserver);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('afterIntro', () => {
  it('waits for the intro to settle, then runs once', async () => {
    const { afterIntro, settleIntro } = await freshIntro();
    const f = vi.fn();
    afterIntro(f);
    expect(f).not.toHaveBeenCalled();
    settleIntro();
    settleIntro();
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('runs at once when the intro has already settled', async () => {
    const { afterIntro, settleIntro } = await freshIntro();
    settleIntro();
    const f = vi.fn();
    afterIntro(f);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('gives up waiting after four seconds', async () => {
    const { afterIntro } = await freshIntro();
    const f = vi.fn();
    afterIntro(f);
    vi.advanceTimersByTime(3999);
    expect(f).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('does not run if called off first', async () => {
    const { afterIntro, settleIntro } = await freshIntro();
    const f = vi.fn();
    const off = afterIntro(f);
    off();
    settleIntro();
    vi.advanceTimersByTime(5000);
    expect(f).not.toHaveBeenCalled();
  });
});

describe('afterIntroOrNear', () => {
  // The regression: returning to Overview after the intro has played means
  // `settled` is already true, so the callback runs before the function has
  // returned. That used to throw "Cannot access 'off' before initialization"
  // and blank the whole page.
  it('does not throw and runs once when the intro has already settled', async () => {
    const { afterIntroOrNear, settleIntro } = await freshIntro();
    settleIntro();
    const f = vi.fn();
    let cancel: () => void = () => {};
    expect(() => {
      cancel = afterIntroOrNear(el, f);
    }).not.toThrow();
    expect(f).toHaveBeenCalledTimes(1);
    expect(FakeObserver.instances[0]?.disconnected).toBe(true);
    expect(() => cancel()).not.toThrow();
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('runs once the element comes near, before the intro is over', async () => {
    const { afterIntroOrNear, settleIntro } = await freshIntro();
    const f = vi.fn();
    afterIntroOrNear(el, f);
    const io = FakeObserver.instances[0]!;

    io.fire(false);
    expect(f).not.toHaveBeenCalled();

    io.fire(true);
    expect(f).toHaveBeenCalledTimes(1);
    expect(io.disconnected).toBe(true);

    // The intro finishing (or the timeout) afterwards must not run it again.
    settleIntro();
    vi.advanceTimersByTime(5000);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('runs once the intro settles if the element is still far away', async () => {
    const { afterIntroOrNear, settleIntro } = await freshIntro();
    const f = vi.fn();
    afterIntroOrNear(el, f);
    FakeObserver.instances[0]!.fire(false);
    settleIntro();
    expect(f).toHaveBeenCalledTimes(1);
    expect(FakeObserver.instances[0]!.disconnected).toBe(true);
  });

  it('runs after the four-second fallback if nothing else happens', async () => {
    const { afterIntroOrNear } = await freshIntro();
    const f = vi.fn();
    afterIntroOrNear(el, f);
    vi.advanceTimersByTime(4000);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('never runs after being called off', async () => {
    const { afterIntroOrNear, settleIntro } = await freshIntro();
    const f = vi.fn();
    const cancel = afterIntroOrNear(el, f);
    cancel();
    FakeObserver.instances[0]!.fire(true);
    settleIntro();
    vi.advanceTimersByTime(5000);
    expect(f).not.toHaveBeenCalled();
    expect(FakeObserver.instances[0]!.disconnected).toBe(true);
  });
});
