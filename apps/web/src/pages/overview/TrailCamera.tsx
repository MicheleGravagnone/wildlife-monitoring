import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from 'react';
import { useNavigate } from 'react-router';
import { paletteAt } from '../../lib/timeTheme';
import { ago } from '../../lib/time';
import { fieldNotes, USUALLY, type FieldNote } from './clearing';
import { arrivalShift, clamp, FACING, LEAD, poseAt, smooth } from './cameraRig';
import type { Button, CameraScene, Box } from './cameraScene';
import type { OverviewData } from './Overview';
import { scrollToTravel, travelled } from './rewind';

const BUTTONS: Button[] = ['prev', 'open', 'next'];
/** Views narrower than this (width over height) get the upright layout. */
const TALL = 0.95;

/**
 * "Who shares the parks": a trail camera turns to show its screen, the eight
 * residents are on it, browsed with its own buttons, and then it falls back
 * into the woods of the map below as the flight begins (cameraRig.ts has the
 * moves, cameraScene.ts the model). It sits inside the map section's held
 * view, over the map. Flat (reduced motion, no WebGL) it is just the screen.
 */
export function TrailCamera({
  data,
  track,
  hold,
  flat,
}: {
  data: OverviewData;
  track: RefObject<HTMLElement | null>;
  hold: RefObject<HTMLElement | null>;
  flat: boolean;
}) {
  const navigate = useNavigate();
  const [index, setIndex] = useState(0);
  const [broken, setBroken] = useState(false);
  const plain = flat || broken;
  const notes = fieldNotes(data.species, data.offline);
  const note = notes[index];
  const { species } = note;
  const seen = data.species?.find((s) => s.speciesLabel === species.label);
  const step = (by: number) =>
    setIndex((i) => (i + by + notes.length) % notes.length);
  const open = () =>
    void navigate(`/journal?species=${encodeURIComponent(species.label)}`);
  const act: Record<Button, () => void> = {
    prev: () => step(-1),
    open,
    next: () => step(1),
  };

  const rig = useCameraRig({
    track,
    hold,
    flat: plain,
    photo: species.photo,
    data,
    onFail: () => setBroken(true),
  });

  // A swipe across the screen turns the page, as a thumb on a button would.
  const swipe = useRef<number | null>(null);
  const down = (e: PointerEvent) => (swipe.current = e.clientX);
  const up = (e: PointerEvent) => {
    const from = swipe.current;
    swipe.current = null;
    if (from !== null && Math.abs(e.clientX - from) > 40)
      step(e.clientX < from ? 1 : -1);
  };

  return (
    // The arrow keys act where focus already is inside the camera (its screen
    // and buttons); the wrapper only receives their bubbled key events.
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      className="wm-cam"
      ref={rig.root}
      data-plain={plain || undefined}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') step(-1);
        else if (e.key === 'ArrowRight') step(1);
      }}
    >
      <div className="wm-cam-title" ref={rig.title}>
        <h2>
          Who shares the parks <span>with us</span>
        </h2>
      </div>
      {!plain && <canvas ref={rig.canvas} aria-hidden="true" />}

      <div
        className="wm-cam-screen"
        ref={rig.screen}
        onFocus={rig.face}
        onPointerDown={down}
        onPointerUp={up}
      >
        <img
          key={species.key}
          src={species.photo}
          alt={species.alt}
          style={{ objectPosition: species.pos }}
          draggable={false}
        />
        <div className="wm-cam-hud" aria-hidden="true">
          <span>Reference photo</span>
          <span>
            {String(index + 1).padStart(2, '0')} /{' '}
            {String(notes.length).padStart(2, '0')}
          </span>
        </div>
      </div>

      <div className="wm-cam-info" ref={rig.info} aria-live="polite">
        <div>
          <h3>{species.label}</h3>
          <p className="wm-cam-latin">{species.latin}</p>
          <p>{figures(note, data)}</p>
          {seen && !data.offline && (
            <p className="wm-cam-last">
              Last seen {ago(data.now, seen.lastSeenAt)}
            </p>
          )}
        </div>
      </div>

      <div className="wm-cam-controls" onFocus={rig.face}>
        {BUTTONS.map((id) => (
          <button
            key={id}
            type="button"
            className={`wm-cam-btn wm-cam-${id}`}
            ref={(el) => {
              rig.buttons.current[id] = el;
            }}
            onClick={act[id]}
            aria-label={
              id === 'prev'
                ? 'Previous animal'
                : id === 'next'
                  ? 'Next animal'
                  : `Open ${species.label} in the journal`
            }
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d={
                  id === 'prev'
                    ? 'M14.5 5 8 12l6.5 7'
                    : id === 'next'
                      ? 'M9.5 5 16 12l-6.5 7'
                      : 'M7 17 17 7M9 7h8v8'
                }
              />
            </svg>
          </button>
        ))}
      </div>
      <p className="wm-cam-hint" ref={rig.hint}>
        The round pad changes animal; its centre opens the journal. Scroll on.
      </p>
    </div>
  );
}

