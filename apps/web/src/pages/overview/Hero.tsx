import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ImgHTMLAttributes,
} from 'react';
import { useNavigate } from 'react-router';
import { useDetections, useMe } from '../../api/hooks';
import type { AnyDetection } from '../../api/types';
import { useBubbleProps } from '../../components/Bubble';
import { IconChevron, IconPause, IconPlay } from '../../components/icons';
import { useIsMobile, useIsTablet, useReducedMotion } from '../../lib/hooks';
import { speciesFor } from '../../lib/species';
import { hourTod, TOD_WORDS } from '../../lib/sun';
import { sectionStore } from '../../lib/sections';
import { landing, useStore } from '../../lib/store';
import { ago, RANGE_WORDS, type Range } from '../../lib/time';
import { detectionBubble, hourBars } from '../bubbles';
import { FOCUS_NAME } from '../../lib/viewTransition';
import { HERO_ART, type Daylight } from '../../lib/timeTheme';
import { FrameDraw } from './FrameDraw';
import { settleIntro } from './intro';
import type { OverviewData } from './Overview';

const PAD_DESKTOP = 22;

let introPlayed = false;
const INTRO_MS = 1800;
function shouldPlayIntro(): boolean {
  if (introPlayed) return false;
  introPlayed = true;
  if (location.hash) return false;
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function Hero({
  data,
  onRange,
  loading,
}: {
  data: OverviewData;
  onRange: (r: Range) => void;
  loading: boolean;
}) {
  const mobile = useIsMobile();
  const tablet = useIsTablet();
  const pad = mobile ? 8 : PAD_DESKTOP;
  const frame = mobile ? 6 : 10;
  // How far the photo reaches past the framed card, under the frame and the
  // section's padding, ready to be uncovered.
  const edge = pad + frame;
  const [intro, setIntro] = useState(shouldPlayIntro);
  useEffect(() => {
    if (!intro) {
      settleIntro();
      return;
    }
    const t = setTimeout(() => setIntro(false), INTRO_MS + 200);
    return () => clearTimeout(t);
  }, [intro]);
  // The scroll cue waits: only a reader who has lingered needs it.
  const [cue, setCue] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setCue(true), 10_000);
    return () => clearTimeout(t);
  }, []);
  const { summary, species, parks, hourly, rangeLower, range } = data;

  const byHour =
    hourly?.buckets.map((b) => b.sightings) ??
    Array.from({ length: 24 }, () => 0);
  const byTod = { dawn: 0, day: 0, dusk: 0, night: 0 };
  byHour.forEach((c, h) => (byTod[hourTod(h)] += c));
  const peakTod = (Object.keys(byTod) as (keyof typeof byTod)[]).sort(
    (a, b) => byTod[b] - byTod[a],
  )[0];
  const parksActive = parks?.filter((p) => p.sightings > 0) ?? [];
  const spTop = species ?? [];
  const sl = (arr: { speciesLabel: string; sightings: number }[]) =>
    arr.map((s) => ({
      label: s.speciesLabel,
      value: s.sightings,
      photo: speciesFor(s.speciesLabel)?.photo,
    }));

  const animalsB = useBubbleProps(() => ({
    title: `${summary?.sightings ?? 0} sightings`,
    sub: `identified animals · ${rangeLower}`,
    photo: speciesFor(spTop[0]?.speciesLabel)?.photo,
    list: sl(spTop.slice(0, 4)),
    hint: 'SCROLL DOWN TO MEET THEM',
  }));
  const speciesB = useBubbleProps(() => ({
    title: `${spTop.length} species`,
    sub: 'mammals of the city parks',
    list: sl(spTop),
  }));
  const parksB = useBubbleProps(() => ({
    title: `${parksActive.length} green spaces`,
    sub: `${summary?.activeDeployments ?? 0} ESP32 camera traps`,
    list: [...parksActive]
      .sort((a, b) => b.sightings - a.sightings)
      .slice(0, 4)
      .map((p) => ({
        label: p.parkName,
        value: p.sightings,
        photo: speciesFor(p.species[0]?.speciesLabel)?.photo,
      })),
    note: 'Each camera wakes on motion, takes a photo, uploads it and goes back to sleep after milliseconds of radio time.',
  }));
  const peakB = useBubbleProps(() => ({
    title: 'Rush hour',
    sub: 'busiest part of the day',
    color: '#D9775F',
    bars: hourBars(byHour),
    rows: [
      { k: 'Dawn', v: String(byTod.dawn) },
      { k: 'Day', v: String(byTod.day) },
      { k: 'Dusk', v: String(byTod.dusk) },
      { k: 'Night', v: String(byTod.night) },
    ],
  }));

  const statPill: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    padding: '0 8px 1px',
    margin: '2px 0',
    borderRadius: 6,
    border: 0,
    cursor: 'pointer',
    fontSize: 'inherit',
    fontWeight: 500,
    lineHeight: 1.5,
    background: 'var(--frame)',
    color: 'var(--bg)',
    opacity: loading ? 0.6 : 1,
  };

  return (
    <section
      id="wm-top"
      aria-label="Welcome"
      style={
        {
          padding: pad,
          boxSizing: 'border-box',
          position: 'relative',
          '--edge': `${edge}px`,
        } as CSSProperties
      }
    >
      {/* The mint frame is its own layer behind the photo: opening only
          changes what is clipped, so nothing is laid out again mid-scroll.
          Overview writes --open (0 framed, 1 open) and --hp on #wm-top. */}
      {!intro && (
        <div
          aria-hidden="true"
          className="wm-hero-frame"
          style={{
            clipPath: `inset(calc((1 - var(--open, 0)) * ${pad}px) round calc((1 - var(--open, 0)) * ${mobile ? 26 : 36}px))`,
          }}
        />
      )}
      <div style={{ position: 'relative', padding: frame }}>
        {intro && (
          <FrameDraw
            thickness={mobile ? 6 : 10}
            inner={mobile ? 20 : 28}
            radius={mobile ? 26 : 36}
            duration={INTRO_MS}
            onDone={() => setIntro(false)}
          />
        )}
        <div
          style={{
            position: 'relative',
            // On phones the card grows with its content (see the flow
            // wrapper below) instead of using a fixed height.
            ...(mobile
              ? { minHeight: 760 }
              : {
                  height: `clamp(480px, calc(100svh - ${pad * 2 + 20}px), 1100px)`,
                }),
          }}
        >
          <div
            className="wm-hero-bleed"
            style={{
              clipPath: `inset(calc((1 - var(--open, 0)) * var(--edge)) round calc((1 - var(--open, 0)) * ${mobile ? 20 : 28}px))`,
            }}
          >
            <BlendImg
              className="wm-kb"
              daylight={data.daylight}
              layer="forest"
              alt="Aerial photograph of a road curving through dense conifer forest"
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                // Depth: the forest sinks slowly as you scroll away while the
                // title rises faster and slips under the crowns layer.
                translate: '0 calc(var(--hp, 0) * 90px)',
              }}
            />
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: 0,
                background:
                  'linear-gradient(90deg, color-mix(in srgb, var(--shade) 55%, transparent) 0%, color-mix(in srgb, var(--shade) 12%, transparent) 50%, color-mix(in srgb, var(--shade) 62%, transparent) 100%), linear-gradient(0deg, color-mix(in srgb, var(--shade) 94%, transparent) 0%, color-mix(in srgb, var(--shade) 55%, transparent) 28%, color-mix(in srgb, var(--shade) 0%, transparent) 50%)',
              }}
            />
            <div className="wm-hero-box">
              <h1
                className="wm-rise"
                style={{
                  position: 'absolute',
                  translate: '0 calc(var(--hp, 0) * -150px)',
                  zIndex: 2,
                  margin: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  pointerEvents: 'none',
                  fontWeight: 400,
                  ...(mobile
                    ? { left: 22, top: 150 }
                    : { left: tablet ? '9%' : '13%', top: '23%' }),
                }}
              >
                <span
                  style={{
                    letterSpacing: '-0.02em',
                    lineHeight: 1,
                    color: 'var(--title)',
                    marginLeft: mobile ? 4 : 10,
                    fontSize: mobile
                      ? 34
                      : tablet
                        ? 'clamp(26px, min(3.6vw, 6svh), 44px)'
                        : 'clamp(30px, min(4.4vw, 7svh), 66px)',
                  }}
                >
                  the city's
                </span>
                <span
                  style={{
                    fontWeight: 700,
                    letterSpacing: '-0.04em',
                    lineHeight: 0.8,
                    margin: mobile ? '6px 0' : '10px 0 6px',
                    background:
                      'linear-gradient(180deg,var(--title-hi) 0%,var(--title-lo) 100%)',
                    WebkitBackgroundClip: 'text',
                    backgroundClip: 'text',
                    color: 'transparent',
                    fontSize: mobile
                      ? 132
                      : tablet
                        ? 'min(14vw, 30svh)'
                        : 'clamp(110px, min(21vw, 33svh), 320px)',
                  }}
                >
                  WILD
                </span>
                <span
                  style={{
                    letterSpacing: '-0.02em',
                    lineHeight: 1,
                    color: 'var(--title)',
                    alignSelf: 'flex-end',
                    fontSize: mobile
                      ? 30
                      : tablet
                        ? 'clamp(26px, min(3.6vw, 6svh), 44px)'
                        : 'clamp(30px, min(4.4vw, 7svh), 66px)',
                  }}
                >
                  side of Łódź
                </span>
              </h1>
            </div>
            <BlendImg
              className="wm-kb"
              daylight={data.daylight}
              layer="crowns"
              alt=""
              aria-hidden="true"
              style={{
                position: 'absolute',
                translate: '0 calc(var(--hp, 0) * 90px)',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                pointerEvents: 'none',
                zIndex: 3,
                filter: 'brightness(0.86)',
                WebkitMaskImage:
                  'radial-gradient(ellipse 32% 19% at 36% 47%, #000 55%, transparent 100%)',
                maskImage:
                  'radial-gradient(ellipse 32% 19% at 36% 47%, #000 55%, transparent 100%)',
              }}
            />
            {/* As the frame opens, the forest sinks into the page's own
              colour, which is where the next section begins. */}
            <div aria-hidden="true" className="wm-hero-sink" />
          </div>
          {!mobile && <Notch intro={intro} />}
          {!mobile && <Pager />}
          {/* Phones stack the visitor card and the summary in normal flow
              under the title, so they can never overlap; wider screens
              keep the absolute composition (display: contents). */}
          <div
            style={
              mobile
                ? {
                    position: 'relative',
                    zIndex: 4,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 28,
                    padding: '380px 16px 22px',
                  }
                : { display: 'contents' }
            }
          >
            <Spotlight now={data.now} intro={intro} />

            <div
              style={{
                position: mobile ? 'relative' : 'absolute',
                zIndex: 4,
                ...(mobile
                  ? { margin: '0 6px' }
                  : { left: '7%', right: '7%', bottom: 34 }),
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: mobile ? 20 : '28px 56px',
                paddingTop: 22,
                borderTop:
                  '1px solid color-mix(in srgb, var(--text) 40%, transparent)',
              }}
            >
              {!mobile && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    fontFamily: 'var(--mono)',
                    fontSize: 11,
                    letterSpacing: '0.12em',
                    color: 'var(--muted)',
                    flex: 'none',
                    width: 132,
                  }}
                >
                  <span>{summary?.activeDeployments ?? '–'} CAMERA TRAPS</span>
                  <span>{summary?.parks ?? '–'} GREEN SPACES</span>
                </div>
              )}
              {data.offline ? (
                <p
                  role="alert"
                  style={{
                    margin: 0,
                    flex: '1 1 360px',
                    fontWeight: 300,
                    lineHeight: 1.75,
                    color: 'var(--text)',
                    fontSize: mobile ? 15 : 17,
                    maxWidth: 620,
                  }}
                >
                  Our cameras are out of reach right now, so there are no
                  numbers to show.{' '}
                  <button
                    type="button"
                    className="wm-stat"
                    style={statPill}
                    onClick={data.retry}
                  >
                    Try again
                  </button>
                </p>
              ) : (
                <p
                  style={{
                    margin: 0,
                    flex: '1 1 360px',
                    fontWeight: 300,
                    lineHeight: 1.75,
                    color: 'var(--text)',
                    fontSize: mobile ? 15 : 17,
                    maxWidth: 620,
                  }}
                >
                  In the last{' '}
                  <PeriodPill
                    range={range}
                    onRange={onRange}
                    style={statPill}
                  />{' '}
                  our cameras met{' '}
                  <button
                    type="button"
                    className="wm-stat"
                    style={statPill}
                    {...animalsB}
                  >
                    {summary?.sightings ?? '…'} animals
                  </button>{' '}
                  of{' '}
                  <button
                    type="button"
                    className="wm-stat"
                    style={statPill}
                    {...speciesB}
                  >
                    {spTop.length} species
                  </button>{' '}
                  across{' '}
                  <button
                    type="button"
                    className="wm-stat"
                    style={statPill}
                    {...parksB}
                  >
                    {parksActive.length} parks
                  </button>
                  , most of them{' '}
                  <button
                    type="button"
                    className="wm-stat"
                    style={statPill}
                    {...peakB}
                  >
                    {TOD_WORDS[peakTod]}
                  </button>
                  .
                </p>
              )}
              <a
                href="#wm-guide"
                className="wm-hero-hint"
                data-shown={cue || undefined}
                tabIndex={cue ? 0 : -1}
                aria-hidden={cue ? undefined : true}
              >
                <i aria-hidden="true" />
                <span>
                  Meet the residents <em>scroll</em>
                </span>
              </a>
            </div>
          </div>
          {intro && (
            <div
              aria-hidden="true"
              className="wm-intro-veil"
              style={{
                position: 'absolute',
                inset: 0,
                zIndex: 5,
                background: 'var(--bg)',
                pointerEvents: 'none',
                animationDuration: `${INTRO_MS * 0.8}ms`,
              }}
            />
          )}
        </div>
      </div>
    </section>
  );
}

