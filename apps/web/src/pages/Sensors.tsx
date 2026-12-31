import { useState, type CSSProperties } from 'react';
import {
  useDeployments,
  useDetections,
  useMe,
  useSensorHealth,
  useSensorHealthDetail,
} from '../api/hooks';
import type {
  Detection,
  SensorAlert,
  SensorHealth,
  SensorStatus,
} from '../api/types';
import { CloseButton, Drawer } from '../components/Drawer';
import {
  checkedAgo,
  Chip,
  CountTag,
  Fields,
  LoadError,
  SENSOR_STATUS,
  SensorPill,
  staffH2,
  Sparkline,
} from '../components/ui';
import { useIsMobile, useNow, useViewportWidth } from '../lib/hooks';
import { useSectionPeek, type PageSection } from '../lib/sections';
import { NEUTRAL_COLOR, speciesFor } from '../lib/species';
import { ago, duration, fmtDay, fmtTime } from '../lib/time';
import { labelOf } from './bubbles';

type Filter = SensorStatus | 'all';

export function alertText(
  a: SensorAlert,
  h: SensorHealth,
  now: number,
): string {
  const hb = h.lastHeartbeat;
  const since = duration((now - Date.parse(a.since)) / 1000);
  const where = h.deployment ? ` at ${h.deployment.name}` : '';
  switch (a.code) {
    case 'NO_HEARTBEAT':
      return `No heartbeat for ${since}.${hb ? ` Last report: battery ${hb.batteryPercent} %, pack voltage ${hb.batteryVoltage.toFixed(2)} V.` : ''} Check the battery pack${where}.`;
    case 'LOW_BATTERY':
      return `Battery at ${hb?.batteryPercent ?? '?'} % for ${since}.${hb?.powerSource === 'solar' ? ' Solar input is low (canopy shade, short days).' : ' Swap the battery pack soon.'}`;
    case 'WEAK_SIGNAL':
      return `Weak Wi-Fi signal (${hb?.rssi ?? '?'} dBm) for ${since}. Captures are buffered on the SD card until uploads succeed.`;
    case 'LOW_STORAGE':
      return `SD buffer ${hb?.storageUsedPercent ?? '?'} % full. Uploads may be failing.`;
    case 'UPLOAD_RETRIES':
      return `${hb?.uploadRetries24h ?? 'Several'} uploads retried in the last 24 h.`;
  }
}

const SECTIONS: PageSection[] = [
  { id: 'wm-s-top', title: 'Camera traps', photo: '/assets/pk-art.jpg' },
  {
    id: 'wm-s-grid',
    title: 'Health of each camera',
    photo: '/assets/sp-squirrel.jpg',
  },
];

const ORDER: Record<SensorStatus, number> = {
  offline: 0,
  attention: 1,
  unknown: 2,
  online: 3,
};

/** Problems first, then alphabetical by park so the list stays put. */
function byUrgency(a: SensorHealth, b: SensorHealth): number {
  return (
    ORDER[a.status] - ORDER[b.status] ||
    (a.deployment?.parkName ?? '~').localeCompare(
      b.deployment?.parkName ?? '~',
    ) ||
    a.sensor.deviceId.localeCompare(b.sensor.deviceId)
  );
}

/** One sentence a park official can act on, for the "today" list. */
function issueText(s: SensorHealth, now: number): string {
  if (s.alerts.length) return alertText(s.alerts[0], s, now);
  if (s.status === 'offline')
    return 'Has stopped reporting. Check the battery pack.';
  return 'Never sent a heartbeat, so battery and signal are unknown.';
}