function figures(n: FieldNote, data: OverviewData): string {
  const out = `Usually: ${USUALLY[n.species.act].toLowerCase()}.`;
  if (data.offline) return `No data: the cameras are out of reach. ${out}`;
  if (n.sightings === undefined) return `Counting… ${out}`;
  if (!n.sightings) return `Not seen in the ${data.rangeLower}. ${out}`;
  const times = n.sightings === 1 ? '1 sighting' : `${n.sightings} sightings`;
  return `${times} in the ${data.rangeLower}${n.topPark ? `, most in ${n.topPark}` : ''}. ${out}`;
}

/** Drives the model from the scroll, and keeps the HTML on its screen. */
function useCameraRig(p: {
  track: RefObject<HTMLElement | null>;
  hold: RefObject<HTMLElement | null>;
  flat: boolean;
  photo: string;
  data: OverviewData;
  onFail: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLDivElement>(null);
  const info = useRef<HTMLDivElement>(null);
  const hint = useRef<HTMLParagraphElement>(null);
  const buttons = useRef<Partial<Record<Button, HTMLButtonElement | null>>>({});
  const latest = useRef(p);
  const kick = useRef(() => {});

  useEffect(() => {
    latest.current = p;
    kick.current();
  });

  const { flat, track, hold } = p;
  useEffect(() => {
    const el = track.current;
    const box = root.current;
    const cv = canvas.current;
    if (flat || !el || !box || !cv) return;
    let scene: CameraScene | null = null;
    let loading = false;
    let gone = false;
    let raf = 0;
    let shown: number | null = null;
    let last = performance.now();
    let colors = '';
    let drawn = 0;
    /** Where the camera has got to; it follows the scroll both ways, and only
     * holds still once the sequence has been cut away behind the reader. */
    let reached = -1;

    const set = (node: HTMLElement, b: Box) => {
      node.style.left = `${b.x}px`;
      node.style.top = `${b.y}px`;
      node.style.width = `${b.w}px`;
      node.style.height = `${b.h}px`;
    };

    const frame = (now: number) => {
      raf = 0;
      const vh = window.innerHeight;
      const r = el.getBoundingClientRect();
      // Cut from the held view and standing above it as an ordinary screen.
      const resting = !!box.closest('.wm-cam-rest');
      if (r.top >= vh - 2 && !resting) reached = -1;
      reached = clamp(travelled(el) / vh, -1, 2.2);
      const target = resting ? FACING : reached;
      const dt = Math.min(64, now - last);
      last = now;
      let s =
        shown === null || resting
          ? target
          : shown + (target - shown) * (1 - Math.exp(-dt / 110));
      if (Math.abs(target - s) < 0.001) s = target;
      shown = s;
      const pose = poseAt(s);
      // Tied to the real scroll position, not the eased one, or it would
      // wobble against the page it is riding on.
      const cut = Number(el.dataset.cut ?? 0) > 0;
      const shift = resting || cut ? 0 : arrivalShift(-r.top / vh);
      box.style.transform = `translate3d(0, ${(shift * vh).toFixed(1)}px, 0)`;
      // The map under the camera shows only as the camera leaves.
      if (!resting)
        hold.current?.style.setProperty('--away', pose.away.toFixed(3));
      box.style.visibility = pose.away >= 1 ? 'hidden' : 'visible';
      // The heading gives way as the camera comes close.
      if (title.current)
        title.current.style.opacity = (
          smooth(-0.52, -0.22, s) *
          (1 - smooth(0.1, 0.6, pose.zoom)) *
          (1 - smooth(0.64, 0.78, s))
        ).toFixed(3);
      if (hint.current) hint.current.style.opacity = pose.live.toFixed(3);

      const overlays = [
        screen.current,
        info.current,
        ...BUTTONS.map((id) => buttons.current[id]),
      ];
      for (const node of overlays) {
        if (!node) continue;
        node.style.opacity = pose.live.toFixed(3);
        node.style.pointerEvents = pose.live > 0.6 ? 'auto' : 'none';
      }

      const idle = s === target && now - drawn < 32;
      if (idle) {
        raf = requestAnimationFrame(frame);
        return;
      }
      drawn = now;
      if (scene?.ready && pose.away < 1) {
        const w = box.clientWidth;
        const h = box.clientHeight;
        scene.resize(w, h, Math.min(window.devicePixelRatio || 1, 2));
        const mint = paletteAt(latest.current.data.daylight).mint;
        const key = `rgb(${mint.slice(0, 3).map(Math.round).join(',')})`;
        if (key !== colors) {
          colors = key;
          scene.setColors(key);
        }
        scene.setPhoto(latest.current.photo);
        scene.render(pose, now / 1000);
        box.setAttribute('data-drawn', '');
        cv.style.opacity = String(1 - smooth(0.7, 1, pose.away));
        // On a tall view the screen is too small to hold the words, and its
        // pad too small for a finger: both move below the camera (CSS).
        const tall = w / h < TALL;
        box.toggleAttribute('data-tall', tall);
        const at = scene.screenBox();
        if (screen.current) set(screen.current, at);
        if (!tall) {
          if (info.current) set(info.current, at);
          for (const id of BUTTONS) {
            const node = buttons.current[id];
            if (node) set(node, scene.buttonBox(id));
          }
        }
      }
      const onStage = s > -1 && s < LEAD;
      // Keeps floating while it is in view; rests once the screen is live.
      if (s !== target || (onStage && pose.live < 1))
        raf = requestAnimationFrame(frame);
    };
    const run = () => {
      if (!raf) {
        last = performance.now() - 16;
        raf = requestAnimationFrame(frame);
      }
    };
    kick.current = run;

    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const { CameraScene } = await import('./cameraScene');
        if (gone) return;
        const built = new CameraScene(cv);
        // Only in use once its shaders are compiled, so no frame waits.
        await built.warm();
        if (gone) {
          built.dispose();
          return;
        }
        scene = built;
        box.dataset.ready = '';
        built.onLoad = run;
        built.setPhoto(latest.current.photo);
        run();
      } catch {
        latest.current.onFail();
      }
    };
    // At once: the hero's drawing-in runs on the compositor, so building the
    // model beside it costs the reader only the wait for the camera.
    void load();
    window.addEventListener('scroll', run, { passive: true });
    window.addEventListener('resize', run);
    run();
    return () => {
      gone = true;
      window.removeEventListener('scroll', run);
      window.removeEventListener('resize', run);
      cancelAnimationFrame(raf);
      scene?.dispose();
      kick.current = () => {};
    };
  }, [flat, track, hold]);

  /** Keyboard focus on the screen or buttons brings the camera round. */
  const face = () => {
    const el = track.current;
    if (flat || !el || root.current?.closest('.wm-cam-rest')) return;
    const vh = window.innerHeight;
    if (poseAt(travelled(el) / vh).live > 0.9) return;
    scrollToTravel(el, FACING * vh, false);
  };

  return { root, canvas, screen, info, title, hint, buttons, face };
}