function Notch({ intro }: { intro: boolean }) {
  const land = useStore(landing, (s) => s);
  const islW = land.islandW;
  const nH = 52 + 4;
  const nW = islW + 36;
  const ease = 'cubic-bezier(.32,.72,0,1)';
  return (
    <div
      className={`wm-notch${intro ? ' wm-notch-in' : ''}`}
      aria-hidden="true"
      style={{
        position: 'absolute',
        top: 0,
        left: '50%',
        width: nW,
        height: nH,
        background: 'var(--frame)',
        borderRadius: `0 0 ${nH / 2}px ${nH / 2}px`,
        zIndex: 7,
        transformOrigin: '50% 0',
        transform: `translateX(-50%) scaleY(${land.attached ? 1 : 0})`,
        opacity: land.attached ? 1 : 0,
        transition: `transform .55s ${ease}, opacity .4s ${ease}, width .6s var(--spring)`,
      }}
    />
  );
}

function Pager() {
  const section = useStore(sectionStore, (s) => s.current);
  const items: [string, string][] = [
    ['#wm-top', 'Welcome'],
    ['#wm-guide', 'Field guide'],
    ['#wm-map', 'Map'],
    ['#wm-rhythm', 'Daily rhythm'],
  ];
  return (
    <nav
      aria-label="Sections"
      style={{
        position: 'absolute',
        left: 34,
        top: '50%',
        transform: 'translateY(-50%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        zIndex: 6,
      }}
    >
      {items.map(([href, label], i) => (
        <a
          key={href}
          href={href}
          aria-label={label}
          aria-current={i === section ? 'location' : undefined}
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'flex-end',
            width: 28,
            height: i ? 56 : 28,
            textDecoration: 'none',
            ...(i
              ? {
                  background:
                    'linear-gradient(color-mix(in srgb, var(--text) 50%, transparent),color-mix(in srgb, var(--text) 50%, transparent)) 50% 0 / 1px 38px no-repeat',
                }
              : {}),
          }}
        >
          <span
            style={{
              width: 12,
              height: 12,
              borderRadius: '50%',
              boxSizing: 'border-box',
              border: '2px solid var(--text)',
              marginBottom: 8,
              transition: 'background .4s, transform .5s var(--spring)',
              ...(i === section
                ? { background: 'var(--text)', transform: 'scale(1.3)' }
                : { background: 'transparent' }),
            }}
          />
        </a>
      ))}
    </nav>
  );
}

