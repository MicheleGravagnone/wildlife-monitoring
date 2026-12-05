import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useNavigate } from 'react-router';
import { useEscape, useReducedMotion } from '../../lib/hooks';
import { parkFor, parkLook } from '../../lib/parks';
import { paletteAt, type Daylight } from '../../lib/timeTheme';
import type { TimeOfDay } from '../../api/types';
import { fieldNotes, USUALLY, type FieldNote } from './clearing';
import type { OverviewData } from './Overview';
import { captionAt, CAST, clamp, place, smooth, STOPS, viewAt } from './walk';
import { WoodScene, type WoodArt } from './woodScene';

const WOOD = parkFor('Arturówek')!;

const artFor = (look: TimeOfDay): WoodArt => ({
  wood: parkLook(WOOD, look).photo,
  leaves: parkLook(WOOD, look).crowns,
  animal: (key) => `/assets/cut-${key}-${look}.webp`,
});

const OUT: Record<string, string> = {
  Day: 'by day',
  'Dawn and dusk': 'at dawn and dusk',
  'Dusk to night': 'from dusk into the night',
  Night: 'at night',
};

/**
 * "Who shares the parks": a walk into the woodland. The view holds for two
 * screens of scrolling while the camera goes forward and meets the eight
 * animals two at a time (walk.ts has the route, woodScene.ts draws it).
 * With reduced motion, or without WebGL, it is a plain page of the eight.
 */
export function Guide({ data }: { data: OverviewData }) {
  const navigate = useNavigate();
  const still = useReducedMotion();
  const [broken, setBroken] = useState(false);
  const flat = still || broken;
  const [lit, setLit] = useState<string | null>(null);
  const notes = fieldNotes(data.species, data.offline);
  const walk = useWalk(data.daylight, lit, flat, () => setBroken(true));
  useEscape(lit !== null, () => setLit(null));

  const open = (label: string) =>
    void navigate(`/journal?species=${encodeURIComponent(label)}`);
  // Whether the animal was already lit when the press began: on touch the
  // first tap lights it and the second opens it.
  const press = useRef({ touch: false, was: false });
  const down = (key: string) => (e: PointerEvent) => {
    press.current = { touch: e.pointerType !== 'mouse', was: lit === key };
  };

  return (
    <div className="wm-walk" ref={walk.track} data-flat={flat || undefined}>
      <div className="wm-walk-hold" ref={walk.hold}>
        {!flat && (
          <canvas ref={walk.canvas} className="wm-walk-scene" aria-hidden />
        )}
        <div className="wm-walk-intro" ref={walk.intro}>
          <h2>
            Who shares the parks <span>with us</span>
          </h2>
          <p>
            {flat
              ? 'Eight mammals that live in the city parks.'
              : 'Eight mammals, true to size. Walk in and meet them.'}
          </p>
        </div>

        {STOPS.map((_, stop) => (
          <div
            key={stop}
            className="wm-walk-stop"
            ref={(el) => {
              walk.stops.current[stop] = el;
            }}
          >
            {CAST.filter((c) => c.stop === stop).map((c) => {
              const n = notes.find((x) => x.species.key === c.key)!;
              const { label, latin } = n.species;
              return (
                <article
                  key={c.key}
                  className="wm-walk-note"
                  data-side={c.side < 0 ? 'left' : 'right'}
                >
                  {flat && (
                    <img
                      src={`/assets/cut-${c.key}-${data.daylight.from}.webp`}
                      alt=""
                      loading="lazy"
                    />
                  )}
                  <h3>
                    <button
                      type="button"
                      onClick={() => open(label)}
                      onFocus={() => {
                        setLit(c.key);
                        walk.visit(stop);
                      }}
                      onBlur={() => setLit(null)}
                      onPointerEnter={(e) =>
                        e.pointerType === 'mouse' && setLit(c.key)
                      }
                      onPointerLeave={(e) =>
                        e.pointerType === 'mouse' && setLit(null)
                      }
                    >
                      {label}
                    </button>
                  </h3>
                  <p className="wm-walk-latin">{latin}</p>
                  <p>{sentence(n, data)}</p>
                  <p className="wm-walk-more">{n.species.note}</p>
                </article>
              );
            })}
          </div>
        ))}

        {/* The animals themselves, as places to point at and click. Keyboard
            and screen readers use the names above. */}
        {!flat &&
          CAST.map((c) => {
            const n = notes.find((x) => x.species.key === c.key)!;
            return (
              <button
                key={c.key}
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                className="wm-walk-hit"
                ref={(el) => {
                  walk.hits.current[c.key] = el;
                }}
                onPointerEnter={(e) =>
                  e.pointerType === 'mouse' && setLit(c.key)
                }
                onPointerLeave={(e) =>
                  e.pointerType === 'mouse' && setLit(null)
                }
                onPointerDown={down(c.key)}
                onClick={() => {
                  if (press.current.touch && !press.current.was) setLit(c.key);
                  else open(n.species.label);
                }}
              />
            );
          })}
      </div>
    </div>
  );
}

/** What the cameras say about one animal, as a sentence. */
function sentence(n: FieldNote, data: OverviewData): string {
  const out = `Usually out ${OUT[USUALLY[n.species.act]]}.`;
  if (data.offline) return `No data: the cameras are out of reach. ${out}`;
  if (n.sightings === undefined) return `Counting… ${out}`;
  if (!n.sightings) return `Not seen in the ${data.rangeLower}. ${out}`;
  const times = n.sightings === 1 ? '1 sighting' : `${n.sightings} sightings`;
  const where = n.topPark ? `, most in ${n.topPark}` : '';
  return `${times} in the ${data.rangeLower}${where}. ${out}`;
}

