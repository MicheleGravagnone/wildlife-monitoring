import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { LoadError } from '../../components/ui';
import { useReducedMotion } from '../../lib/hooks';
import { hourTod, sunTimes } from '../../lib/sun';
import { pad2 } from '../../lib/time';
import { borrowDaylight } from '../../lib/timeTheme';
import { PARKS } from '../../lib/parks';
import { sightingsText, type AtlasPark } from './atlas';
import { darkAt, dayAt, glowAt, lightAt, scrollFor, TAIL } from './day';
import type { MapDay } from './HeatMap';
import type { OverviewData } from './Overview';
import { scrollToTravel, travelled, wholeHeight } from './rewind';

/**
 * The daily rhythm, run over the landing map: once the flight has landed, the
 * city stays on screen and the scroll takes it through a day. The city's
 * lights come on as the sun goes down, and each park glows as bright as it
 * was busy at the hour on the clock.
 *
 * Beside it, one dial for the whole day: noon and the sun at the top,
 * midnight and the moon at the bottom, a spoke for each hour as long as it
 * was busy, and the sun or the moon riding the rim. The scroll is the only
 * clock: pressing or dragging on the dial scrolls the page to that hour.
 * Per-frame values go straight to the map and the DOM; React hears only when
 * the hour changes.
 *
 * `flat` (reduced motion, or no real map to fly) is the same dial as a plain
 * block below the map, picked by hand.
 */