function Spotlight({ now, intro }: { now: number; intro: boolean }) {
  const mobile = useIsMobile();
  const tablet = useIsTablet();
  const navigate = useNavigate();
  const { data: me } = useMe();
  const { data, isError } = useDetections(
    { pageSize: 8, sort: 'newest', classificationStatus: ['IDENTIFIED'] },
    me?.id ?? null,
  );
  const recent = (data?.items ?? []) as AnyDetection[];
  // Loaded (or failed) with nothing to show: say so instead of a skeleton
  // that never resolves.
  const empty = isError || (!!data && recent.length === 0);
  const [idx, setIdx] = useState(0);
  const n = recent.length;
  // Auto-advance, but never while the person is reading or using the card
  // (hover or keyboard focus inside it), after they press pause, when the tab
  // is hidden, or when they asked for reduced motion (WCAG 2.2.2).
  const reduced = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  // Only announce changes the person made; an auto-rotating live region
  // would make screen readers read a new animal every 9 seconds.
  const [announce, setAnnounce] = useState(false);
  // Wider screens tuck the card into the right edge as a bump: it comes out
  // when pointed at, focused or tapped, and goes back in when left (or on a
  // tap elsewhere, or Escape).
  const drawer = !mobile;
  const [tapped, setTapped] = useState(false);
  const land = useStore(landing, (st) => st);
  const open = !drawer || ((holding || tapped) && land.attached);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tapped) return;
    const away = (e: PointerEvent) => {
      if (!card.current?.contains(e.target as Node)) setTapped(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setTapped(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [tapped]);
  const rotating = !paused && !holding && !reduced && n > 1;
  useEffect(() => {
    if (!rotating) return;
    const t = setInterval(() => {
      if (!document.hidden) setIdx((i) => i + 1);
    }, 9000);
    return () => clearInterval(t);
  }, [rotating]);
  const step = (d: number) => {
    setAnnounce(true);
    setIdx((v) => v + d);
  };
  const i = n ? ((idx % n) + n) % n : 0;
  const rec = recent[i];
  const sp = speciesFor(rec?.speciesLabel);
  const bubble = useBubbleProps(
    rec && !mobile ? () => detectionBubble(rec) : null,
  );
  const btn = tablet ? 28 : 30;
  // Thumbnail size: compact on the hero, a little larger on phones.
  const ph = mobile ? 72 : 60;
  const arrow: CSSProperties = {
    width: btn,
    height: btn,
    flex: 'none',
    borderRadius: '50%',
    border: '1.5px solid color-mix(in srgb, var(--text) 70%, transparent)',
    background: 'transparent',
    color: 'var(--text)',
    cursor: 'pointer',
    display: 'grid',
    placeItems: 'center',
  };

  // Out, the card stays against the edge it grew from.
  const GAP = 0;
  const width = tablet ? 262 : 272;
  /** How much of the card stays out as the bump. */
  const BUMP = 32;
  /** How tall it stands. */
  const TAB = 88;
  // The notch's own motion: one shape that grows out of the edge it is set in.
  const E = 'cubic-bezier(.32,.72,0,1)';
  const panel = (
    // The click only keeps the card out after a tap; keyboard users get the
    // same through onFocus, and every control inside is its own button.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div
      ref={card}
      style={{
        zIndex: 4,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        padding: 14,
        boxSizing: 'border-box',
        borderRadius: '28px 28px 28px 8px',
        background: 'color-mix(in srgb, var(--shade) 66%, transparent)',
        border: '1px solid color-mix(in srgb, var(--mint) 20%, transparent)',
        boxShadow: '0 20px 50px rgba(0,0,0,0.35)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        ...(mobile
          ? { position: 'relative' }
          : {
              position: 'relative',
              width,
              marginRight: GAP,
              // Tucked in, it is pushed back flush against the edge.
              translate: open ? '0px 0px' : `${GAP}px 0px`,
              pointerEvents: 'auto',
              borderRadius: '28px 0 0 8px',
              // Only the bump is there to be reached while it is tucked in.
              clipPath: open
                ? 'inset(-60px -60px -60px -60px round 0px 0px 0px 0px)'
                : `inset(calc(50% - ${TAB / 2}px) 0px calc(50% - ${TAB / 2}px) ${width - BUMP}px round ${BUMP / 2}px 0px 0px ${BUMP / 2}px)`,
              ...(open
                ? {}
                : {
                    background: 'var(--frame)',
                    borderColor: 'var(--frame)',
                    boxShadow: '0 0 0 rgba(0,0,0,0)',
                  }),
              transition: reduced
                ? 'none'
                : `clip-path .55s ${E}, translate .55s ${E}, background-color .55s ${E}, border-color .55s ${E}, box-shadow .55s ${E}`,
            }),
      }}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setHolding(true)}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'mouse') return;
        setHolding(false);
        // A click's own focus or tap must not keep it out once left.
        setTapped(false);
      }}
      onClick={() => drawer && !open && setTapped(true)}
      onFocus={(e) => {
        setHolding(true);
        // Only keyboard focus holds it out; a click's focus is not a reason.
        if (drawer && e.target.matches(':focus-visible')) setTapped(true);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setHolding(false);
          setTapped(false);
        }
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          ...(drawer
            ? {
                opacity: open ? 1 : 0,
                transition: reduced ? 'none' : `opacity .4s ${E}`,
              }
            : {}),
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span
            style={{
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              fontFamily: 'var(--mono)',
              fontSize: 10,
              letterSpacing: '0.16em',
              color: 'var(--mint)',
            }}
          >
            {/* Two deliberate lines: the pause button leaves no room for one. */}
            <span>LATEST VISITORS</span>
            {n > 0 && (
              <span style={{ color: 'var(--muted)' }}>
                {String(i + 1).padStart(2, '0')} / {String(n).padStart(2, '0')}
              </span>
            )}
          </span>
          <span style={{ display: 'flex', gap: 6, flex: 'none' }}>
            {!reduced && n > 1 && (
              <button
                type="button"
                className="wm-arrowbtn"
                aria-label={
                  paused
                    ? 'Resume rotating visitors'
                    : 'Pause rotating visitors'
                }
                aria-pressed={paused}
                onClick={() => setPaused((v) => !v)}
                style={arrow}
              >
                {paused ? <IconPlay /> : <IconPause />}
              </button>
            )}
            {n > 1 && (
              <button
                type="button"
                className="wm-arrowbtn"
                aria-label="Previous visitor"
                onClick={() => step(-1)}
                style={arrow}
              >
                <IconChevron dir="left" />
              </button>
            )}
            {n > 1 && (
              <button
                type="button"
                className="wm-arrowbtn"
                aria-label="Next visitor"
                onClick={() => step(1)}
                style={arrow}
              >
                <IconChevron />
              </button>
            )}
          </span>
        </div>
        <button
          type="button"
          disabled={!rec}
          aria-label={
            rec
              ? `${rec.speciesLabel} near ${rec.parkName}, ${ago(now, rec.capturedAt)}. Open in the journal`
              : empty
                ? 'No recent visitors to show'
                : 'Loading the latest visitor'
          }
          onClick={(e) => {
            if (!rec) return;
            // Let this thumbnail fly into the Journal drawer's header.
            const img = e.currentTarget.querySelector('img');
            if (img) img.style.viewTransitionName = FOCUS_NAME;
            void navigate(`/journal?id=${rec.id}`);
          }}
          {...bubble}
          style={{
            display: 'flex',
            gap: 14,
            alignItems: 'center',
            padding: 0,
            border: 0,
            background: 'transparent',
            cursor: 'pointer',
            textAlign: 'left',
            color: 'var(--text)',
            minHeight: ph,
          }}
        >
          {sp ? (
            <img
              src={sp.photo}
              alt={sp.alt}
              style={{
                width: ph,
                height: ph,
                borderRadius: '18px 18px 18px 4px',
                objectFit: 'cover',
                flex: 'none',
                boxShadow: '0 12px 30px rgba(0,0,0,0.45)',
              }}
            />
          ) : empty ? (
            <span
              style={{
                fontSize: 14,
                lineHeight: 1.5,
                color: 'var(--label)',
              }}
            >
              {isError
                ? 'Can’t reach the cameras right now.'
                : 'No visitors in this period yet.'}
            </span>
          ) : (
            <span
              className="wm-skeleton"
              style={{
                width: ph,
                height: ph,
                borderRadius: '18px 18px 18px 4px',
                flex: 'none',
              }}
            />
          )}
          {rec && (
            <span
              aria-live={announce ? 'polite' : 'off'}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 3,
                minWidth: 0,
              }}
            >
              <span style={{ fontSize: 18, fontWeight: 500, lineHeight: 1.15 }}>
                {rec.speciesLabel}
              </span>
              <span style={{ fontSize: 13, color: 'var(--label)' }}>
                near {rec.parkName}
              </span>
              <span
                style={{
                  fontFamily: 'var(--mono)',
                  fontSize: 11,
                  color: 'var(--mint)',
                }}
              >
                {ago(now, rec.capturedAt)} · {rec.timeOfDay}
              </span>
            </span>
          )}
        </button>
      </div>
    </div>
  );
  if (!drawer) return panel;
  // The card's edge clips it: only what has grown out of the edge shows.
  return (
    <div
      style={{
        position: 'absolute',
        zIndex: 4,
        top: 0,
        bottom: 0,
        right: 0,
        width: width + GAP + 60,
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        pointerEvents: 'none',
      }}
    >
      <div
        className={intro ? 'wm-bump-in' : undefined}
        // The notch's own code: the border holds it while the page is at the
        // top, and lets it go (and takes it back) with the same snap.
        style={{
          position: 'relative',
          flex: 'none',
          transformOrigin: '100% 50%',
          transform: `scaleX(${land.attached ? 1 : 0})`,
          opacity: land.attached ? 1 : 0,
          transition: reduced
            ? 'none'
            : 'transform .55s cubic-bezier(.32,.72,0,1), opacity .4s cubic-bezier(.32,.72,0,1)',
        }}
      >
        {/* The flares go as the bump becomes the card. */}
        <span
          aria-hidden="true"
          className="wm-bump"
          style={
            {
              '--bump': `${BUMP}px`,
              position: 'absolute',
              right: 0,
              top: `calc(50% - ${TAB / 2}px)`,
              width: BUMP,
              height: TAB,
              pointerEvents: 'none',
              opacity: open ? 0 : 1,
              transition: reduced ? 'none' : `opacity .4s ${E}`,
            } as CSSProperties
          }
        />
        {panel}
      </div>
      {/* The picture is not part of what scrolls in and out (it would be
          squashed with it): it rides the edge instead, and fades. */}
      {!intro && (
        <span
          aria-hidden="true"
          className="wm-bump-thumb"
          data-spin={(holding && !open) || undefined}
          style={{
            position: 'absolute',
            right: 0,
            top: `calc(50% - ${TAB / 2}px)`,
            width: BUMP,
            height: TAB,
            display: 'grid',
            placeItems: 'center',
            pointerEvents: 'none',
            transform: `translateX(${land.attached ? 0 : BUMP / 2}px)`,
            opacity: land.attached && !open ? 1 : 0,
            transition: reduced
              ? 'none'
              : `transform .55s ${E}, opacity .4s ${E}`,
          }}
        >
          <span className="wm-bump-ring">
            {sp ? (
              <img
                src={sp.photo}
                alt=""
                style={{
                  display: 'block',
                  width: 20,
                  height: 20,
                  borderRadius: '50%',
                  objectFit: 'cover',
                }}
              />
            ) : (
              <IconChevron dir="left" />
            )}
          </span>
        </span>
      )}
    </div>
  );
}