export function Sensors() {
  useSectionPeek(SECTIONS);
  const mobile = useIsMobile();
  // The six-column table needs ~1000px; narrower screens get the stacked rows.
  const stacked = useViewportWidth() < 1000;
  const now = useNow(5000);
  const health = useSensorHealth(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const all = [...(health.data ?? [])].sort(byUrgency);
  const n = (s: SensorStatus) => all.filter((x) => x.status === s).length;
  const shown = all.filter((s) => filter === 'all' || s.status === filter);
  const listening = n('online') + n('attention');
  const issues = all.filter(
    (s) => s.status === 'offline' || s.status === 'attention',
  );
  const unknown = n('unknown');
  // With nothing loaded, an empty list would read as "every camera is fine".
  const failed = health.isError && health.data === undefined;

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
        id="wm-s-top"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          gap: mobile ? 18 : 32,
          paddingBottom: mobile ? 22 : 28,
          borderBottom: '1px solid var(--hairline)',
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
            Camera traps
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
            Each camera reports its battery and signal every few minutes. Moving
            a camera starts a new deployment, so its history stays with the old
            spot.
          </p>
        </div>
        {!failed && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span
              aria-live="polite"
              style={{
                fontSize: mobile ? 40 : 52,
                fontWeight: 300,
                lineHeight: 1,
                letterSpacing: '-0.02em',
                fontVariantNumeric: 'tabular-nums',
                color: 'var(--text)',
              }}
            >
              {health.isPending ? (
                '…'
              ) : (
                <>
                  {listening}
                  <span style={{ color: 'var(--muted)' }}>/{all.length}</span>
                </>
              )}
            </span>
            <span style={{ fontSize: 13, color: 'var(--body)' }}>
              cameras listening
              {health.dataUpdatedAt > 0 && (
                <span style={{ color: 'var(--muted)' }}>
                  {' '}
                  · checked {checkedAgo(now, health.dataUpdatedAt)}
                </span>
              )}
            </span>
          </div>
        )}
      </header>

      {health.isError && (
        <LoadError what="sensor health" onRetry={() => void health.refetch()} />
      )}

      {!failed && (
        <>
          <section
            aria-labelledby="wm-s-today"
            style={{ padding: mobile ? '26px 0 8px' : '34px 0 12px' }}
          >
            <h2 id="wm-s-today" style={staffH2}>
              Needs a visit
              <CountTag n={issues.length} label="cameras need a visit" />
            </h2>
            {health.isPending ? (
              <div
                className="wm-skeleton"
                style={{ height: 64, borderRadius: 16, marginTop: 14 }}
              />
            ) : issues.length === 0 ? (
              <p
                style={{
                  margin: '10px 0 0',
                  fontSize: 14,
                  color: 'var(--body)',
                }}
              >
                Nothing today. Every deployed camera is reporting normally.
              </p>
            ) : (
              <ul style={{ listStyle: 'none', margin: '14px 0 0', padding: 0 }}>
                {issues.map((s) => (
                  <li key={s.sensor.id}>
                    <IssueRow
                      s={s}
                      text={issueText(s, now)}
                      mobile={mobile}
                      onPick={() => setSelected(s.sensor.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section
            id="wm-s-grid"
            aria-labelledby="wm-s-all"
            style={{ scrollMarginTop: 100, paddingTop: mobile ? 22 : 30 }}
          >
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 14,
                marginBottom: 12,
              }}
            >
              <h2 id="wm-s-all" style={staffH2}>
                Every camera
              </h2>
              <div
                role="group"
                aria-label="Show cameras"
                style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}
              >
                {(
                  [
                    ['all', `All ${all.length}`],
                    ['online', `Online ${n('online')}`],
                    ['attention', `Attention ${n('attention')}`],
                    ['offline', `Offline ${n('offline')}`],
                    ...(unknown
                      ? [['unknown', `No telemetry ${unknown}`]]
                      : []),
                  ] as [Filter, string][]
                ).map(([v, l]) => (
                  <Chip key={v} on={filter === v} onClick={() => setFilter(v)}>
                    {l}
                  </Chip>
                ))}
              </div>
            </div>
            {!stacked && (
              <div aria-hidden="true" style={{ ...COLS, ...colHead }}>
                <span>Camera</span>
                <span>Status</span>
                <span>Battery</span>
                <span>Signal</span>
                <span>Last report</span>
                <span style={{ textAlign: 'right' }}>Today</span>
              </div>
            )}
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {health.isPending
                ? Array.from({ length: 6 }, (_, i) => (
                    <li
                      key={i}
                      className="wm-skeleton"
                      style={{ height: 58, borderRadius: 12, marginTop: 6 }}
                    />
                  ))
                : shown.map((s) => (
                    <li key={s.sensor.id}>
                      <SensorRow
                        s={s}
                        now={now}
                        mobile={stacked}
                        onPick={() => setSelected(s.sensor.id)}
                      />
                    </li>
                  ))}
            </ul>
            {!health.isPending && shown.length === 0 && all.length > 0 && (
              <p
                style={{
                  margin: '18px 0 0',
                  fontSize: 14,
                  color: 'var(--body)',
                }}
              >
                No camera is{' '}
                {SENSOR_STATUS[filter as SensorStatus].label.toLowerCase()}{' '}
                right now.{' '}
                <button
                  type="button"
                  className="wm-textlink"
                  onClick={() => setFilter('all')}
                >
                  Show every camera
                </button>
              </p>
            )}
            {unknown > 0 && !health.isPending && (
              <p
                style={{
                  margin: '16px 0 0',
                  fontSize: 13,
                  color: 'var(--muted)',
                }}
              >
                {unknown} {unknown === 1 ? 'camera has' : 'cameras have'} never
                sent a heartbeat. {unknown === 1 ? 'Its' : 'Their'} captures
                still arrive; only the health readings are missing.
              </p>
            )}
          </section>
        </>
      )}

      {selected && (
        <SensorDrawer
          id={selected}
          now={now}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

const COLS: CSSProperties = {
  display: 'grid',
  gridTemplateColumns:
    'minmax(0, 2.4fr) 150px minmax(110px, 1fr) 96px 110px 64px',
  alignItems: 'center',
  gap: 18,
  padding: '0 16px',
};

const colHead: CSSProperties = {
  fontSize: 12,
  color: 'var(--muted)',
  paddingBottom: 10,
  borderBottom: '1px solid var(--hairline)',
};

const rowBase: CSSProperties = {
  width: '100%',
  border: 0,
  background: 'transparent',
  color: 'var(--text)',
  textAlign: 'left',
  cursor: 'pointer',
  font: 'inherit',
  borderBottom: '1px solid color-mix(in srgb, var(--mint) 8%, transparent)',
};

function CameraName({ s }: { s: SensorHealth }) {
  return (
    <span
      style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}
    >
      <span style={{ fontSize: 15, fontWeight: 500 }}>
        {s.deployment ? s.deployment.parkName : 'Not deployed'}
      </span>
      <span
        style={{
          fontFamily: 'var(--mono)',
          fontSize: 12,
          color: 'var(--muted)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {s.sensor.deviceId}
        {s.deployment ? ` · ${s.deployment.name}` : ''}
      </span>
    </span>
  );
}

function IssueRow({
  s,
  text,
  mobile,
  onPick,
}: {
  s: SensorHealth;
  text: string;
  mobile: boolean;
  onPick: () => void;
}) {
  const m = SENSOR_STATUS[s.status];
  return (
    <button
      type="button"
      className="wm-row"
      onClick={onPick}
      style={{
        ...rowBase,
        display: 'grid',
        gridTemplateColumns: mobile
          ? '10px minmax(0,1fr)'
          : '10px 260px minmax(0,1fr) auto',
        alignItems: 'baseline',
        gap: mobile ? '4px 12px' : 18,
        padding: '14px 16px',
        borderRadius: 14,
        borderBottom: 0,
        marginBottom: 4,
        background: `color-mix(in srgb, ${m.dot} 9%, transparent)`,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 8,
          height: 8,
          borderRadius: '50%',
          background: m.dot,
          alignSelf: 'center',
        }}
      />
      <CameraName s={s} />
      <span
        style={{
          fontSize: 14,
          lineHeight: 1.5,
          color: 'var(--text)',
          gridColumn: mobile ? '2' : undefined,
          textWrap: 'pretty',
        }}
      >
        <span style={{ color: m.fg, fontWeight: 500 }}>{m.label}. </span>
        {text}
      </span>
      {!mobile && (
        <span
          className="wm-row-more"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 13,
            color: 'var(--muted)',
            whiteSpace: 'nowrap',
          }}
        >
          Details
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path
              d="M4.5 2.5 8 6l-3.5 3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      )}
    </button>
  );
}

function SensorRow({
  s,
  now,
  mobile,
  onPick,
}: {
  s: SensorHealth;
  now: number;
  mobile: boolean;
  onPick: () => void;
}) {
  const hb = s.lastHeartbeat;
  const low = !!hb && hb.batteryPercent < 20;
  const weak = hb?.rssi != null && hb.rssi < -85;
  const battery = hb ? (
    <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <span
        role="meter"
        aria-label="Battery"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={hb.batteryPercent}
        style={{
          flex: 1,
          maxWidth: 90,
          height: 6,
          borderRadius: 99,
          background: 'color-mix(in srgb, var(--text) 10%, transparent)',
          overflow: 'hidden',
        }}
      >
        <span
          style={{
            display: 'block',
            height: '100%',
            width: `${Math.max(3, hb.batteryPercent)}%`,
            borderRadius: 99,
            background: low ? 'var(--coral)' : 'var(--mint)',
            transition: 'width .8s var(--ios)',
          }}
        />
      </span>
      <span style={{ ...num, color: low ? 'var(--coral)' : 'var(--text)' }}>
        {hb.batteryPercent}%
      </span>
    </span>
  ) : (
    <span style={{ fontSize: 13, color: 'var(--muted)' }}>—</span>
  );
  const signal = (
    <span
      style={{ fontSize: 13, color: weak ? 'var(--coral)' : 'var(--text)' }}
    >
      {hb?.rssi != null ? signalWord(hb.rssi) : '—'}
    </span>
  );
  const seen = (
    <span style={{ fontSize: 13, color: 'var(--body)' }}>
      {hb ? ago(now, hb.receivedAt) : 'never'}
    </span>
  );
  const label = `${s.deployment?.parkName ?? 'Not deployed'}, ${s.sensor.deviceId}: ${SENSOR_STATUS[s.status].label}`;

  if (mobile) {
    return (
      <button
        type="button"
        className="wm-row"
        aria-label={label}
        onClick={onPick}
        style={{
          ...rowBase,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          padding: '14px 4px',
        }}
      >
        <span
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 10,
            width: '100%',
          }}
        >
          <CameraName s={s} />
          <SensorPill status={s.status} />
        </span>
        <span
          style={{
            display: 'grid',
            gridTemplateColumns: '1.3fr 1fr 1fr',
            gap: 12,
            width: '100%',
            maxWidth: 480,
            alignItems: 'center',
          }}
        >
          {battery}
          {signal}
          {seen}
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      className="wm-row"
      aria-label={label}
      onClick={onPick}
      style={{ ...rowBase, ...COLS, padding: '13px 16px' }}
    >
      <CameraName s={s} />
      <SensorPill status={s.status} style={{ justifySelf: 'start' }} />
      {battery}
      {signal}
      {seen}
      <span style={{ ...num, textAlign: 'right', color: 'var(--body)' }}>
        {s.capturesToday}
      </span>
    </button>
  );
}

const num: CSSProperties = {
  fontSize: 13,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
};

function SensorDrawer({
  id,
  now,
  onClose,
}: {
  id: string;
  now: number;
  onClose: () => void;
}) {
  const { data: me } = useMe();
  const detail = useSensorHealthDetail(id);
  const history = useDeployments(id);
  const recent = useDetections(
    { sensorId: id, pageSize: 5, sort: 'newest' },
    me?.id ?? null,
  );
  const s = detail.data;
  const hb = s?.lastHeartbeat;
  const low = !!hb && hb.batteryPercent < 20;

  return (
    <Drawer label="Sensor details" onClose={onClose}>
      {!s ? (
        detail.isError ? (
          <LoadError what="this sensor" />
        ) : (
          <div
            className="wm-skeleton"
            style={{ height: 200, borderRadius: 22 }}
          />
        )
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
            padding: '10px 10px 0',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <SensorPill
                status={s.status}
                style={{ alignSelf: 'flex-start' }}
              />
              <h2
                style={{
                  margin: 0,
                  fontSize: 32,
                  fontWeight: 500,
                  lineHeight: 1.05,
                }}
              >
                {s.deployment?.parkName ?? 'Not deployed'}
              </h2>
              <span
                style={{
                  fontFamily: 'var(--mono)',
                  fontSize: 12,
                  color: 'var(--muted)',
                }}
              >
                {s.sensor.deviceId}
                {s.deployment ? ` · ${s.deployment.name}` : ''}
              </span>
            </div>
            <CloseButton onClick={onClose} />
          </div>
          {s.alerts.map((a) => (
            <div
              key={a.code}
              role="status"
              style={{
                padding: '14px 16px',
                borderRadius: 18,
                background: 'rgba(181,65,47,0.16)',
                border: '1px solid rgba(224,128,106,0.35)',
                fontSize: 13,
                lineHeight: 1.5,
                color: '#F6C7BC',
              }}
            >
              {alertText(a, s, now)}
            </div>
          ))}
          {s.status === 'unknown' && (
            <div
              style={{
                padding: '14px 16px',
                borderRadius: 18,
                background: 'color-mix(in srgb, var(--text) 6%, transparent)',
                border: '1px solid var(--hairline)',
                fontSize: 13,
                lineHeight: 1.5,
                color: 'var(--body)',
              }}
            >
              This camera has never reported telemetry. Captures still arrive,
              but battery, signal and uptime are unknown until its firmware
              sends heartbeats.
            </div>
          )}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              padding: 16,
              borderRadius: 22,
              background: 'var(--bg)',
            }}
          >
            <span
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 12,
                color: 'var(--muted)',
              }}
            >
              <span>Battery · last 24 h</span>
              <span style={{ fontFamily: 'var(--mono)', color: 'var(--text)' }}>
                {hb ? `${hb.batteryPercent} %` : '—'}
              </span>
            </span>
            <Sparkline
              values={s.batterySeries}
              height={70}
              low={low}
              stroke={2.2}
            />
          </div>
          <Fields
            fields={[
              {
                k: 'Signal',
                v:
                  hb?.rssi != null
                    ? `${signalWord(hb.rssi)} · ${hb.rssi} dBm`
                    : '—',
              },
              {
                k: 'Last heartbeat',
                v: hb
                  ? `${duration((now - Date.parse(hb.receivedAt)) / 1000)} ago`
                  : 'never',
              },
              {
                k: 'Power',
                v: hb
                  ? hb.powerSource === 'solar'
                    ? 'Solar + Li-ion'
                    : 'Battery pack'
                  : '—',
              },
              {
                k: 'Enclosure temp',
                v: hb?.temperatureC != null ? `${hb.temperatureC} °C` : '—',
              },
              {
                k: 'SD used',
                v:
                  hb?.storageUsedPercent != null
                    ? `${hb.storageUsedPercent} %`
                    : '—',
              },
              {
                k: 'Uptime',
                v:
                  hb && hb.uptimeSeconds
                    ? `${Math.round(hb.uptimeSeconds / 86400)} days`
                    : '—',
              },
              { k: 'Captures today', v: String(s.capturesToday) },
            ]}
          />
          <details className="wm-more">
            <summary>Technical details</summary>
            <div style={{ paddingTop: 14 }}>
              <Fields
                fields={[
                  { k: 'Firmware', v: hb?.firmwareVersion ?? '—' },
                  {
                    k: 'Location',
                    v: s.deployment
                      ? `${s.deployment.latitude.toFixed(4)}, ${s.deployment.longitude.toFixed(4)}`
                      : '—',
                  },
                  { k: 'Sensor ID', v: s.sensor.id },
                ]}
              />
            </div>
          </details>
          <section style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 500 }}>
              Deployment history
            </h3>
            {(history.data ?? []).map((dep, i) => (
              <div
                key={dep.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 8,
                  fontSize: 12,
                  padding: '8px 0',
                  borderTop:
                    '1px solid color-mix(in srgb, var(--mint) 8%, transparent)',
                }}
              >
                <span>
                  {dep.name} · {dep.parkName}
                  {i === 0 ? ' (current)' : ''}
                </span>
                <span
                  style={{ fontFamily: 'var(--mono)', color: 'var(--muted)' }}
                >
                  since {fmtDay(dep.installedAt)}
                </span>
              </div>
            ))}
          </section>
          <section
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              paddingBottom: 8,
            }}
          >
            <h3 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 500 }}>
              Recent captures
            </h3>
            {((recent.data?.items ?? []) as Detection[]).map((x) => (
              <div
                key={x.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  fontSize: 12,
                  padding: '7px 0',
                  borderTop:
                    '1px solid color-mix(in srgb, var(--mint) 8%, transparent)',
                }}
              >
                <span
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: '50%',
                    flex: 'none',
                    background:
                      speciesFor(x.speciesLabel)?.color ?? NEUTRAL_COLOR,
                  }}
                />
                <span style={{ flex: 1 }}>
                  {labelOf(x)}
                  {x.confidence != null ? ` · ${x.confidence.toFixed(2)}` : ''}
                </span>
                <span
                  style={{ fontFamily: 'var(--mono)', color: 'var(--muted)' }}
                >
                  {fmtDay(x.capturedAt)} {fmtTime(x.capturedAt)}
                </span>
              </div>
            ))}
            {recent.data && recent.data.total === 0 && (
              <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                No captures yet.
              </span>
            )}
          </section>
        </div>
      )}
    </Drawer>
  );
}

/** Wi-Fi signal in words: what a park administrator needs to know. */
function signalWord(rssi: number): string {
  if (rssi >= -60) return 'Strong';
  if (rssi >= -72) return 'Good';
  if (rssi >= -85) return 'Fair';
  return 'Weak';
}
