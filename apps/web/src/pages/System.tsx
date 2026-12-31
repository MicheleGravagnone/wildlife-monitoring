import { useState } from 'react';
import { useDeadLetters, usePipeline } from '../api/hooks';
import { useBubbleProps } from '../components/Bubble';
import { checkedAgo, CountTag, LoadError, staffH2 } from '../components/ui';
import { useIsMobile, useNow } from '../lib/hooks';
import { useSectionPeek, type PageSection } from '../lib/sections';
import { fmtDay, fmtTime, HOUR } from '../lib/time';

type Stage = {
  title: string;
  tech: string;
  /** The queue that holds photos waiting between this stage and the next. */
  queue?: string;
};

const STAGES: Stage[] = [
  { title: 'Cameras upload', tech: 'ESP32 · POST /captures' },
  {
    title: 'Waiting to be identified',
    tech: 'captures.raw',
    queue: 'captures.raw',
  },
  { title: 'Species model', tech: 'Python inference' },
  {
    title: 'Waiting to be saved',
    tech: 'detections.classified',
    queue: 'detections.classified',
  },
  { title: 'Journal', tech: 'PostgreSQL 17' },
];

const COMPONENT_NAME: Record<string, string> = {
  database: 'the journal database',
  broker: 'the message queue',
  objectStorage: 'photo storage',
};

function queueWord(n: number): { word: string; fg: string } {
  if (n === 0) return { word: 'Clear', fg: 'var(--mint)' };
  if (n < 20) return { word: 'Moving', fg: 'var(--text)' };
  return { word: 'Backing up', fg: '#E6D08F' };
}

/** Seconds from capture to species, in words first. */
function speedWord(sec: number): string {
  if (sec < 3) return 'Quick';
  if (sec < 10) return 'Steady';
  return 'Slow';
}