const PERIODS: Range[] = ['24h', '7d', '30d'];

/** The inline "7 days" pill: a small menu of periods instead of a blind cycle. */
function PeriodPill({
  range,
  onRange,
  style,
}: {
  range: Range;
  onRange: (r: Range) => void;
  style: CSSProperties;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    root.current
      ?.querySelector<HTMLButtonElement>('[aria-checked="true"]')
      ?.focus();
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <span ref={root} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Period: ${RANGE_WORDS[range]}. Change period`}
        className="wm-stat"
        onClick={() => setOpen((v) => !v)}
        style={style}
      >
        {RANGE_WORDS[range]}
        <span
          aria-hidden="true"
          style={{
            display: 'inline-flex',
            transition: 'transform .35s var(--ios)',
            transform: open ? 'rotate(180deg)' : 'none',
          }}
        >
          <IconChevron dir="down" size={13} />
        </span>
      </button>
      {open && (
        <span
          role="menu"
          aria-label="Period"
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              close();
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const items = Array.from(
                root.current?.querySelectorAll<HTMLButtonElement>(
                  '[role="menuitemradio"]',
                ) ?? [],
              );
              const at = items.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              const next =
                (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) %
                items.length;
              items[next]?.focus();
            }
          }}
          className="wm-ddin"
          style={{
            position: 'absolute',
            left: 0,
            bottom: 'calc(100% + 8px)',
            zIndex: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            minWidth: 150,
            padding: 6,
            borderRadius: 16,
            background: 'color-mix(in srgb, var(--shade) 92%, transparent)',
            border: '1px solid var(--hairline)',
            boxShadow: '0 18px 40px -12px rgba(0,0,0,0.7)',
            backdropFilter: 'blur(14px)',
            WebkitBackdropFilter: 'blur(14px)',
            transformOrigin: 'bottom left',
          }}
        >
          {PERIODS.map((r) => (
            <button
              key={r}
              type="button"
              role="menuitemradio"
              aria-checked={r === range}
              className="wm-opt"
              onClick={() => {
                onRange(r);
                close();
              }}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                height: 38,
                padding: '0 12px',
                border: 0,
                borderRadius: 11,
                cursor: 'pointer',
                fontSize: 14,
                textAlign: 'left',
                background: r === range ? 'var(--mint)' : 'transparent',
                color: r === range ? 'var(--bg)' : 'var(--text)',
                fontWeight: r === range ? 500 : 400,
              }}
            >
              Last {RANGE_WORDS[r]}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

/**
 * The hero photo at this point of the daylight cycle: the `from` look at full
 * strength with the `to` look laid over it at opacity `t` (both relit
 * versions of the same aerial, see lib/timeTheme.ts). Layers are keyed by
 * file, so as the day moves on a photo keeps its element and only its
 * opacity changes; the fade between minute steps is a CSS transition.
 * A layer that joins mid-way picks up the slow Ken Burns zoom from one
 * already on screen, so every layer stays registered.
 */
function BlendImg({
  daylight: { from, to, t },
  layer,
  alt,
  style,
  ...rest
}: ImgHTMLAttributes<HTMLImageElement> & {
  daylight: Daylight;
  layer: 'forest' | 'crowns';
}) {
  const layers = [{ src: HERO_ART[from][layer], opacity: 1 }];
  if (to !== from && t > 0)
    layers.push({ src: HERO_ART[to][layer], opacity: t });
  const kb = (el: Element | null | undefined) =>
    el
      ?.getAnimations()
      .find((a) => (a as CSSAnimation).animationName === 'wm-kb');
  return (
    <>
      {layers.map(({ src, opacity }, i) => (
        <img
          key={src}
          ref={(el) => {
            if (!el) return;
            const other = [
              ...(el.parentElement?.querySelectorAll('img[data-kb]') ?? []),
            ].find((x) => x !== el);
            const from = kb(other);
            const mine = kb(el);
            if (from && mine && mine.currentTime !== from.currentTime)
              mine.currentTime = from.currentTime;
          }}
          data-kb=""
          {...rest}
          alt={i === 0 ? alt : ''}
          aria-hidden={i > 0 || rest['aria-hidden']}
          src={src}
          style={{ ...style, opacity, transition: 'opacity 2.4s ease' }}
        />
      ))}
    </>
  );
}
