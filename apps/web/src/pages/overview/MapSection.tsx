import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { useParkHours, useParkStats } from '../../api/hooks';
import { Loader } from '../../components/Loader';
import { LoadError } from '../../components/ui';
import { useReducedMotion, useViewportWidth } from '../../lib/hooks';
import {
  buildings,
  outline,
  parkShapes,
  river,
  roads,
} from '../../lib/lodzMap';
import { PARKS, parkLook } from '../../lib/parks';
import { SPECIES } from '../../lib/species';
import { ago } from '../../lib/time';
import { labelSide, rankParks, sightingsText, type AtlasPark } from './atlas';
import { LEAD } from './cameraRig';
import { afterIntroOrNear } from './intro';
import { TAIL } from './day';
import { DayClock } from './DayClock';
import { smooth } from './flight';
import { useRewind } from './rewind';
import { TrailCamera } from './TrailCamera';
import type { Daylight } from '../../lib/timeTheme';
import type { MapDay } from './HeatMap';
import type { OverviewData } from './Overview';

const HeatMap = lazy(() => import('./HeatMap'));

/** North to south: the order the park lights come up as the map surfaces. */
const NORTH_FIRST = [...PARKS].sort((a, b) => b.lat - a.lat).map((p) => p.slug);

/** Below this width the panels leave the map and stack around it. */
const WIDE = 1100;
const WIDE_INSETS = { top: 110, right: 430, bottom: 170, left: 430 };
const SNUG = 1360;
const SNUG_INSETS = { top: 90, right: 320, bottom: 170, left: 340 };
const NARROW_INSETS = { top: 40, right: 40, bottom: 40, left: 40 };
/** While the day runs: clear of the words and the dial. */
const WIDE_DAY_INSETS = { top: 120, right: 80, bottom: 150, left: 430 };
const NARROW_DAY_INSETS = { top: 220, right: 24, bottom: 350, left: 24 };

