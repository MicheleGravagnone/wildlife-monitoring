import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router';
import { useParkStats } from '../../api/hooks';
import { Loader } from '../../components/Loader';
import { LoadError } from '../../components/ui';
import { useViewportWidth } from '../../lib/hooks';
import {
  buildings,
  outline,
  parkShapes,
  river,
  roads,
} from '../../lib/lodzMap';
import { parkLook } from '../../lib/parks';
import { SPECIES } from '../../lib/species';
import { ago } from '../../lib/time';
import { labelSide, rankParks, sightingsText, type AtlasPark } from './atlas';
import type { Daylight } from '../../lib/timeTheme';
import type { OverviewData } from './Overview';

const HeatMap = lazy(() => import('./HeatMap'));

/** Below this width the panels leave the map and stack around it. */
const WIDE = 1280;
const WIDE_INSETS = { top: 100, right: 430, bottom: 190, left: 430 };
const NARROW_INSETS = { top: 40, right: 40, bottom: 40, left: 40 };

export function MapSection({ data }: { data: OverviewData }) {
  const navigate = useNavigate();
  const wide = useViewportWidth() >= WIDE;
  const [species, setSpecies] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);

  const filtered = useParkStats({
    from: data.from,
    species: species ? [species] : undefined,
  });
  const stats = species ? filtered.data : data.parks;
  const offline = data.offline || (!!species && filtered.isError);
  const ranked = useMemo(() => rankParks(stats), [stats]);
  const busiest = ranked[0];
  const total = ranked.reduce((n, p) => n + p.sightings, 0);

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

  // Mouse only: a tap would otherwise "hover" and then select in one go.
  const hover = (name: string) => ({
    onPointerEnter: (e: { pointerType: string }) => {
      if (e.pointerType === 'mouse') setHovered(name);
    },
    onPointerLeave: () => setHovered(null),
    onFocus: () => setHovered(name),
    onBlur: () => setHovered(null),
  });

  const marker = (p: AtlasPark) => {
    const name = p.park.name;
    return (
      <button
        type="button"
        className="wm-pin"
        data-side={labelSide(p.park)}
        data-on={activeName === name || undefined}
        data-quiet={(!offline && !p.sightings) || undefined}
        aria-pressed={selected === name}
        aria-label={`${name}: ${offline ? 'no data' : sightingsText(p.sightings)}`}
        onClick={() => pick(name)}
        {...hover(name)}
        style={
          { '--dot': `${10 + Math.sqrt(p.share) * 10}px` } as CSSProperties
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

  return (
    <div className="wm-atlas" data-wide={wide || undefined}>
      <div className="wm-atlas-head">
        <h2>
          Ten green islands in <em>a city of brick</em>
        </h2>
        <p>
          The heat follows the animals. Choose a park to move closer, or one
          animal to see where it keeps to.
        </p>
      </div>

      <div className="wm-atlas-stage">
        <NearViewport>
          <Suspense
            fallback={<Loader overlay size={64} label="Loading the map" />}
          >
            <HeatMap
              parks={ranked}
              selected={selected}
              insets={wide ? WIDE_INSETS : NARROW_INSETS}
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
    </div>
  );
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
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: '600px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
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
