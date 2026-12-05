import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useBubble } from '../../components/Bubble';
import { useIsMobile, useReducedMotion } from '../../lib/hooks';
import { hourTod, sunTimes } from '../../lib/sun';
import { pad2 } from '../../lib/time';
import { hourBubble } from '../bubbles';
import {
  DayScene,
  LOOK_SRC,
  LOOKS,
  lookWeights,
  type Camera,
} from './dayScene';
import { h2Style, type OverviewData } from './Overview';

/**
 * The daily rhythm: the dot clock, standing in the pond at Park Helenów.
 *
 * The clock is the data (one dot per hour, bigger for busier hours, the
 * day on the upper arc and the night below). Behind it, the section's
 * backdrop is the pond itself, lit the way it looks at the hour the clock
 * shows: the busiest hour to start with, then whichever hour you point at
 * or pick. The light comes from the real relit photos of the park, never a
 * colour filter.
 *
 * Nothing is pinned: the page scrolls as normal. While the section scrolls
 * in, the pond is out of focus and comes sharp as it fills the screen (and
 * softens again on the way out). Its top and bottom edges stay soft and fade
 * out, reaching up behind the map and down behind the footer, so it melts
 * into the page instead of starting on a hard line.
 *
 * Per-frame values go straight to the canvas, so scrolling never re-renders
 * React. With reduced motion the pond is sharp and still, and the light
 * changes at once.
 */

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export function Rhythm({ data }: { data: OverviewData }) {
  const mobile = useIsMobile();
  const still = useReducedMotion();
  const { show, hide } = useBubble();
  const [hovered, setHovered] = useState<number | null>(null);
  /** An hour picked with a click or a tap; it stays until picked again. */
  const [chosen, setChosen] = useState<number | null>(null);
  const [glReady, setGlReady] = useState(false);
  const byHour =
    data.hourly?.buckets.map((b) => b.sightings) ??
    Array.from({ length: 24 }, () => 0);
  const max = Math.max(1, ...byHour);
  const peakHour = byHour.indexOf(Math.max(...byHour));
  const picked = hovered ?? chosen;
  const shown = picked ?? peakHour;

  // Today's sunrise and sunset over Łódź, as local decimal hours: the pond's
  // light follows them, so 07:00 is dark in December and bright in June.
  const [[sr, ss]] = useState(() => {
    const { sunrise, sunset } = sunTimes(Date.now());
    const dec = (t: number) => {
      const d = new Date(t);
      return d.getHours() + d.getMinutes() / 60;
    };
    return Number.isFinite(sunrise) ? [dec(sunrise), dec(sunset)] : [6.5, 17];
  });

  const byTod = { dawn: 0, day: 0, dusk: 0, night: 0 };
  byHour.forEach((c, h) => (byTod[hourTod(h)] += c));
  const peakTod = (Object.keys(byTod) as (keyof typeof byTod)[]).sort(
    (a, b) => byTod[b] - byTod[a],
  )[0];
  const title =
    peakTod === 'night'
      ? 'The city is theirs after dark.'
      : peakTod === 'day'
        ? 'Daylight is busier than you think.'
        : `${peakTod === 'dusk' ? 'Dusk' : 'Dawn'} is rush hour in the parks.`;

  const topAt = (h: number) =>
    (data.species ?? [])
      .map((s) => ({ label: s.speciesLabel, n: s.hourly[h] }))
      .filter((s) => s.n > 0)
      .sort((a, b) => b.n - a.n)[0];

  const FS = mobile ? 300 : 400;
  const R = FS * 0.4;
  const dMin = mobile ? 8 : 10;
  const dMax = mobile ? 34 : 46;

  // How far the pond reaches past the section, up behind the map and down
  // behind the footer, and how long its fades are.
  const overTop = mobile ? 180 : 340;
  const overBottom = mobile ? 300 : 260;
  const fadeTop = overTop + (mobile ? 120 : 160);
  const fadeBottom = overBottom + (mobile ? 140 : 160);

  // ---- The pond ----
  const root = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const looks = useRef<(HTMLImageElement | null)[]>([]);
  const sceneRef = useRef<DayScene | null>(null);
  const kickRef = useRef<() => void>(() => {});
  const shownRef = useRef(shown);
  shownRef.current = shown;

  // The light to show. Following the pointer across the ring would set off
  // a new change of light at every dot, so it waits until the pointer rests.
  const sceneHour = data.offline ? 21 : shown;
  useEffect(() => {
    const w = lookWeights(sceneHour + 0.5, sr, ss);
    const apply = () => {
      sceneRef.current?.setLight(w, still);
      looks.current.forEach((img, i) => {
        if (img) img.style.opacity = String(w[i]);
      });
      kickRef.current();
    };
    if (still || !sceneRef.current?.ready) {
      apply();
      return;
    }
    const id = setTimeout(apply, 160);
    return () => clearTimeout(id);
  }, [sceneHour, sr, ss, still]);

  useEffect(() => {
    const el = root.current;
    const box = wrap.current;
    const cv = canvas.current;
    if (!el || !box || !cv) return;

    let scene: DayScene | null = null;
    let raf = 0;
    let visible = false;
    let last = performance.now();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25);

    const fit = () => {
      cv.width = Math.round(box.clientWidth * dpr);
      cv.height = Math.round(box.clientHeight * dpr);
    };

    const frame = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!scene?.ready) return;

      // How far the section has travelled through the screen: 0 as its top
      // comes in at the bottom, 0.5 when it is centred, 1 as it leaves.
      const vh = window.innerHeight;
      const r = el.getBoundingClientRect();
      const p = still ? 0.5 : clamp01((vh - r.top) / (vh + r.height));
      const off = Math.abs(p - 0.5);

      // The camera sits back a touch and drifts slower than the page, so
      // the pond reads as further away than the clock in front of it.
      const cam: Camera = mobile
        ? {
            zoom: 1.04 + 0.05 * smooth(0.1, 0.45, off),
            fx: 0.42,
            fy: 0.62 - (p - 0.5) * 0.1,
          }
        : {
            zoom: 1.06 + 0.06 * smooth(0.1, 0.45, off),
            fx: 0.5,
            fy: 0.6 - (p - 0.5) * 0.12,
          };
      const H = box.clientHeight || 1;
      // Park Helenów is this pond: its light on the map stays with you as
      // the map scrolls away, as a reflection under the same spot.
      const pin = document.querySelector('#wm-map .wm-pin[data-park="hel"]');
      let glint: { x: number; strength: number } | undefined;
      if (pin) {
        const a = pin.getBoundingClientRect();
        const b = box.getBoundingClientRect();
        const x = (a.left + a.width / 2 - b.left) / (b.width || 1);
        if (x > 0 && x < 1) glint = { x, strength: smooth(0.08, 0.32, p) };
      }

      scene.advance(dt);
      scene.draw({
        glint,
        cam,
        // Rack focus: soft on the way in and out, sharp in the middle.
        focus: still ? 0 : 22 * dpr * smooth(0.12, 0.42, off),
        edgeTop: Math.min(0.45, (fadeTop + 120) / H),
        edgeBottom: Math.min(0.45, (fadeBottom + 100) / H),
        time: now / 1000,
        ripple: !still,
      });

      // The water never rests, so keep drawing while the pond is on screen.
      // With reduced motion, draw only when something changes.
      if (visible && (!still || scene.moving))
        raf = requestAnimationFrame(frame);
    };
    const kick = () => {
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    kickRef.current = kick;

    const io = new IntersectionObserver(
      ([e]) => {
        visible = e.isIntersecting;
        if (visible && !scene) {
          scene = DayScene.create(cv);
          sceneRef.current = scene;
          if (scene) {
            scene.setLight(
              lookWeights((data.offline ? 21 : shownRef.current) + 0.5, sr, ss),
              true,
            );
            scene.onReady = () => {
              setGlReady(true);
              kick();
            };
          }
        }
        if (visible) kick();
      },
      { rootMargin: '40% 0px' },
    );
    io.observe(box);
    const ro = new ResizeObserver(() => {
      fit();
      kick();
    });
    ro.observe(box);
    fit();
    const onScroll = () => kick();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener('scroll', onScroll);
      kickRef.current = () => {};
      sceneRef.current = null;
      scene?.dispose();
    };
    // The scene is built once per layout; the hour reaches it through setLight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [still, mobile, sr, ss, fadeTop, fadeBottom]);
  const text = 'var(--text)';
  const shade: CSSProperties = { textShadow: '0 1px 18px rgba(0,0,0,0.6)' };
  const initial = lookWeights(sceneHour + 0.5, sr, ss);

  return (
    <div
      ref={root}
      className="wm-pond"
      style={{
        padding: mobile ? '48px 0 72px' : '56px 0 96px',
      }}
    >
      {/* The pond: full-bleed, behind everything, fading out at both ends. */}
      <div
        ref={wrap}
        className="wm-pond-photo"
        aria-hidden="true"
        style={
          {
            '--over-t': `${overTop}px`,
            '--over-b': `${overBottom}px`,
            '--ft': `${fadeTop}px`,
            '--fb': `${fadeBottom}px`,
          } as CSSProperties
        }
      >
        {LOOKS.map((l, i) => (
          <img
            key={l}
            ref={(n) => {
              looks.current[i] = n;
            }}
            src={LOOK_SRC[l]}
            alt=""
            loading="lazy"
            decoding="async"
            style={{ opacity: initial[i] }}
          />
        ))}
        <canvas ref={canvas} style={{ opacity: glReady ? 1 : 0 }} />
        <div className="wm-pond-shade" />
      </div>

      <div
        className="wm-pond-content"
        style={{
          display: 'flex',
          flexWrap: 'wrap-reverse',
          alignItems: 'center',
          gap: '40px 80px',
        }}
      >
        <div
          style={{
            flex: '1 1 340px',
            minWidth: 0,
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <div
            className="wm-pond-dial"
            style={{
              padding: mobile ? '34px 22px' : '52px 48px',
              borderRadius: mobile ? 36 : 48,
            }}
          >
            <div
              role="group"
              aria-label="Sightings by hour of day"
              style={{ position: 'relative', width: FS, height: FS }}
            >
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: FS / 2 - R - 1,
                  top: FS / 2 - R - 1,
                  width: R * 2 + 2,
                  height: R * 2 + 2,
                  borderRadius: '50%',
                  background:
                    'conic-gradient(from 270deg, rgba(242,241,236,0.45) 0deg 180deg, color-mix(in srgb, var(--mint) 14%, transparent) 180deg 360deg)',
                  WebkitMaskImage:
                    'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))',
                  maskImage:
                    'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))',
                  pointerEvents: 'none',
                }}
              />
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: FS * 0.06,
                  right: FS * 0.06,
                  top: '50%',
                  height: 1,
                  background:
                    'linear-gradient(90deg, color-mix(in srgb, var(--mint) 0%, transparent), color-mix(in srgb, var(--mint) 18%, transparent) 25%, color-mix(in srgb, var(--mint) 18%, transparent) 75%, color-mix(in srgb, var(--mint) 0%, transparent))',
                  pointerEvents: 'none',
                }}
              />
              {byHour.map((c, h) => {
                const d = dMin + Math.sqrt(c / max) * (dMax - dMin);
                const th = ((h * 15 + 180) * Math.PI) / 180;
                const cx = FS / 2 + Math.sin(th) * R;
                const cy = FS / 2 - Math.cos(th) * R;
                const active = shown === h;
                const enter = (e: { currentTarget: Element }) => {
                  setHovered(h);
                  if (!mobile)
                    show(
                      e.currentTarget,
                      hourBubble(h, data.hourly, data.species),
                    );
                };
                const leave = () => {
                  setHovered(null);
                  hide();
                };
                return (
                  <button
                    key={h}
                    type="button"
                    className="wm-petal"
                    aria-label={`${pad2(h)}:00, ${c} sightings`}
                    aria-pressed={chosen === h}
                    onPointerEnter={(e) => {
                      if (e.pointerType === 'mouse') enter(e);
                    }}
                    onPointerLeave={leave}
                    onFocus={enter}
                    onBlur={leave}
                    onClick={() => setChosen((x) => (x === h ? null : h))}
                    style={{
                      position: 'absolute',
                      left: cx - d / 2,
                      top: cy - d / 2,
                      width: d,
                      height: d,
                      padding: 0,
                      border: 0,
                      borderRadius: '50%',
                      cursor: 'pointer',
                      background: active ? 'var(--cream)' : 'var(--mint)',
                      opacity: active ? 1 : 0.28 + (c / max) * 0.6,
                      boxShadow: active
                        ? '0 0 0 6px rgba(242,241,236,0.12), 0 0 28px rgba(242,241,236,0.35)'
                        : 'none',
                      zIndex: active ? 3 : 2,
                      transition:
                        'background .35s, opacity .35s, box-shadow .35s, transform .45s var(--spring), width .6s, height .6s',
                    }}
                  />
                );
              })}
              <div
                aria-live="polite"
                style={{
                  position: 'absolute',
                  inset: '27%',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  textAlign: 'center',
                  pointerEvents: 'none',
                }}
              >
                <span
                  style={{
                    fontSize: 11,
                    letterSpacing: '0.16em',
                    color: 'var(--muted)',
                    fontWeight: 500,
                  }}
                >
                  {picked != null
                    ? hourTod(picked).toUpperCase()
                    : data.offline
                      ? 'NO DATA'
                      : 'BUSIEST HOUR'}
                </span>
                <span
                  style={{
                    fontWeight: 300,
                    letterSpacing: '-0.03em',
                    lineHeight: 1,
                    color: 'var(--cream)',
                    fontSize: mobile ? 42 : 58,
                  }}
                >
                  {data.offline && picked == null ? '—' : `${pad2(shown)}:00`}
                </span>
                <span style={{ fontSize: 13, color: 'var(--label)' }}>
                  {data.offline
                    ? 'cameras out of reach'
                    : `${byHour[shown]} sightings · local`}
                </span>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                  {data.offline
                    ? 'try again in a moment'
                    : topAt(shown)
                      ? `mostly ${topAt(shown)!.label.toLowerCase()}`
                      : 'quiet hour'}
                </span>
              </div>
              <svg
                aria-hidden="true"
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#F2F1EC"
                strokeWidth="1.6"
                strokeLinecap="round"
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: -14,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" />
              </svg>
              <svg
                aria-hidden="true"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--mint)"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: 'calc(100% + 14px)',
                  transform: 'translate(-50%, -50%)',
                }}
              >
                <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
              </svg>
              {[
                ['18', 90],
                ['06', 270],
              ].map(([t, deg]) => {
                const a = ((Number(deg) - 90) * Math.PI) / 180;
                const rad = FS / 2 + 12;
                return (
                  <span
                    key={t}
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: Math.round(FS / 2 + Math.cos(a) * rad),
                      top: Math.round(FS / 2 + Math.sin(a) * rad),
                      transform: 'translate(-50%,-50%)',
                      fontFamily: 'var(--mono)',
                      fontSize: 12,
                      color: 'var(--label)',
                    }}
                  >
                    {t}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
        <div
          style={{
            flex: '1 1 360px',
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 20,
            maxWidth: 520,
            paddingBottom: 40,
          }}
        >
          <h2 style={{ ...h2Style(mobile), ...shade, color: text }}>{title}</h2>
          <p
            style={{
              ...shade,
              margin: 0,
              fontSize: 16,
              lineHeight: 1.75,
              color: 'var(--body)',
            }}
          >
            Each dot is one hour, following the sun across the sky: daylight on
            the upper arc, night below. Roe deer and hares slip out of the
            forest edge at first light and again as the sun goes down; foxes,
            martens and badgers take the night shift, while squirrels keep
            office hours. Behind the clock, the pond in Park Helenów takes the
            light of the hour you pick.
          </p>
          <div
            style={{
              ...shade,
              display: 'flex',
              flexWrap: 'wrap',
              gap: 20,
              fontSize: 12,
              color: 'var(--label)',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: 'var(--mint)',
                  opacity: 0.5,
                }}
              />
              <span
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: '50%',
                  background: 'var(--mint)',
                }}
              />
              bigger dot, more sightings
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: '50%',
                  background: 'var(--cream)',
                  boxShadow: '0 0 0 3px rgba(242,241,236,0.15)',
                }}
              />
              {mobile ? 'tap an hour to read it' : 'hover or click an hour'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