export function MapSection({ data }: { data: OverviewData }) {
  const navigate = useNavigate();
  const width = useViewportWidth();
  const wide = width >= WIDE;
  const wideInsets = width >= SNUG ? WIDE_INSETS : SNUG_INSETS;
  const [species, setSpecies] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);

  const flight = useFlight(() => setSelected(null));
  // The camera lives in an element of its own, so it can move between the
  // held view and the plain screen above it without starting again.
  const [camera] = useState(() => {
    const el = document.createElement('div');
    el.style.display = 'contents';
    // The woods behind it, for when the camera rests above the map's own
    // screen: a copy of the still HeatMap keeps (see .wm-rest-still).
    const behind = document.createElement('canvas');
    behind.className = 'wm-rest-still';
    behind.setAttribute('aria-hidden', 'true');
    el.appendChild(behind);
    return el;
  });
  const copyStill = () => {
    const from = document.querySelector<HTMLCanvasElement>('.wm-map-still');
    const to = camera.querySelector<HTMLCanvasElement>('.wm-rest-still');
    if (!from?.width || !to) return;
    to.width = from.width;
    to.height = from.height;
    to.getContext('2d')?.drawImage(from, 0, 0);
  };
  const inView = useRef<HTMLDivElement>(null);
  const resting = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!flight.flat) inView.current?.appendChild(camera);
    return () => camera.remove();
  }, [camera, flight.flat]);
  useRewind({
    track: flight.track,
    live: inView,
    rest: resting,
    camera,
    onRest: copyStill,
    off: flight.flat,
  });

  const filtered = useParkStats({
    from: data.from,
    species: species ? [species] : undefined,
  });
  const stats = species ? filtered.data : data.parks;
  const offline = data.offline || (!!species && filtered.isError);
  const ranked = useMemo(() => rankParks(stats), [stats]);
  const busiest = ranked[0];
  const total = ranked.reduce((n, p) => n + p.sightings, 0);

  // The day that follows the landing: each park's count at the hour on show.
  const parkHours = useParkHours(
    { from: data.from, species: species ? [species] : undefined },
    PARK_NAMES,
  );
  const night = useRef<((day: MapDay | null) => void) | null>(null);
  const [hour, setHour] = useState<number | null>(null);

  // While the day runs, the three busiest parks of the hour are named.
  const leaders =
    hour === null || !parkHours.hours
      ? []
      : PARK_NAMES.map((name, i) => ({ name, n: parkHours.hours![i][hour] }))
          .filter((p) => p.n > 0)
          .sort((a, b) => b.n - a.n)
          .slice(0, 3)
          .map((p) => p.name);
  const activeName = hovered ?? selected;
  const active = ranked.find((p) => p.park.name === activeName);
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  const pick = (name: string) => setSelected((s) => (s === name ? null : name));

  // Previews only where the panel floats beside the list. Stacked, the panel
  // sits above it, so previewing would move the row out from under the finger
  // or pointer before the click landed. Taps never preview, and focus only
  // does when it came from the keyboard.
  const hover = (name: string) =>
    wide
      ? {
          onPointerEnter: (e: { pointerType: string }) => {
            if (e.pointerType === 'mouse') setHovered(name);
          },
          onPointerLeave: () => setHovered(null),
          onFocus: (e: { currentTarget: Element }) => {
            if (e.currentTarget.matches(':focus-visible')) setHovered(name);
          },
          onBlur: () => setHovered(null),
        }
      : {};

  const marker = (p: AtlasPark) => {
    const name = p.park.name;
    // While the day runs the heat speaks for the parks; only the busiest of
    // the hour are named, with their counts.
    if (hour !== null) {
      const n = parkHours.hours?.[PARK_NAMES.indexOf(name)][hour] ?? 0;
      return (
        <div
          className="wm-hot"
          data-park={p.park.slug}
          data-side={labelSide(p.park)}
        >
          {leaders.includes(name) && (
            <span>
              {name} <b>{n}</b>
            </span>
          )}
        </div>
      );
    }
    return (
      <button
        type="button"
        className="wm-pin"
        data-side={labelSide(p.park)}
        data-park={p.park.slug}
        data-on={activeName === name || undefined}
        data-quiet={(!offline && !p.sightings) || undefined}
        aria-pressed={selected === name}
        aria-label={`${name}: ${offline ? 'no data' : sightingsText(p.sightings)}`}
        onClick={() => pick(name)}
        {...hover(name)}
        style={
          {
            '--dot': `${10 + Math.sqrt(p.share) * 10}px`,
            '--n': NORTH_FIRST.indexOf(p.park.slug),
          } as CSSProperties
        }
      >
        <span className="wm-pin-dot" aria-hidden="true" />
        <span className="wm-pin-name" aria-hidden="true">
          {name}
          {!offline && <b>{p.sightings}</b>}
        </span>
      </button>
    );
  };

  const animal = species ?? 'All animals';

  // Wide screens lay the panels over the map, so they ride the flight with
  // it; narrower ones keep them below, as ordinary page.
  const panels = (
    <>
      <div className="wm-atlas-head">
        <h2>
          Ten green islands in <em>a city of brick</em>
        </h2>
        <p>
          The heat follows the animals. Choose a park to move closer, or one
          animal to see where it keeps to.
        </p>
      </div>

      <div className="wm-atlas-filter">
        <div className="wm-atlas-legend">
          <span>
            {animal}, {data.rangeLower}
          </span>
          <span className="wm-atlas-scale" aria-hidden="true" />
          <span>
            {offline
              ? 'no data'
              : total
                ? `brightest: ${sightingsText(busiest.sightings)}`
                : 'none seen'}
          </span>
        </div>
        <div
          className="wm-atlas-chips"
          role="group"
          aria-label="Show one animal"
        >
          {[null, ...SPECIES.map((s) => s.label)].map((s) => (
            <button
              key={s ?? 'all'}
              type="button"
              aria-pressed={species === s}
              aria-label={s ?? undefined}
              onClick={() => setSpecies(s)}
            >
              {s ? shortAnimal(s) : 'All animals'}
            </button>
          ))}
        </div>
      </div>

      <ParkPanel
        park={active}
        pinned={!!active && active.park.name === selected}
        busiest={total ? busiest : undefined}
        total={total}
        animal={species}
        offline={offline}
        daylight={data.daylight}
        now={data.now}
        rangeLower={data.rangeLower}
        onChoose={setSelected}
        onOpen={(name) =>
          navigate(
            `/journal?park=${encodeURIComponent(name)}` +
              (species ? `&species=${encodeURIComponent(species)}` : ''),
          )
        }
      />

      <div className="wm-atlas-list">
        <ol>
          {ranked.map((p) => {
            const name = p.park.name;
            return (
              <li key={name}>
                <button
                  type="button"
                  data-on={activeName === name || undefined}
                  aria-pressed={selected === name}
                  onClick={() => pick(name)}
                  {...hover(name)}
                >
                  <span>{name}</span>
                  <span className="wm-atlas-n">
                    {offline ? '—' : p.sightings}
                  </span>
                  <span
                    className="wm-atlas-bar"
                    aria-hidden="true"
                    style={{ scale: `${p.share} 1` }}
                  />
                </button>
              </li>
            );
          })}
        </ol>
        {offline && (
          <LoadError
            what="park activity"
            onRetry={() => {
              data.retry();
              void filtered.refetch();
            }}
          />
        )}
      </div>
    </>
  );

  return (
    <div
      className="wm-atlas"
      data-wide={wide || undefined}
      data-lit={flight.lit || undefined}
      data-arrived={flight.arrived || undefined}
      data-flat={flight.flat || undefined}
      data-day={hour !== null || undefined}
    >
      {/* Without the motion, the camera is simply its screen, above the map. */}
      {flight.flat && (
        <div id="wm-guide">
          <TrailCamera
            data={data}
            track={flight.track}
            hold={flight.hold}
            flat
          />
        </div>
      )}
      {/* Where the camera rests once the reader has turned back past it. */}
      <div className="wm-cam-rest" ref={resting} />
      {/* The track is tall; the view sticks inside it while the scroll turns
          the camera, flies the map from the woods to the city and runs a day
          over it. That only on the way down: see rewind.ts. */}
      <div className="wm-flight" ref={flight.track}>
        {/* Where the section links land: on the camera's screen, and on the
            finished map. */}
        {!flight.flat && (
          <span id="wm-guide" className="wm-mark wm-mark-camera" />
        )}
        <span id="wm-map" className="wm-mark wm-mark-map" />
        {!flight.flat && (
          <span id="wm-rhythm" className="wm-mark wm-mark-day" />
        )}
        <div className="wm-flight-hold" ref={flight.hold}>
          <div className="wm-atlas-stage">
            <NearViewport>
              <Suspense
                fallback={<Loader overlay size={64} label="Loading the map" />}
              >
                <HeatMap
                  parks={ranked}
                  selected={selected}
                  track={flight.track}
                  lead={LEAD}
                  tail={TAIL}
                  night={night}
                  onFlight={flight.onFlight}
                  onFail={flight.ground}
                  insets={wide ? wideInsets : NARROW_INSETS}
                  dayInsets={wide ? WIDE_DAY_INSETS : NARROW_DAY_INSETS}
                  marker={marker}
                  onClear={() => setSelected(null)}
                  fallback={<SchematicMap parks={ranked} marker={marker} />}
                />
              </Suspense>
            </NearViewport>
            {selected && (
              <button
                type="button"
                className="wm-atlas-out"
                onClick={() => setSelected(null)}
              >
                Whole city
              </button>
            )}
          </div>

          {!flight.flat && (
            <>
              <div ref={inView} style={{ display: 'contents' }} />
              {createPortal(
                <TrailCamera
                  data={data}
                  track={flight.track}
                  hold={flight.hold}
                  flat={false}
                />,
                camera,
              )}
            </>
          )}
          <p className="wm-flight-lines">
            <span ref={flight.first}>
              That woodland is Arturówek, on the city's northern edge.
            </span>{' '}
            <span ref={flight.second}>Rise above it.</span>
          </p>
          {wide && panels}
          {!flight.flat && (
            <DayClock
              data={data}
              species={species}
              parks={ranked}
              hours={parkHours.hours}
              failed={parkHours.isError}
              retry={parkHours.retry}
              track={flight.track}
              night={night}
              hour={hour}
              onHour={(h) => {
                if (h !== null) setSelected(null);
                setHour(h);
              }}
              flat={false}
            />
          )}
        </div>
      </div>
      {!wide && panels}
      {flight.flat && (
        <div id="wm-rhythm">
          <DayClock
            data={data}
            species={species}
            parks={ranked}
            hours={parkHours.hours}
            failed={parkHours.isError}
            retry={parkHours.retry}
            track={flight.track}
            night={night}
            hour={null}
            onHour={() => {}}
            flat
          />
        </div>
      )}
    </div>
  );
}

