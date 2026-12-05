import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  useHourly,
  useParkStats,
  useSpeciesStats,
  useSummary,
} from '../../api/hooks';
import type {
  HourlyActivity,
  ParkStats,
  SpeciesStats,
  StatsSummary,
} from '../../api/types';
import { useIsMobile, useNow, useReducedMotion } from '../../lib/hooks';
import { useSectionPeek, type PageSection } from '../../lib/sections';
import { landing } from '../../lib/store';
import { siteDaylight, type Daylight } from '../../lib/timeTheme';
import { rangeFrom, RANGE_WORDS, type Range } from '../../lib/time';
import { Footer } from '../../shell/Chrome';
import { Guide } from './Guide';
import { Hero } from './Hero';
import { MapSection } from './MapSection';
import { Rhythm } from './Rhythm';

const SECTIONS: PageSection[] = [
  { id: 'wm-top', title: 'Welcome', photo: '/assets/hero-forest.jpg' },
  { id: 'wm-guide', title: 'Field guide', photo: '/assets/sp-fox.jpg' },
  { id: 'wm-map', title: 'Where they move', photo: '/assets/sp-badger.jpg' },
  { id: 'wm-rhythm', title: 'The daily rhythm', photo: '/assets/sp-hare.jpg' },
];

export interface OverviewData {
  range: Range;
  rangeLower: string;
  now: number;
  /** Where the daylight cycle is: which two looks to blend, and how far. */
  daylight: Daylight;
  summary: StatsSummary | undefined;
  species: SpeciesStats[] | undefined;
  parks: ParkStats[] | undefined;
  hourly: HourlyActivity | undefined;
  /** True when the stats could not be loaded: show no numbers rather than
   * zeros that read as "no animals". */
  offline: boolean;
  retry: () => void;
}

export function Overview() {
  const mobile = useIsMobile();
  const now = useNow(60_000);
  const daylight = siteDaylight(now);
  const [range, setRange] = useState<Range>('7d');
  const from = rangeFrom(range, now);
  const summary = useSummary({ from });
  const species = useSpeciesStats({ from });
  const parks = useParkStats({ from });
  const hourly = useHourly({ from });

  // Scroll progress is written straight to CSS variables (--hp on the hero,
  // --gp on the field guide) instead of React state, so scrolling never
  // re-renders the page. Reduced motion pins both to 0.
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  const [seen, setSeen] = useState<Record<number, boolean>>({ 0: true });

  useSectionPeek(SECTIONS);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const i = SECTIONS.findIndex((s) => s.id === e.target.id);
          if (i > 0) setSeen((s) => (s[i] ? s : { ...s, [i]: true }));
          io.unobserve(e.target);
        }
      },
      { rootMargin: '0px 0px 8% 0px' },
    );
    SECTIONS.slice(1).forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, []);

  // Keep the scroll handler's copy current, and re-measure when the
  // reduced-motion setting flips mid-session.
  useEffect(() => {
    reducedRef.current = reduced;
    window.dispatchEvent(new Event('scroll'));
  }, [reduced]);

  useEffect(() => {
    landing.set({ active: true, attached: true });
    let raf = 0;

    const measure = () => {
      raf = 0;
      const y = window.scrollY;
      const vh = window.innerHeight;
      const still = reducedRef.current;
      const hero = document.getElementById('wm-top');
      if (hero) {
        const hp = still
          ? 0
          : Math.min(1, Math.max(0, y / (hero.offsetHeight || vh)));
        hero.style.setProperty('--hp', hp.toFixed(4));
      }

      const g = document.getElementById('wm-guide');
      if (g) {
        const r = g.getBoundingClientRect();
        if (still) g.style.setProperty('--gp', '0');
        else if (r.bottom > -200 && r.top < vh + 200) {
          const gp = Math.max(
            -1.2,
            Math.min(1.2, (vh / 2 - (r.top + r.height / 2)) / vh),
          );
          g.style.setProperty('--gp', gp.toFixed(4));
        }
      }

      const { attached } = landing.get();
      if (attached && y > 40) landing.set({ attached: false });
      else if (!attached && y < 20) landing.set({ attached: true });
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    const first = setTimeout(() => {
      const target = location.hash
        ? document.getElementById(location.hash.slice(1))
        : null;
      target?.scrollIntoView({ behavior: 'instant' as ScrollBehavior });
      measure();
    }, 400);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      cancelAnimationFrame(raf);
      clearTimeout(first);
      landing.set({ active: false });
    };
  }, []);

  const data: OverviewData = {
    range,
    rangeLower: `last ${RANGE_WORDS[range]}`,
    now,
    daylight,
    summary: summary.data,
    species: species.data,
    parks: parks.data,
    hourly: hourly.data,
    offline:
      summary.isError || species.isError || parks.isError || hourly.isError,
    retry: () => {
      void summary.refetch();
      void species.refetch();
      void parks.refetch();
      void hourly.refetch();
    },
  };

  const sectionStyle: CSSProperties = {
    maxWidth: 1360,
    margin: '0 auto',
    boxSizing: 'border-box',
    padding: mobile ? '40px 16px' : '60px 40px',
  };
  const secCls = (i: number) => (seen[i] ? 'wm-sec-in' : 'wm-sec-wait');

  return (
    <div>
      <Hero data={data} onRange={setRange} loading={summary.isPending} />
      <section
        id="wm-guide"
        aria-label="Field guide"
        className={secCls(1)}
        style={sectionStyle}
      >
        <Guide data={data} />
      </section>
      <section
        id="wm-map"
        aria-label="Where they move"
        className={secCls(2)}
        // Above the pond, which reaches up behind it.
        style={{ ...sectionStyle, position: 'relative', zIndex: 1 }}
      >
        <MapSection data={data} />
      </section>
      <section
        id="wm-rhythm"
        aria-label="Daily rhythm"
        style={{
          ...sectionStyle,
          // The pond behind the clock is full-bleed and fades in behind the
          // map, so the section only needs side padding; the tight top
          // margin keeps the clock close to the map.
          margin: `${mobile ? -24 : -36}px auto 0`,
          padding: mobile ? '0 16px' : '0 40px',
        }}
      >
        <Rhythm data={data} />
      </section>
      <Footer />
    </div>
  );
}

export const h2Style = (mobile: boolean): CSSProperties => ({
  margin: 0,
  fontWeight: 500,
  letterSpacing: '-0.03em',
  lineHeight: 0.98,
  color: 'var(--text)',
  fontSize: mobile ? 44 : 68,
});