export function DayClock({
  data,
  species,
  parks,
  hours,
  failed,
  retry,
  track,
  night,
  hour,
  onHour,
  flat,
}: {
  data: OverviewData;
  /** The one animal the map is showing, if any. */
  species: string | null;
  parks: AtlasPark[];
  /** Sightings by hour for each park, in PARKS order. */
  hours: number[][] | undefined;
  failed: boolean;
  retry: () => void;
  track: RefObject<HTMLElement | null>;
  /** Hands the map the day's moment, or `null` once the day is over. */
  night: RefObject<((day: MapDay | null) => void) | null>;
  /** The hour on show (0–23), or null before the day has begun. */
  hour: number | null;
  onHour: (h: number | null) => void;
  flat: boolean;
}) {
  const still = useReducedMotion();
  const offline = data.offline || failed;
  const byHour = Array.from({ length: 24 }, (_, h) =>
    species
      ? (hours?.reduce((n, p) => n + p[h], 0) ?? 0)
      : (data.hourly?.buckets[h]?.sightings ?? 0),
  );
  const max = Math.max(1, ...byHour);
  const peak = byHour.indexOf(Math.max(...byHour));

  /** The hour picked by hand, in the flat version. */
  const [picked, setPicked] = useState<number | null>(null);
  /** The day on the page starts at the present hour. */
  const [first] = useState(() => new Date().getHours());
  const shown = flat ? (picked ?? peak) : (hour ?? first);

  // Today's sunrise and sunset, as local decimal hours.
  const [[sunrise, sunset]] = useState(() => {
    const times = sunTimes(Date.now());
    const dec = (t: number) => {
      const d = new Date(t);
      return d.getHours() + d.getMinutes() / 60;
    };
    return Number.isFinite(times.sunrise)
      ? [dec(times.sunrise), dec(times.sunset)]
      : [6.5, 17];
  });
  const isDark = (h: number) => h + 0.5 < sunrise || h + 0.5 > sunset;

  /** The sun or moon on the rim: moved straight on the DOM as the page
   * scrolls. */
  const rider = useRef<SVGGElement>(null);
  const ride = (h: number) => {
    const el = rider.current;
    if (!el) return;
    const [x, y] = onDial(h, RIM);
    el.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    const t = ((h % 24) + 24) % 24;
    el.toggleAttribute('data-dark', t < sunrise || t > sunset);
  };
  useEffect(() => {
    if (flat) ride(shown);
  });

  const latest = useRef({ parks, hours, onHour, now: data.now });
  const redraw = useRef(() => {});
  useEffect(() => {
    latest.current = { parks, hours, onHour, now: data.now };
    redraw.current();
  }, [parks, hours, onHour, data.now]);

  useEffect(() => {
    if (flat) return;
    const atlas = () => track.current?.parentElement;
    let raf = 0;
    let wait = 0;
    let last = performance.now();
    let at = -1;
    let told: number | null = null;
    /** The moment the map was last given; empty while it keeps its own. */
    let given = '';
    let numbers: number[][] | undefined;
    const frame = (time: number) => {
      raf = 0;
      const el = track.current;
      if (!el) return;
      const vh = window.innerHeight;
      const target = Math.min(
        TAIL,
        Math.max(0, (travelled(el) - (wholeHeight(el) - (1 + TAIL) * vh)) / vh),
      );
      const dt = Math.min(64, time - last);
      last = time;
      // Eased like the flight, so a mouse wheel's steps read as one day.
      at =
        at < 0 || still
          ? target
          : at +
            (target - at) *
              // A touch slower when the page hands the map back in one go.
              (1 - Math.exp(-dt / (at - target > 0.4 ? 170 : 120)));
      if (Math.abs(target - at) < 0.001) at = target;
      else raf = requestAnimationFrame(frame);

      const { parks, hours, onHour, now } = latest.current;
      const day = dayAt(at, first);
      const box = atlas();
      const on = day.ui > 0.001;
      // The two halves of the screen trade places at the middle of the
      // handover, each faded out by then (CSS, from --day).
      const taken = day.ui >= 0.5;
      box?.style.setProperty('--day', day.ui.toFixed(3));
      box?.style.setProperty('--run', day.run.toFixed(3));
      box?.toggleAttribute('data-turning', on);
      ride(day.hour);
      const next = taken ? Math.round(day.hour) % 24 : null;
      if (next !== told) {
        told = next;
        onHour(next);
      }
      // The page takes the hour's light only while the map is in view.
      const seen = el.getBoundingClientRect().top < vh * 0.5;
      borrowDaylight(taken && seen ? lightAt(day.hour, now) : null);

      // In small steps: each one redraws the map.
      const moment = Math.round(day.hour * 6) / 6;
      const ui = Math.round(day.ui * 50) / 50;
      const key = on ? `${moment} ${ui}` : '';
      if (key === given && numbers === hours) return;
      if (!night.current) {
        // The map is not ready for the day yet: ask again shortly.
        if (on) {
          clearTimeout(wait);
          wait = window.setTimeout(run, 500);
        }
        return;
      }
      given = key;
      numbers = hours;
      if (!on) {
        night.current(null);
        return;
      }
      const top = Math.max(1, ...(hours?.flat() ?? []));
      night.current({
        ui,
        dark: darkAt(moment, now),
        parks: parks.map((p) => {
          const own = hours?.[PARKS.findIndex((q) => q.name === p.park.name)];
          // One hour's counts are small beside a week's: pushed, to read.
          return { ...p, share: own ? 1.8 * glowAt(own, moment, top) : 0 };
        }),
      });
    };
    const run = () => {
      if (!raf) {
        last = performance.now() - 16;
        raf = requestAnimationFrame(frame);
      }
    };
    redraw.current = run;
    run();
    window.addEventListener('scroll', run, { passive: true });
    window.addEventListener('resize', run);
    const box = atlas();
    return () => {
      window.removeEventListener('scroll', run);
      window.removeEventListener('resize', run);
      cancelAnimationFrame(raf);
      clearTimeout(wait);
      redraw.current = () => {};
      box?.style.removeProperty('--day');
      box?.style.removeProperty('--run');
      box?.removeAttribute('data-turning');
      borrowDaylight(null);
    };
    // `ride` only reaches the rider, with today's sun, which never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flat, still, track, night, first]);

  /** Goes to an hour: by scrolling to it, or at once in the flat version. */
  const go = (h: number, smoothly: boolean) => {
    if (flat) {
      setPicked(h);
      return;
    }
    const el = track.current;
    if (!el) return;
    const vh = window.innerHeight;
    scrollToTravel(
      el,
      wholeHeight(el) - (1 + TAIL) * vh + scrollFor(h, first) * vh,
      smoothly && !still,
    );
  };
  /** Where a finger went down: it scrubs only once it has gone sideways, so a
   * swipe up the page that starts here stays a swipe. */
  const down = useRef(0);
  /** The hour under a point of the dial; none in its middle, by the time. */
  const under = (e: {
    currentTarget: Element;
    clientX: number;
    clientY: number;
  }) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left - r.width / 2;
    const y = e.clientY - r.top - r.height / 2;
    if (Math.hypot(x, y) < (r.width / BOX) * HUB * 0.75) return null;
    const turn = Math.atan2(x, -y) / (2 * Math.PI);
    return (Math.round(turn * 24) + 36) % 24;
  };
  const press = (e: Parameters<typeof under>[0], smoothly: boolean) => {
    const h = under(e);
    if (h !== null) go(h, smoothly);
  };
  const onKey = (e: KeyboardEvent) => {
    const to = {
      ArrowLeft: shown + 23,
      ArrowDown: shown + 23,
      ArrowRight: shown + 1,
      ArrowUp: shown + 1,
      Home: 0,
      End: 23,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    go(to % 24, false);
  };

  const count = byHour[shown];
  const reading = offline
    ? 'no data'
    : `${sightingsText(count)}${species ? ` of ${species.toLowerCase()}` : ''}`;
  const [title, turn] = titleFor(data);
  const clock = (h: number) =>
    `${pad2(Math.floor(h))}:${pad2(Math.floor((h % 1) * 60))}`;
  const [riseX, riseY] = onDial(sunrise, RIM);
  const [setX, setY] = onDial(sunset, RIM);

  return (
    <div className="wm-day" data-flat={flat || undefined}>
      <div className="wm-day-words">
        <h2>
          {title} <em>{turn}</em>
        </h2>
        {flat ? (
          <p>Sightings in the {data.rangeLower}, hour by hour.</p>
        ) : (
          <p>
            A park glows brighter the more animals were seen there at this hour,
            over the {data.rangeLower}.
          </p>
        )}
      </div>

      {!flat && (
        <p className="wm-day-hint" aria-hidden="true">
          <i />
          Scroll to turn the day
        </p>
      )}

      <div className="wm-dial">
        <svg
          viewBox={`${-BOX / 2} ${-BOX / 2} ${BOX} ${BOX}`}
          role="slider"
          tabIndex={0}
          aria-label="Hour of the day"
          aria-valuemin={0}
          aria-valuemax={23}
          aria-valuenow={shown}
          aria-valuetext={`${pad2(shown)}:00, ${reading}`}
          onKeyDown={onKey}
          onPointerDown={(e) => {
            down.current = e.clientX;
            if (e.pointerType === 'mouse')
              e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const dragging =
              e.pointerType === 'mouse'
                ? e.buttons & 1
                : Math.abs(e.clientX - down.current) > 12;
            if (dragging) press(e, false);
          }}
          onClick={(e) => press(e, true)}
        >
          {/* The rim: the dark hours drawn bright, from today's sunset round
              to sunrise. */}
          <circle className="wm-dial-rim" r={RIM} />
          <path
            className="wm-dial-night"
            d={`M${setX} ${setY}A${RIM} ${RIM} 0 ${sunrise + 24 - sunset > 12 ? 1 : 0} 1 ${riseX} ${riseY}`}
          />
          {Array.from({ length: 24 }, (_, h) => {
            const long = 5 + (offline ? 0 : byHour[h] / max) * REACH;
            return (
              <rect
                key={h}
                className="wm-dial-hour"
                data-dark={isDark(h) || undefined}
                data-on={h === shown || undefined}
                x={-4}
                y={-HUB - long}
                width={8}
                height={long}
                rx={3}
                transform={`rotate(${(h - 12) * 15})`}
              />
            );
          })}
          <g transform={`translate(0 ${-RIM})`}>
            <circle className="wm-dial-seat" r={10} />
            <Sun className="wm-dial-fixed" />
          </g>
          <g transform={`translate(0 ${RIM})`}>
            <circle className="wm-dial-seat" r={10} />
            <Moon className="wm-dial-fixed" />
          </g>
          {[
            ['sunset', sunset],
            ['sunrise', sunrise],
          ].map(([word, h]) => {
            const [x, y] = onDial(Number(h), RIM + 25);
            return (
              <text
                key={word}
                className="wm-dial-word"
                x={x}
                y={y}
                textAnchor={x < 0 ? 'end' : 'start'}
              >
                <tspan x={x}>{word}</tspan>
                <tspan x={x} dy="14">
                  {clock(Number(h))}
                </tspan>
              </text>
            );
          })}
          <g ref={rider} className="wm-dial-rider">
            <circle r={14} />
            <Sun className="wm-dial-sun" />
            <Moon className="wm-dial-moon" />
          </g>
          <text className="wm-dial-time" y={6}>
            {offline ? '—' : `${pad2(shown)}:00`}
          </text>
          <text className="wm-dial-count" y={27}>
            {reading}
          </text>
        </svg>
        {offline && (
          <LoadError
            what="the hours"
            onRetry={() => {
              data.retry();
              retry();
            }}
          />
        )}
      </div>
    </div>
  );
}

/* The dial, in its own units: the middle holds the time, the spokes grow out
   from HUB by up to REACH, and the sun and moon ride at RIM. */
const BOX = 340;
const HUB = 66;
const REACH = 36;
const RIM = 122;

/** A (decimal) hour on a circle of the dial: noon at the top, running
 * clockwise. */
function onDial(h: number, radius: number): [number, number] {
  const a = ((h - 12) / 24) * 2 * Math.PI;
  return [
    Math.round(Math.sin(a) * radius * 100) / 100,
    Math.round(-Math.cos(a) * radius * 100) / 100,
  ];
}

const Sun = ({ className }: { className: string }) => (
  <g className={`wm-dial-icon ${className}`}>
    <circle r="3.2" />
    <path d="M0-8v2.4M0 5.6V8M-8 0h2.4M5.6 0H8M-5.7-5.7l1.7 1.7M4 4l1.7 1.7M-5.7 5.7L-4 4M4-4l1.7-1.7" />
  </g>
);

const Moon = ({ className }: { className: string }) => (
  <g className={`wm-dial-icon ${className}`}>
    <path d="M6.4 2.2A6.6 6.6 0 0 1-2.2-6.4 6.6 6.6 0 1 0 6.4 2.2z" />
  </g>
);

/** What the whole range says about when the animals come out. */
function titleFor(data: OverviewData): [string, string] {
  const by = { dawn: 0, day: 0, dusk: 0, night: 0 };
  data.hourly?.buckets.forEach((b) => (by[hourTod(b.hour)] += b.sightings));
  const most = (Object.keys(by) as (keyof typeof by)[]).sort(
    (a, b) => by[b] - by[a],
  )[0];
  if (most === 'night') return ['The city is theirs', 'after dark.'];
  if (most === 'day') return ['Daylight is busier', 'than you think.'];
  return [`${most === 'dusk' ? 'Dusk' : 'Dawn'} is rush hour`, 'in the parks.'];
}