/** Drives the walk from the scroll: draws the scene and moves what is laid
 * over it, straight on the elements, so scrolling never re-renders React. */
function useWalk(
  daylight: Daylight,
  lit: string | null,
  flat: boolean,
  onFail: () => void,
) {
  const track = useRef<HTMLDivElement>(null);
  const hold = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const intro = useRef<HTMLDivElement>(null);
  const stops = useRef<(HTMLDivElement | null)[]>([]);
  const hits = useRef<Record<string, HTMLButtonElement | null>>({});
  const state = useRef({ daylight, lit });
  const kick = useRef(() => {});
  const fail = useRef(onFail);
  const { from, to, t } = daylight;

  useEffect(() => {
    state.current = { daylight: { from, to, t }, lit };
    fail.current = onFail;
    kick.current();
  });

  useEffect(() => {
    const el = track.current;
    const box = hold.current;
    const cv = canvas.current;
    if (flat || !el || !box || !cv) return;
    let scene: WoodScene | null = null;
    let raf = 0;
    let near = false;
    let shown: number | null = null;
    let last = performance.now();
    let drawn = 0;

    const lay = (p: number) => {
      const w = box.clientWidth;
      const h = box.clientHeight;
      const title = intro.current;
      if (title) {
        const o = 1 - smooth(0.06, 0.15, p);
        title.style.opacity = o.toFixed(3);
        title.style.scale = (1 + smooth(-0.1, 0.16, p) * 0.16).toFixed(3);
        title.style.visibility = o ? 'visible' : 'hidden';
      }
      stops.current.forEach((s, i) => {
        if (!s) return;
        const o = captionAt(i, p);
        s.style.opacity = o.toFixed(3);
        s.style.translate = `0 ${((STOPS[i].at - p) * 160).toFixed(1)}px`;
        // Faded captions stay focusable, but must not catch the pointer.
        s.dataset.on = o > 0.5 ? '1' : '';
      });
      const view = viewAt(p);
      for (const who of CAST) {
        const hit = hits.current[who.key];
        if (!hit) continue;
        const at = place(who, view, w / h);
        const on = captionAt(who.stop, p) > 0.5;
        hit.style.display = on ? 'block' : 'none';
        if (!on) continue;
        hit.style.width = `${at.width * h}px`;
        hit.style.height = `${at.height * h}px`;
        hit.style.left = `${w / 2 + (at.x - at.width / 2) * h}px`;
        hit.style.top = `${h / 2 - (at.y + at.height * 0.94) * h}px`;
      }
    };

    const frame = (now: number) => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const travel = Math.max(1, r.height - box.offsetHeight);
      // Negative while the woodland is still coming up from under the hero,
      // so the camera is already walking as it arrives.
      const target = clamp(-r.top / travel, -0.5, 1);
      const dt = Math.min(64, now - last);
      last = now;
      let p =
        shown === null
          ? target
          : shown + (target - shown) * (1 - Math.exp(-dt / 120));
      if (Math.abs(target - p) < 0.0006) p = target;
      const moving = p !== shown || p !== target;
      shown = p;
      lay(p);
      if (scene && (moving || now - drawn > 32)) {
        drawn = now;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
        const w = Math.round(box.clientWidth * dpr);
        const h = Math.round(box.clientHeight * dpr);
        if (cv.width !== w || cv.height !== h) {
          cv.width = w;
          cv.height = h;
        }
        const d = state.current.daylight;
        const pal = paletteAt(d);
        const mist = [0, 1, 2].map(
          (i) => (pal.bg[i] * 0.45 + pal.mint[i] * 0.55) / 255,
        ) as [number, number, number];
        // Night mist is barely lit.
        const dim =
          d.to === 'night' ? 1 - 0.65 * (d.from === 'night' ? 1 : d.t) : 1;
        const ok = scene.draw(artFor(d.from), artFor(d.to), {
          view: viewAt(p),
          mix: d.t,
          mist: mist.map((v) => v * dim) as [number, number, number],
          time: now / 1000,
          lit: state.current.lit,
        });
        if (ok) cv.style.opacity = '1';
      }
      // The mist and grass keep stirring while the wood is on screen.
      if (near || p !== target) raf = requestAnimationFrame(frame);
    };
    const run = () => {
      if (!raf) {
        last = performance.now() - 16;
        raf = requestAnimationFrame(frame);
      }
    };
    kick.current = run;

    const io = new IntersectionObserver(
      ([e]) => {
        near = e.isIntersecting;
        if (near && !scene) {
          scene = WoodScene.create(cv);
          if (scene) scene.onLoad = run;
          else fail.current();
        }
        run();
      },
      { rootMargin: '80% 0px' },
    );
    io.observe(el);
    window.addEventListener('scroll', run, { passive: true });
    window.addEventListener('resize', run);
    run();
    return () => {
      io.disconnect();
      window.removeEventListener('scroll', run);
      window.removeEventListener('resize', run);
      cancelAnimationFrame(raf);
      scene?.dispose();
      kick.current = () => {};
    };
  }, [flat]);

  /** Scrolls to a stop, so a focused name is also the one being looked at. */
  const visit = (stop: number) => {
    const el = track.current;
    const box = hold.current;
    if (flat || !el || !box || captionAt(stop, current(el, box)) > 0.9) return;
    const travel = el.offsetHeight - box.offsetHeight;
    window.scrollTo({
      top:
        window.scrollY +
        el.getBoundingClientRect().top +
        STOPS[stop].at * travel,
    });
  };

  return { track, hold, canvas, intro, stops, hits, visit };
}

const current = (track: HTMLElement, hold: HTMLElement) =>
  -track.getBoundingClientRect().top /
  Math.max(1, track.offsetHeight - hold.offsetHeight);
