import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  Route,
  Routes,
  useLocation,
  useNavigate,
  type Location,
} from 'react-router';
import { useMe } from '../api/hooks';
import { Loader } from '../components/Loader';
import { eyebrow } from '../components/ui';
import { useSignIn } from '../components/SignIn';
import { useIsMobile, useViewportWidth } from '../lib/hooks';
import { landing, useStore } from '../lib/store';
import { Journal } from '../pages/journal/Journal';
import { Overview } from '../pages/overview/Overview';
import { Sensors } from '../pages/Sensors';
import { StaffOnly } from '../pages/StaffOnly';
import { System } from '../pages/System';
import { Account, Backdrop, Brand } from './Chrome';
import { fitChrome } from './chromeFit';
import { Island } from './Island';
import { isKnownPath, PAGE_ORDER, pageForPath } from './pages';
import { canTransition, withViewTransition } from '../lib/viewTransition';
import { useDaylight, useDaylightPalette } from '../lib/timeTheme';

const Live = lazy(() => import('../pages/live/Live'));

type Dir = 'fwd' | 'back';
export type LivePhase = 'enter' | 'in' | 'out';

export function Layout() {
  const location = useLocation();
  const navigate = useNavigate();
  const mobile = useIsMobile();
  const { data: me, isPending: mePending } = useMe();
  const { openSignIn } = useSignIn();
  const isLivePath = location.pathname === '/live';
  // The whole site follows the sun: every page reads the palette tokens.
  useDaylightPalette(useDaylight());

  const [shown, setShown] = useState<Location>(() =>
    isLivePath
      ? { ...location, pathname: '/', search: '', hash: '' }
      : location,
  );
  const [leaving, setLeaving] = useState<Dir | null>(null);
  const [dir, setDir] = useState<Dir>('fwd');
  const [entered, setEntered] = useState<string | null>(() => shown.pathname);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const vtTo = useRef<string | null>(null);

  useEffect(() => {
    if (isLivePath) return;
    if (location.pathname === shown.pathname) {
      if (location.search !== shown.search || location.hash !== shown.hash)
        setShown(location);
      return;
    }
    const from = PAGE_ORDER.indexOf(pageForPath(shown.pathname));
    const to = PAGE_ORDER.indexOf(pageForPath(location.pathname));
    const d: Dir = to >= from ? 'fwd' : 'back';
    // Preferred path: a View Transition. The browser animates snapshots on
    // the GPU (see ::view-transition rules in global.css), so there is no
    // 200 ms hold and no live blur on a page full of maps. The fixed chrome
    // has its own view-transition-name and stays put.
    if (canTransition()) {
      if (vtTo.current === location.key) return;
      vtTo.current = location.key;
      const next = location;
      withViewTransition(
        () => {
          setEntered(next.pathname);
          setShown(next);
          window.scrollTo(0, 0);
        },
        {
          kind: d,
          // Wait for a deep-linked drawer so its photo can morph in.
          ready: () =>
            !new URLSearchParams(next.search).has('id') ||
            !!document.querySelector('[role="dialog"] img'),
        },
      );
      return;
    }
    setLeaving(d);
    setDir(d);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setShown(location);
      setLeaving(null);
      window.scrollTo(0, 0);
    }, 200);
    return () => clearTimeout(timer.current);
  }, [location, isLivePath, shown]);

  const [livePhase, setLivePhase] = useState<LivePhase | null>(null);
  const liveAllowed = isLivePath && !!me;
  useEffect(() => {
    if (liveAllowed) {
      setLivePhase('enter');
      const t = setTimeout(() => setLivePhase('in'), 60);
      return () => clearTimeout(t);
    }
    setLivePhase((p) => (p ? 'out' : null));
    const t = setTimeout(() => setLivePhase(null), 950);
    return () => clearTimeout(t);
  }, [liveAllowed]);

  const backPath = `${shown.pathname}${shown.search}`;
  const exitLive = useCallback(() => navigate(backPath), [navigate, backPath]);

  useEffect(() => {
    if (isLivePath && !mePending && !me)
      openSignIn('/live', () => navigate(backPath, { replace: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLivePath, mePending, me]);

  const page = pageForPath(shown.pathname);
  const lost = !isKnownPath(shown.pathname);
  const landingActive = useStore(landing, (s) => s.active);
  const onLanding =
    page === 'overview' &&
    !lost &&
    !leaving &&
    livePhase !== 'in' &&
    landingActive;
  const liveIn = livePhase === 'in';
  const width = useViewportWidth();
  const fit = mobile
    ? { islandCompact: false, cornersCompact: false }
    : fitChrome(width, !!me, onLanding);

  return (
    <div
      style={{
        position: 'relative',
        minHeight: '100vh',
        width: '100%',
        // 'clip', not 'hidden': hidden would make this div a scroll container
        // and break scroll-driven animations (view()) on the sections.
        overflowX: 'clip',
        ...(livePhase ? { height: '100vh', overflow: 'hidden' } : {}),
      }}
    >
      <a href="#main" className="wm-skip">
        Skip to content
      </a>
      <Backdrop />
      <Brand onLanding={onLanding} compact={fit.cornersCompact} />
      <Account onLanding={onLanding} compact={fit.cornersCompact} />
      <Island
        compact={fit.islandCompact}
        page={lost ? null : page}
        isLive={liveAllowed}
        leaving={!!leaving}
        exitLive={exitLive}
      />

      <main
        id="main"
        tabIndex={-1}
        style={{
          outline: 'none',
          position: 'relative',
          zIndex: 1,
          display: 'block',
          transformOrigin: `50% ${mobile ? '100%' : '0'}`,
          transition:
            'transform 1.1s cubic-bezier(.77,0,.18,1), filter 1.1s ease, opacity 1.1s ease',
          ...(liveIn
            ? {
                transform: 'scale(1.05)',
                filter: 'blur(10px) brightness(.5)',
                opacity: 0.35,
              }
            : {}),
        }}
        aria-hidden={liveIn || undefined}
      >
        <div
          key={shown.pathname}
          className={
            leaving
              ? `wm-pg-out-${leaving}`
              : entered === shown.pathname
                ? undefined
                : `wm-pg-in-${dir}`
          }
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget && !leaving)
              setEntered(shown.pathname);
          }}
        >
          <Routes location={shown}>
            <Route path="/" element={<Overview />} />
            <Route path="/journal" element={<Journal />} />
            <Route
              path="/sensors"
              element={
                <StaffOnly what="Sensor health" next="/sensors">
                  <Sensors />
                </StaffOnly>
              }
            />
            <Route
              path="/system"
              element={
                <StaffOnly what="The capture pipeline" next="/system">
                  <System />
                </StaffOnly>
              }
            />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </div>
      </main>

      {livePhase && (
        <Suspense
          fallback={
            <div style={{ position: 'fixed', inset: 0, zIndex: 40 }}>
              <Loader overlay label="Loading the live canopy" />
            </div>
          }
        >
          <Live phase={livePhase} onExit={exitLive} />
        </Suspense>
      )}
    </div>
  );
}