const PARK_NAMES = PARKS.map((p) => p.name);

/** The page's side of the flight: what the map's progress changes around it.
 * `flat` means no flight (reduced motion, or no real map to fly). */
function useFlight(onLeave: () => void) {
  const track = useRef<HTMLDivElement>(null);
  const hold = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLSpanElement>(null);
  const second = useRef<HTMLSpanElement>(null);
  const still = useReducedMotion();
  const [broken, setBroken] = useState(false);
  const [lit, setLit] = useState(false);
  const [arrived, setArrived] = useState(false);
  const flat = still || broken;

  const onFlight = (p: number) => {
    hold.current?.style.setProperty('--ui', smooth(0.74, 0.94, p).toFixed(3));
    const show = (el: HTMLElement | null, o: number, drift: number) => {
      if (!el) return;
      el.style.opacity = o.toFixed(3);
      el.style.translate = `0 ${drift.toFixed(1)}px`;
    };
    show(first.current, 1 - smooth(0.26, 0.36, p), -p * 90);
    show(
      second.current,
      smooth(0.34, 0.44, p) * (1 - smooth(0.62, 0.74, p)),
      (0.54 - p) * 90,
    );
    // The park lights come on during the climb, and stay on.
    if (p > 0.62) setLit(true);
    setArrived(p > 0.86);
    // Scrolling back into the flight hands the camera back to the scroll.
    if (p < 0.8) onLeave();
  };

  return {
    track,
    hold,
    first,
    second,
    onFlight,
    flat,
    lit: lit || flat,
    arrived: arrived || flat,
    ground: () => setBroken(true),
  };
}

