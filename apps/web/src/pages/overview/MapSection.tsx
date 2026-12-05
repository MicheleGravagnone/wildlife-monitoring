import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router';
import { useBubbleProps } from '../../components/Bubble';
import { Loader } from '../../components/Loader';
import { LoadError } from '../../components/ui';
import { useIsMobile } from '../../lib/hooks';
import {
  buildings,
  labels,
  outline,
  parkShapes,
  river,
  roads,
  streets,
  trees,
} from '../../lib/lodzMap';
import { parkBubble } from '../bubbles';
import { h2Style, type OverviewData } from './Overview';

const HeatMap = lazy(() => import('./HeatMap'));

export function MapSection({ data }: { data: OverviewData }) {
  const mobile = useIsMobile();
  const navigate = useNavigate();
  const parks = data.parks ?? [];
  const count = (name: string) =>
    parks.find((p) => p.parkName === name)?.sightings ?? 0;
  const max = Math.max(1, ...parks.map((p) => p.sightings));
  const toJournal = (name: string) =>
    navigate(`/journal?park=${encodeURIComponent(name)}`);
  // All ten, busiest first: the heading promises ten, so the list keeps it.
  const ranked = [...parks].sort((a, b) => b.sightings - a.sightings);

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '40px 56px',
        alignItems: 'flex-start',
      }}
    >
      <div
        style={{
          flex: '1.6 1 520px',
          minWidth: 0,
          padding: 8,
          borderRadius: 30,
          background: 'var(--cream)',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio: '1 / 1',
            maxHeight: 760,
            borderRadius: 24,
            overflow: 'hidden',
            background:
              'rgb(from var(--panel) calc(r - 2) calc(g - 3) calc(b - 4))',
          }}
        >
          <NearViewport>
            <Suspense
              fallback={<Loader overlay size={64} label="Loading the map" />}
            >
              <HeatMap
                parks={data.parks}
                bubble={(name) =>
                  parkBubble(
                    parks.find((q) => q.parkName === name),
                    name,
                    data.rangeLower,
                    data.now,
                  )
                }
                onPick={toJournal}
                fallback={
                  <SchematicMap
                    data={data}
                    count={count}
                    max={max}
                    toJournal={toJournal}
                  />
                }
              />
            </Suspense>
          </NearViewport>
          <span
            style={{
              position: 'absolute',
              // Top-left: the map's attribution expands along the bottom
              // edge on phones and used to run over this tag.
              left: 14,
              top: 14,
              zIndex: 2,
              padding: '5px 9px',
              borderRadius: 999,
              background: 'color-mix(in srgb, var(--bg) 60%, transparent)',
              backdropFilter: 'blur(6px)',
              WebkitBackdropFilter: 'blur(6px)',
              fontFamily: 'var(--mono)',
              fontSize: 11,
              letterSpacing: '0.1em',
              color: 'var(--label)',
              pointerEvents: 'none',
            }}
          >
            HEAT BY PARK · {data.rangeLower.toUpperCase()}
          </span>
        </div>
      </div>
      <div
        style={{
          flex: '1 1 300px',
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 20,
          paddingTop: mobile ? 0 : 40,
        }}
      >
        <h2 style={h2Style(mobile)}>
          Ten green
          <br />
          islands in
          <br />
          <span
            style={{
              fontWeight: 300,
              fontStyle: 'italic',
              color: 'var(--mint)',
            }}
          >
            a city of brick
          </span>
        </h2>
        <p
          style={{
            margin: 0,
            fontSize: 15,
            lineHeight: 1.7,
            color: 'var(--body)',
            maxWidth: 380,
            textWrap: 'pretty',
          }}
        >
          The glow follows the animals. {mobile ? 'Tap' : 'Hover'} a park on
          the map, or a name below, to see who has been passing through.
        </p>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            borderTop: '1px solid var(--hairline)',
          }}
        >
          {ranked.map((p) => (
            <ParkRow
              key={p.parkName}
              name={p.parkName}
              sightings={p.sightings}
              bubble={() =>
                parkBubble(p, p.parkName, data.rangeLower, data.now)
              }
              onPick={() => toJournal(p.parkName)}
            />
          ))}
          {data.offline && (
            <div style={{ paddingTop: 16 }}>
              <LoadError what="park activity" onRetry={data.retry} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Hotspot(p: {
  name: string;
  x: number;
  y: number;
  size: number;
  sightings: number;
  bubble: () => ReturnType<typeof parkBubble>;
  onPick: () => void;
}) {
  const bubble = useBubbleProps(p.bubble);
  return (
    <button
      type="button"
      className="wm-hot"
      onClick={p.onPick}
      {...bubble}
      aria-label={`${p.name}: ${p.sightings} sightings. Open in the journal`}
      style={{
        position: 'absolute',
        left: `${(p.x / 9).toFixed(2)}%`,
        top: `${(p.y / 9).toFixed(2)}%`,
        width: p.size,
        height: p.size,
        transform: 'translate(-50%,-50%)',
        borderRadius: '50%',
        border: 0,
        padding: 0,
        cursor: 'pointer',
        background:
          'radial-gradient(circle, #F2F1EC 0 24%, color-mix(in srgb, var(--mint) 60%, transparent) 36%, color-mix(in srgb, var(--mint) 0%, transparent) 70%)',
      }}
    />
  );
}

function ParkRow(p: {
  name: string;
  sightings: number;
  bubble: () => ReturnType<typeof parkBubble>;
  onPick: () => void;
}) {
  const bubble = useBubbleProps(p.bubble);
  return (
    <button
      type="button"
      className="wm-parkrow"
      onClick={p.onPick}
      {...bubble}
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        gap: 12,
        padding: '11px 0',
        border: 0,
        borderBottom:
          '1px solid color-mix(in srgb, var(--mint) 12%, transparent)',
        background: 'transparent',
        color: 'var(--text)',
        cursor: 'pointer',
        textAlign: 'left',
      }}
    >
      <span style={{ fontSize: 18 }}>{p.name}</span>
      <span
        style={{
          fontFamily: 'var(--mono)',
          fontSize: 12,
          color: 'var(--muted)',
        }}
      >
        {p.sightings} sightings
      </span>
    </button>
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

function SchematicMap({
  data,
  count,
  max,
  toJournal,
}: {
  data: OverviewData;
  count: (name: string) => number;
  max: number;
  toJournal: (name: string) => void;
}) {
  const parks = data.parks ?? [];
  return (
    <>
      <svg
        viewBox="0 0 900 900"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
        }}
      >
        <path
          d={outline}
          fill="rgb(from var(--panel) calc(r + 3) calc(g + 6) calc(b + 3))"
          stroke="color-mix(in srgb, var(--mint) 30%, transparent)"
          strokeWidth="1.6"
          strokeDasharray="6 7"
        />
        {parkShapes.map((p) => (
          <ellipse
            key={p.name}
            cx={p.x}
            cy={p.y}
            rx={p.rx}
            ry={p.ry}
            fill="rgb(from var(--panel) calc(r + 14) calc(g + 30) calc(b + 22))"
            stroke="rgb(from var(--panel) calc(r + 31) calc(g + 56) calc(b + 42))"
            strokeWidth="1.2"
          />
        ))}
        {trees.map((t, i) => (
          <circle
            key={i}
            cx={t.x.toFixed(1)}
            cy={t.y.toFixed(1)}
            r={t.r.toFixed(1)}
            fill="rgb(from var(--panel) calc(r + 30) calc(g + 58) calc(b + 42))"
          />
        ))}
        <path
          d={river}
          fill="none"
          stroke="#4E7F86"
          strokeWidth="4"
          strokeLinecap="round"
        />
        {streets.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke="rgb(from var(--panel) calc(r + 12) calc(g + 16) calc(b + 12))"
            strokeWidth="1.3"
          />
        ))}
        {roads.map((r, i) => (
          <path
            key={i}
            d={r.d}
            fill="none"
            stroke={r.stroke}
            strokeWidth={r.width}
            strokeLinecap="round"
          />
        ))}
        {buildings.map((b, i) => (
          <rect
            key={i}
            x={b.x.toFixed(1)}
            y={b.y.toFixed(1)}
            width={b.w.toFixed(1)}
            height={b.d.toFixed(1)}
            fill="rgb(from var(--panel) calc(r + 10) calc(g + 14) calc(b + 10))"
          />
        ))}
        {labels.map((l) => (
          <text
            key={l.t}
            x={l.x.toFixed(0)}
            y={l.y.toFixed(0)}
            fill="color-mix(in srgb, var(--text) 30%, transparent)"
            fontFamily="JetBrains Mono, monospace"
            fontSize="14"
            letterSpacing="4"
            textAnchor="middle"
          >
            {l.t}
          </text>
        ))}
      </svg>
      <div
        aria-hidden="true"
        style={{ position: 'absolute', inset: 0, mixBlendMode: 'screen' }}
      >
        {parkShapes.map((p) => {
          const k = Math.sqrt(count(p.name) / max);
          const size = 12 + k * 30;
          const a = 0.22 + k * 0.6;
          return (
            <div
              key={p.name}
              style={{
                position: 'absolute',
                left: `${(p.x / 9).toFixed(2)}%`,
                top: `${(p.y / 9).toFixed(2)}%`,
                width: `${size.toFixed(1)}%`,
                height: `${size.toFixed(1)}%`,
                transform: 'translate(-50%,-50%)',
                borderRadius: '50%',
                transition: 'width .8s var(--ios), height .8s var(--ios)',
                background: `radial-gradient(circle, color-mix(in srgb, var(--title-hi) ${(a * 90).toFixed(0)}%, transparent) 0%, color-mix(in srgb, var(--mint) ${(a * 60).toFixed(0)}%, transparent) 22%, rgb(from var(--muted) calc(r - 39) calc(g + 9) calc(b - 18) / ${(a * 0.3).toFixed(2)}) 45%, transparent 70%)`,
              }}
            />
          );
        })}
      </div>
      {parkShapes.map((p) => (
        <Hotspot
          key={p.name}
          name={p.name}
          x={p.x}
          y={p.y}
          size={14 + Math.sqrt(count(p.name) / max) * 16}
          sightings={count(p.name)}
          bubble={() =>
            parkBubble(
              parks.find((q) => q.parkName === p.name),
              p.name,
              data.rangeLower,
              data.now,
            )
          }
          onPick={() => toJournal(p.name)}
        />
      ))}
    </>
  );
}
