import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from 'react';
import { useNavigate } from 'react-router';
import { useEscape } from '../../lib/hooks';
import { parkFor, parkLook } from '../../lib/parks';
import type { Daylight } from '../../lib/timeTheme';
import type { TimeOfDay } from '../../api/types';
import { fieldNotes, USUALLY, type FieldNote } from './clearing';
import type { OverviewData } from './Overview';

/**
 * The cutouts (public/assets/cut-<key>-<look>.webp): their pixel size, and
 * where the bottom starts fading into the grass. Where each one stands is in
 * global.css (.wm-cl-<key>), because it changes with the section's width.
 * The order is left to right, which is also the keyboard order.
 */
const CUTOUTS: { key: string; w: number; h: number; fade: number }[] = [
  { key: 'marten', w: 554, h: 426, fade: 88 },
  { key: 'hare', w: 391, h: 315, fade: 90 },
  { key: 'fox', w: 526, h: 323, fade: 93 },
  { key: 'deer', w: 664, h: 866, fade: 98 },
  { key: 'hedgehog', w: 466, h: 346, fade: 88 },
  { key: 'squirrel', w: 678, h: 494, fade: 80 },
  { key: 'boar', w: 463, h: 366, fade: 92 },
  { key: 'badger', w: 648, h: 297, fade: 80 },
];

const WOOD = parkFor('Arturówek')!;

export function Guide({ data }: { data: OverviewData }) {
  const navigate = useNavigate();
  const [sel, setSel] = useState<string | null>(null);
  const notes = fieldNotes(data.species, data.offline);
  const current = notes.find((n) => n.species.key === sel);

  // How the press that is about to become a click started. On touch, a tap
  // also focuses the button (which selects it) before the click arrives, so
  // "was it already selected?" has to be read at pointerdown.
  const press = useRef({ touch: false, wasSelected: false });

  useEscape(sel !== null, () => setSel(null));

  // A tap on empty ground puts the animals back to rest. Listening on the
  // stage (not the document) is also what makes iOS Safari report the tap.
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onClick = (e: Event) => {
      if (!(e.target as Element).closest('.wm-cl-animal, .wm-cl-note'))
        setSel(null);
    };
    el.addEventListener('click', onClick);
    return () => el.removeEventListener('click', onClick);
  }, []);

  const pick = (e: MouseEvent, key: string, label: string) => {
    const { touch, wasSelected } = press.current;
    press.current = { touch: false, wasSelected: false };
    // detail 0 is a keyboard click: the animal is already lit by focus.
    if (e.detail !== 0 && touch && !wasSelected) {
      setSel(key);
      return;
    }
    void navigate(`/journal?species=${encodeURIComponent(label)}`);
  };

  return (
    <div className="wm-clearing">
      <div className="wm-cl-stage" ref={stage}>
        <div className="wm-cl-intro">
          <h2>
            Who shares
            <br />
            the parks
            <br />
            <span>with us</span>
          </h2>
          <p>
            Eight mammals that share the city's parks, drawn here to their
            relative sizes. Hover or tap one to bring it into the light.
          </p>
        </div>

        <div className="wm-cl-ground">
          <div className="wm-cl-wood" aria-hidden="true">
            <Blend
              daylight={data.daylight}
              src={(look) => parkLook(WOOD, look).photo}
            />
          </div>
          <div className="wm-cl-mist" aria-hidden="true" />
          <div className="wm-cl-mist wm-cl-mist-low" aria-hidden="true" />
          {CUTOUTS.map((c, i) => {
            const n = notes.find((x) => x.species.key === c.key)!;
            const { label } = n.species;
            const state = !sel ? '' : sel === c.key ? ' is-lit' : ' is-dim';
            return (
              <button
                key={c.key}
                type="button"
                className={`wm-cl-animal wm-cl-${c.key}${state}`}
                aria-label={`${label}, ${spoken(n, data.rangeLower)}. Open in the journal`}
                style={{ animationDelay: `${i * 90}ms` }}
                onPointerEnter={(e) =>
                  e.pointerType === 'mouse' && setSel(c.key)
                }
                onPointerLeave={(e) =>
                  e.pointerType === 'mouse' && setSel(null)
                }
                onPointerDown={(e) => {
                  press.current = {
                    touch: e.pointerType !== 'mouse',
                    wasSelected: sel === c.key,
                  };
                }}
                onFocus={() => setSel(c.key)}
                onBlur={() => setSel((s) => (s === c.key ? null : s))}
                onClick={(e) => pick(e, c.key, label)}
              >
                <span className="wm-cl-shadow" aria-hidden="true" />
                {/* Two wrappers: the glow (filter) goes outside the bottom
                    fade (mask), or the mask would cut the glow off. */}
                <span className="wm-cl-cut">
                  <span
                    className="wm-cl-layers"
                    style={
                      {
                        aspectRatio: `${c.w} / ${c.h}`,
                        '--fade': `${c.fade}%`,
                      } as CSSProperties
                    }
                  >
                    <Blend
                      daylight={data.daylight}
                      src={(look) => `/assets/cut-${c.key}-${look}.webp`}
                      seeThrough
                    />
                  </span>
                </span>
                <span className="wm-cl-tag" aria-hidden="true">
                  {label}
                  {/* Words, unlike a count, get their own line on phones. */}
                  <b className={n.sightings ? undefined : 'wm-cl-words'}>
                    {n.tag}
                  </b>
                </span>
              </button>
            );
          })}
        </div>

        <div className="wm-cl-note" aria-live="polite">
          {current ? (
            <Note
              key={current.species.key}
              note={current}
              total={notes.length}
              rangeLower={data.rangeLower}
              offline={data.offline}
            />
          ) : (
            <p className="wm-cl-hint">Tap an animal to read its field note.</p>
          )}
        </div>
      </div>
    </div>
  );
}