function NotFound() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const mobile = useIsMobile();
  const [stamp] = useState(() =>
    new Date().toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }),
  );
  const hud: CSSProperties = {
    position: 'absolute',
    fontFamily: 'var(--mono)',
    fontSize: 11,
    letterSpacing: '0.16em',
    color: 'rgba(242,241,236,0.78)',
    textTransform: 'uppercase',
  };
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: mobile ? '96px 16px 120px' : '140px 32px 80px',
      }}
    >
      <figure
        style={{
          margin: 0,
          position: 'relative',
          width: 'min(880px, 100%)',
          aspectRatio: mobile ? '4 / 5' : '16 / 9',
          borderRadius: 28,
          overflow: 'hidden',
          background: 'var(--panel)',
          boxShadow: '0 50px 100px -40px rgba(0,0,0,0.85)',
        }}
      >
        {/* An empty camera-trap frame: the trail is there, nobody is on it. */}
        <img
          src="/assets/hab-lagiewniki.jpg"
          alt=""
          className="wm-trap"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            filter: 'grayscale(0.85) contrast(1.1) brightness(0.62)',
          }}
        />
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            background:
              'radial-gradient(ellipse 75% 70% at 50% 45%, transparent 30%, color-mix(in srgb, var(--shade) 85%, transparent) 100%)',
          }}
        />
        <span aria-hidden="true" className="wm-trap-frame" />
        <span aria-hidden="true" style={{ ...hud, top: 22, left: 26 }}>
          <span className="wm-rec" /> Cam 404
        </span>
        <span aria-hidden="true" style={{ ...hud, top: 22, right: 26 }}>
          {stamp}
        </span>
        <figcaption
          style={{
            position: 'absolute',
            left: mobile ? 22 : 44,
            right: mobile ? 22 : 44,
            bottom: mobile ? 46 : 40,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            alignItems: 'flex-start',
          }}
        >
          <span style={eyebrow}>404 · NO MOTION DETECTED</span>
          <h1
            style={{
              margin: 0,
              fontSize: mobile ? 38 : 56,
              lineHeight: 1,
              fontWeight: 500,
              letterSpacing: '-0.025em',
              color: 'var(--cream)',
            }}
          >
            Nothing lives
            <br />
            <span
              style={{
                fontWeight: 300,
                fontStyle: 'italic',
                color: 'var(--mint)',
              }}
            >
              at this address
            </span>
          </h1>
          <p
            style={{
              margin: 0,
              maxWidth: 460,
              fontSize: 15,
              lineHeight: 1.6,
              color: 'var(--body)',
              overflowWrap: 'anywhere',
            }}
          >
            The camera at{' '}
            <code style={{ fontFamily: 'var(--mono)', color: 'var(--label)' }}>
              {pathname}
            </code>{' '}
            has been watching an empty trail. The animals are elsewhere.
          </p>
          <div
            style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 6 }}
          >
            <button
              type="button"
              onClick={() => void navigate('/')}
              style={{
                height: 46,
                padding: '0 22px',
                borderRadius: 999,
                border: 0,
                background: 'var(--cream)',
                color: 'var(--bg)',
                cursor: 'pointer',
                fontWeight: 500,
              }}
            >
              Back to the overview
            </button>
            <button
              type="button"
              onClick={() => void navigate('/journal')}
              style={{
                height: 46,
                padding: '0 22px',
                borderRadius: 999,
                border: '1px solid var(--hairline)',
                background: 'color-mix(in srgb, var(--bg) 55%, transparent)',
                backdropFilter: 'blur(8px)',
                WebkitBackdropFilter: 'blur(8px)',
                color: 'var(--cream)',
                cursor: 'pointer',
                fontWeight: 500,
              }}
            >
              Read the journal
            </button>
          </div>
        </figcaption>
      </figure>
    </div>
  );
}