function bytes(n: number | null): string {
  if (n == null) return '—';
  const gb = n / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${(n / 1024 ** 2).toFixed(0)} MB`;
}

const SECTIONS: PageSection[] = [
  { id: 'wm-sys-top', title: 'Trap to journal', photo: '/assets/pk-jul.jpg' },
  {
    id: 'wm-sys-queues',
    title: 'Where photos are',
    photo: '/assets/sp-marten.jpg',
  },
  {
    id: 'wm-sys-rate',
    title: 'Pace and speed',
    photo: '/assets/sp-hedgehog.jpg',
  },
  { id: 'wm-sys-dlq', title: 'Set aside', photo: '/assets/sp-badger.jpg' },
];

const rule = '1px solid var(--hairline)';

export function System() {
  useSectionPeek(SECTIONS);
  const mobile = useIsMobile();
  const now = useNow(5000);
  const pipe = usePipeline(true);
  const dlq = useDeadLetters(true);
  const p = pipe.data;
  const hourly = p?.hourlyClassified ?? Array.from({ length: 24 }, () => 0);
  const max = Math.max(1, ...hourly);
  const total = hourly.reduce((a, b) => a + b, 0);
  const down = p
    ? Object.entries(p.components)
        .filter(([, v]) => v === 'down')
        .map(([k]) => COMPONENT_NAME[k] ?? k)
    : [];
  const queue = (name: string) => p?.queues.find((q) => q.name === name);
  const dead = dlq.data ?? [];
  const genAt = p ? Date.parse(p.generatedAt) : now;
  const verdict = !p
    ? null
    : down.length
      ? { text: 'Something is down', dot: 'var(--coral)' }
      : dead.length
        ? { text: 'Flowing, with photos set aside', dot: '#D9B95E' }
        : { text: 'Everything is flowing', dot: 'var(--mint)' };

  return (
    <div
      style={{
        maxWidth: 1180,
        margin: '0 auto',
        boxSizing: 'border-box',
        padding: mobile ? '100px 16px 120px' : '136px 40px 80px',
      }}
    >
      <header
        id="wm-sys-top"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          gap: mobile ? 18 : 32,
          paddingBottom: mobile ? 22 : 28,
          borderBottom: rule,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            maxWidth: 560,
          }}
        >
          <h1
            style={{
              margin: 0,
              fontWeight: 500,
              letterSpacing: '-0.02em',
              lineHeight: 1.05,
              fontSize: mobile ? 34 : 44,
              color: 'var(--title)',
            }}
          >
            Trap to journal
          </h1>
          <p
            style={{
              margin: 0,
              fontSize: 15,
              lineHeight: 1.6,
              color: 'var(--body)',
              textWrap: 'pretty',
            }}
          >
            How a photo travels from a camera to the journal, and whether
            anything is stuck on the way.
          </p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span
            aria-live="polite"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: mobile ? 20 : 22,
              fontWeight: 500,
            }}
          >
            {verdict ? (
              <>
                <span
                  aria-hidden="true"
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    background: verdict.dot,
                  }}
                />
                {verdict.text}
              </>
            ) : (
              '…'
            )}
          </span>
          <span style={{ fontSize: 13, color: 'var(--muted)' }}>
            {pipe.dataUpdatedAt > 0
              ? `Checked ${checkedAgo(now, pipe.dataUpdatedAt)} · every 10 s`
              : 'Checks every 10 s'}
          </span>
        </div>
      </header>

      {pipe.isError && (
        <LoadError what="pipeline status" onRetry={() => void pipe.refetch()} />
      )}
      {down.length > 0 && (
        <div
          role="alert"
          style={{
            marginTop: 20,
            padding: '14px 16px',
            borderRadius: 14,
            background: 'rgba(181,65,47,0.16)',
            border: '1px solid rgba(224,128,106,0.35)',
            color: '#F6C7BC',
            fontSize: 14,
            lineHeight: 1.5,
          }}
        >
          {down.join(' and ').replace(/^./, (c) => c.toUpperCase())}{' '}
          {down.length === 1 ? 'is' : 'are'} not answering. New photos wait on
          the cameras until {down.length === 1 ? 'it is' : 'they are'} back.
        </div>
      )}

      <section
        id="wm-sys-queues"
        aria-labelledby="wm-sys-flow"
        style={{
          padding: mobile ? '26px 0' : '34px 0 38px',
          borderBottom: rule,
        }}
      >
        <h2
          id="wm-sys-flow"
          style={{ ...staffH2, marginBottom: mobile ? 14 : 22 }}
        >
          Where photos are right now
        </h2>
        <ol
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'grid',
            gridTemplateColumns: mobile
              ? '1fr'
              : `repeat(${STAGES.length}, minmax(0, 1fr))`,
          }}
        >
          {STAGES.map((st, i) => {
            const q = st.queue ? queue(st.queue) : undefined;
            const qw = q ? queueWord(q.messagesReady) : null;
            const sub =
              st.queue === 'captures.raw' && q
                ? `${q.consumers} worker${q.consumers === 1 ? '' : 's'}`
                : st.title === 'Species model'
                  ? (p?.modelVersion ?? 'model unknown')
                  : null;
            return (
              <li
                key={st.title}
                className="wm-stage"
                data-last={i === STAGES.length - 1 || undefined}
                style={{
                  position: 'relative',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  padding: mobile ? '0 0 22px 26px' : '22px 18px 0 0',
                }}
              >
                <span
                  aria-hidden="true"
                  className="wm-stage-node"
                  style={{
                    background: q ? 'var(--bg)' : 'var(--mint)',
                    borderColor: q ? (qw?.fg ?? 'var(--mint)') : 'var(--mint)',
                  }}
                />
                <span
                  style={{
                    fontSize: 15,
                    fontWeight: 500,
                    color: 'var(--text)',
                  }}
                >
                  {st.title}
                </span>
                {q && qw ? (
                  <span
                    style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}
                  >
                    <span
                      style={{
                        fontSize: 30,
                        fontWeight: 300,
                        lineHeight: 1,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {q.messagesReady}
                    </span>
                    <span style={{ fontSize: 13, color: qw.fg }}>
                      {qw.word}
                    </span>
                  </span>
                ) : st.queue && pipe.isPending ? (
                  <span
                    className="wm-skeleton"
                    style={{ width: 70, height: 30, borderRadius: 8 }}
                  />
                ) : null}
                <span
                  style={{
                    fontFamily: 'var(--mono)',
                    fontSize: 12,
                    color: 'var(--muted)',
                  }}
                >
                  {st.tech}
                  {sub ? ` · ${sub}` : ''}
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      <section
        id="wm-sys-rate"
        aria-labelledby="wm-sys-pace"
        style={{
          display: 'grid',
          gridTemplateColumns: mobile
            ? '1fr'
            : 'minmax(0, 1.7fr) minmax(260px, 1fr)',
          gap: mobile ? 30 : 56,
          padding: mobile ? '26px 0' : '34px 0 38px',
          borderBottom: rule,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            minWidth: 0,
          }}
        >
          <h2 id="wm-sys-pace" style={staffH2}>
            Photos identified per hour
          </h2>
          <p style={{ margin: '0 0 16px', fontSize: 14, color: 'var(--body)' }}>
            <span
              style={{
                fontVariantNumeric: 'tabular-nums',
                color: 'var(--text)',
              }}
            >
              {total}
            </span>{' '}
            in the last 24 hours. Point at a bar for its hour.
          </p>
          <div
            role="group"
            aria-label="Photos identified per hour, last 24 hours"
            style={{
              display: 'flex',
              alignItems: 'flex-end',
              gap: 3,
              height: mobile ? 120 : 150,
              borderBottom: rule,
            }}
          >
            {hourly.map((c, i) => (
              <HourBar
                key={i}
                count={c}
                index={i}
                max={max}
                generatedAt={p?.generatedAt}
              />
            ))}
          </div>
          <div
            aria-hidden="true"
            style={{
              position: 'relative',
              height: 18,
              marginTop: 6,
              fontFamily: 'var(--mono)',
              fontSize: 11,
              color: 'var(--muted)',
            }}
          >
            {[0, 6, 12, 18].map((i) => (
              <span
                key={i}
                style={{ position: 'absolute', left: `${(i / 24) * 100}%` }}
              >
                {fmtTime(genAt - (24 - i) * HOUR)}
              </span>
            ))}
            <span
              style={{ position: 'absolute', right: 0, color: 'var(--mint)' }}
            >
              now
            </span>
          </div>
        </div>
        <dl style={{ margin: 0, display: 'flex', flexDirection: 'column' }}>
          <Stat
            k="Time to identify a photo"
            v={
              p?.inferenceLatency.p50 != null
                ? `${speedWord(p.inferenceLatency.p50)} · ${p.inferenceLatency.p50.toFixed(1)} s`
                : '—'
            }
            sub={
              p?.inferenceLatency.p95 != null
                ? `The slowest 1 in 20 take ${p.inferenceLatency.p95.toFixed(1)} s (${p.inferenceLatency.p50 != null ? `median ${p.inferenceLatency.p50.toFixed(1)} s · ` : ''}${p.inferenceLatency.samples} photos)`
                : 'No photos in the last 24 hours'
            }
          />
          <Stat
            k="Camera upload"
            v={
              p?.ingestLatencyP95Ms != null
                ? `${p.ingestLatencyP95Ms < 1500 ? 'Quick' : 'Slow'} · ${p.ingestLatencyP95Ms < 1000 ? `${p.ingestLatencyP95Ms} ms` : `${(p.ingestLatencyP95Ms / 1000).toFixed(1)} s`}`
                : '—'
            }
            sub="How long a camera keeps its radio on per photo (p95)"
          />
          <Stat
            k="Photo storage"
            v={bytes(p?.objectStorageBytes ?? null)}
            sub="Originals kept for the journal"
          />
        </dl>
      </section>

      <section
        id="wm-sys-dlq"
        aria-labelledby="wm-sys-dead"
        style={{ paddingTop: mobile ? 26 : 34 }}
      >
        <h2 id="wm-sys-dead" style={staffH2}>
          Set aside
          <CountTag n={dead.length} label="photos set aside" />
        </h2>
        <p
          style={{
            margin: '8px 0 16px',
            fontSize: 14,
            lineHeight: 1.6,
            color: 'var(--body)',
            maxWidth: '68ch',
          }}
        >
          Photos that failed several times are moved out of the way so the rest
          keep flowing. Each line says why.{' '}
          <span
            style={{
              fontFamily: 'var(--mono)',
              fontSize: 12,
              color: 'var(--muted)',
            }}
          >
            captures.dlq
          </span>
        </p>
        {dlq.isError && (
          <LoadError what="dead letters" onRetry={() => void dlq.refetch()} />
        )}
        {dead.map((d) => (
          <div
            key={d.id}
            style={{
              display: 'grid',
              gridTemplateColumns: mobile
                ? '1fr auto'
                : '150px 130px minmax(0,1fr) auto',
              gap: mobile ? '4px 12px' : 18,
              alignItems: 'baseline',
              padding: '13px 0',
              borderTop:
                '1px solid color-mix(in srgb, var(--mint) 8%, transparent)',
              fontSize: 14,
            }}
          >
            <span
              style={{
                fontSize: 13,
                color: 'var(--muted)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {fmtDay(d.deadLetteredAt)} · {fmtTime(d.deadLetteredAt)}
            </span>
            <span
              style={{
                fontFamily: 'var(--mono)',
                fontSize: 12,
                textAlign: mobile ? 'right' : undefined,
              }}
            >
              {d.deviceId ?? 'unknown camera'}
            </span>
            <span
              style={{
                color: 'var(--text)',
                gridColumn: mobile ? '1 / -1' : undefined,
              }}
            >
              {d.reason}
            </span>
            <span
              style={{
                fontSize: 13,
                color: 'var(--muted)',
                gridColumn: mobile ? '1 / -1' : undefined,
              }}
            >
              tried {d.attempts} time{d.attempts === 1 ? '' : 's'}
            </span>
          </div>
        ))}
        {dlq.data?.length === 0 && (
          <p style={{ margin: 0, fontSize: 14, color: 'var(--body)' }}>
            None. Every photo made it through.
          </p>
        )}
      </section>
    </div>
  );
}

function Stat({ k, v, sub }: { k: string; v: string; sub: string }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        padding: '14px 0',
        borderTop: '1px solid color-mix(in srgb, var(--mint) 8%, transparent)',
      }}
    >
      <dt style={{ fontSize: 13, color: 'var(--muted)' }}>{k}</dt>
      <dd
        style={{
          margin: 0,
          fontSize: 22,
          fontWeight: 400,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {v}
      </dd>
      <dd
        style={{
          margin: 0,
          fontSize: 13,
          lineHeight: 1.5,
          color: 'var(--body)',
        }}
      >
        {sub}
      </dd>
    </div>
  );
}

function HourBar({
  count,
  index,
  max,
  generatedAt,
}: {
  count: number;
  index: number;
  max: number;
  generatedAt?: string;
}) {
  const [mountedAt] = useState(Date.now);
  const end =
    (generatedAt ? Date.parse(generatedAt) : mountedAt) - (23 - index) * HOUR;
  const bubble = useBubbleProps(() => ({
    title: `${count} captures`,
    sub: `${fmtTime(end - HOUR)} – ${fmtTime(end)}`,
  }));
  const current = index === 23;
  return (
    <button
      type="button"
      aria-label={`${fmtTime(end - HOUR)} to ${fmtTime(end)}: ${count} captures`}
      {...bubble}
      style={{
        flex: 1,
        minWidth: 0,
        height: '100%',
        padding: 0,
        border: 0,
        background: 'transparent',
        cursor: 'default',
        display: 'flex',
        alignItems: 'flex-end',
      }}
    >
      <span
        style={{
          display: 'block',
          width: '100%',
          borderRadius: '4px 4px 1px 1px',
          height: `${Math.max(3, (count / max) * 100).toFixed(1)}%`,
          background: 'var(--mint)',
          opacity: current ? 1 : 0.45,
          transition: 'height .6s var(--ios)',
        }}
      />
    </button>
  );
}