/** "European hedgehog" → "Hedgehog": the nine filters have to fit under the
 * map. The full name stays the accessible one, and shows in the legend. */
function shortAnimal(label: string): string {
  const s = label.replace(/^(Red|European|Stone) /, '');
  return s[0].toUpperCase() + s.slice(1);
}

/** The park under the pointer (or chosen), or a word on the whole city. */
function ParkPanel(p: {
  park: AtlasPark | undefined;
  pinned: boolean;
  busiest: AtlasPark | undefined;
  total: number;
  animal: string | null;
  offline: boolean;
  daylight: Daylight;
  now: number;
  rangeLower: string;
  onChoose: (name: string) => void;
  onOpen: (name: string) => void;
}) {
  // With nothing chosen the panel introduces the busiest park, so it never
  // sits empty and there is always a next step.
  const shown = p.park ?? p.busiest;
  if (p.offline || !shown)
    return (
      <div className="wm-atlas-panel">
        <p>
          {p.offline
            ? 'Park activity could not be loaded.'
            : `No ${p.animal?.toLowerCase() ?? 'animal'} was seen in any park in the ${p.rangeLower}.`}
        </p>
      </div>
    );
  const { park, stats, sightings } = shown;
  const look = p.daylight.t > 0.5 ? p.daylight.to : p.daylight.from;
  const { photo } = parkLook(park, look);
  const mix = (stats?.species ?? []).slice(0, 4);
  return (
    <div className="wm-atlas-panel">
      <div className="wm-atlas-photo">
        <img key={photo} src={photo} alt={`${park.name}`} loading="lazy" />
        <span>Photo · {park.credit}</span>
      </div>
      <div aria-live="polite">
        <h3>{park.name}</h3>
        <p>
          {!p.park && 'Busiest park. '}
          {sightings === 0 ? (
            `No ${p.animal?.toLowerCase() ?? 'animal'} was seen here in the ${p.rangeLower}.`
          ) : (
            <>
              <b>{sightingsText(sightings)}</b>
              {p.animal ? ` of ${p.animal.toLowerCase()}` : ''} in the{' '}
              {p.rangeLower}
              {p.total > 0
                ? `, ${Math.max(1, Math.round((sightings / p.total) * 100))}% of the city`
                : ''}
              .
            </>
          )}
        </p>
      </div>
      {!p.animal && mix.length > 0 && (
        <ul>
          {mix.map((s) => (
            <li key={s.speciesLabel}>
              <span>{s.speciesLabel}</span>
              <span>{s.sightings}</span>
            </li>
          ))}
        </ul>
      )}
      {stats?.lastSightingAt && (
        <p className="wm-atlas-last">
          Last seen: {stats.lastSpeciesLabel?.toLowerCase()},{' '}
          {ago(p.now, stats.lastSightingAt)}
        </p>
      )}
      <div className="wm-atlas-actions">
        <button type="button" onClick={() => p.onOpen(park.name)}>
          Open in the journal
        </button>
        {!p.pinned && (
          <button type="button" onClick={() => p.onChoose(park.name)}>
            Show on the map
          </button>
        )}
      </div>
    </div>
  );
}