/** The sighting count as a phrase, for the button's accessible name. */
function spoken(n: FieldNote, rangeLower: string): string {
  if (n.sightings === undefined) return n.tag === '…' ? 'loading' : n.tag;
  return n.sightings
    ? `${n.sightings} ${n.sightings === 1 ? 'sighting' : 'sightings'} in the ${rangeLower}`
    : 'not seen lately';
}

/**
 * A picture at this point of the daylight cycle: the `from` look with the
 * `to` look over it. Only those one or two files are ever loaded.
 *
 * An opaque photo just stacks `to` at opacity t over a solid `from`. A cutout
 * has soft see-through edges, which would add up and thicken mid-blend, so
 * its two layers get 1-t and t and are summed (plus-lighter in global.css).
 */
function Blend({
  daylight: { from, to, t },
  src,
  seeThrough = false,
}: {
  daylight: Daylight;
  src: (look: TimeOfDay) => string;
  seeThrough?: boolean;
}) {
  const blending = to !== from && t > 0 && src(to) !== src(from);
  const layers = [
    { url: src(from), opacity: blending && seeThrough ? 1 - t : 1 },
  ];
  if (blending) layers.push({ url: src(to), opacity: t });
  return (
    <>
      {layers.map(({ url, opacity }) => (
        <img key={url} src={url} alt="" loading="lazy" style={{ opacity }} />
      ))}
    </>
  );
}

function Note({
  note: n,
  total,
  rangeLower,
  offline,
}: {
  note: FieldNote;
  total: number;
  rangeLower: string;
  offline: boolean;
}) {
  const max = Math.max(1, ...n.hourly);
  const two = (v: number) => String(v).padStart(2, '0');
  return (
    <div className="wm-cl-fact">
      <p className="wm-cl-rank">
        {offline
          ? 'No data: the cameras are out of reach'
          : n.rank
            ? `${two(n.rank)} of ${two(total)} by sightings, ${rangeLower}`
            : n.sightings === 0
              ? `Not seen in the ${rangeLower}`
              : 'Loading sightings…'}
      </p>
      <div>
        <h3>{n.species.label}</h3>
        <p className="wm-cl-latin">{n.species.latin}</p>
      </div>
      <p className="wm-cl-text">{n.species.note}</p>
      <dl>
        <div className="wm-cl-count">
          <dt>sightings</dt>
          <dd>{n.sightings ?? (offline ? 'no data' : '…')}</dd>
        </div>
        <div>
          <dt>usually active</dt>
          <dd>{USUALLY[n.species.act]}</dd>
        </div>
        <div>
          <dt>seen most</dt>
          <dd>{n.topPark ?? (offline ? 'no data' : '—')}</dd>
        </div>
      </dl>
      {/* No chart without data: 24 flat bars would read as "never seen". */}
      {n.sightings !== undefined && (
        <div>
          <div
            className="wm-cl-bars"
            role="img"
            aria-label={
              n.busiest === undefined
                ? 'No sightings at any hour of the day'
                : `Sightings by hour of day, busiest at ${two(n.busiest)}:00`
            }
          >
            {n.hourly.map((v, h) => (
              <span
                key={h}
                style={{
                  height: `${Math.max(4, (v / max) * 100)}%`,
                  opacity: v ? 0.9 : 0.25,
                }}
              />
            ))}
          </div>
          <div className="wm-cl-axis" aria-hidden="true">
            <span>00</span>
            <span>06</span>
            <span>12</span>
            <span>18</span>
            <span>24</span>
          </div>
        </div>
      )}
      <p className="wm-cl-go">
        <span className="wm-cl-mouse">Click the animal</span>
        <span className="wm-cl-touch">Tap the animal again</span> to open its
        sightings in the journal.
      </p>
    </div>
  );
}