function NearViewport({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    // Early, from the top of the page: the map needs the time to fetch the
    // whole flight before it is seen. But not while the hero is still drawing
    // itself in, unless the reader has already scrolled close.
    return afterIntroOrNear(el, () => setNear(true));
  }, [near]);
  return (
    <div ref={ref} style={{ position: 'absolute', inset: 0 }}>
      {near ? children : null}
    </div>
  );
}

/** Drawn stand-in for browsers that can't start the real map. */
function SchematicMap({
  parks,
  marker,
}: {
  parks: AtlasPark[];
  marker: (p: AtlasPark) => ReactNode;
}) {
  return (
    <div className="wm-atlas-schematic">
      <svg viewBox="0 0 900 900" aria-hidden="true">
        <path
          d={outline}
          fill="rgb(from var(--panel) calc(r + 3) calc(g + 6) calc(b + 3))"
          stroke="color-mix(in srgb, var(--mint) 30%, transparent)"
          strokeDasharray="6 7"
        />
        {buildings.map((b, i) => (
          <rect
            key={i}
            x={b.x}
            y={b.y}
            width={b.w}
            height={b.d}
            fill="rgb(from var(--panel) calc(r + 10) calc(g + 14) calc(b + 10))"
          />
        ))}
        {roads.map((r, i) => (
          <path
            key={i}
            d={r.d}
            fill="none"
            stroke={r.stroke}
            strokeWidth={r.width}
          />
        ))}
        <path d={river} fill="none" stroke="#4E7F86" strokeWidth="4" />
        <defs>
          <radialGradient id="wm-heat">
            <stop offset="0" stopColor="var(--title-hi)" />
            <stop offset="0.4" stopColor="var(--mint)" stopOpacity="0.5" />
            <stop offset="1" stopColor="var(--mint)" stopOpacity="0" />
          </radialGradient>
        </defs>
        {parks.map(({ park, share }) => {
          const s = parkShapes.find((q) => q.name === park.name);
          return (
            s && (
              <circle
                key={park.slug}
                cx={s.x}
                cy={s.y}
                r={40 + Math.sqrt(share) * 90}
                fill="url(#wm-heat)"
                opacity={share ? 0.3 + share * 0.6 : 0}
              />
            )
          );
        })}
      </svg>
      {parks.map((p) => {
        const s = parkShapes.find((q) => q.name === p.park.name);
        return (
          s && (
            <div
              key={p.park.slug}
              style={{
                position: 'absolute',
                left: `${s.x / 9}%`,
                top: `${s.y / 9}%`,
                transform: 'translate(-50%,-50%)',
              }}
            >
              {marker(p)}
            </div>
          )
        );
      })}
    </div>
  );
}
