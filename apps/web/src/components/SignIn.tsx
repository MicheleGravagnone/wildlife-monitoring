import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { ApiRequestError } from '../api/client';
import { useLogin } from '../api/hooks';
import { useEscape, useInertOutside } from '../lib/hooks';

interface SignInApi {
  openSignIn: (next?: string, onCancel?: () => void) => void;
}

const Ctx = createContext<SignInApi>({ openSignIn: () => {} });
export const useSignIn = () => useContext(Ctx);

export function SignInProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{
    next?: string;
    onCancel?: () => void;
  } | null>(null);
  const openSignIn = useCallback(
    (next?: string, onCancel?: () => void) => setState({ next, onCancel }),
    [],
  );
  const api = useMemo(() => ({ openSignIn }), [openSignIn]);
  return (
    <Ctx.Provider value={api}>
      {children}
      {state && (
        <SignInSheet
          next={state.next}
          onClose={(cancelled) => {
            setState(null);
            if (cancelled) state.onCancel?.();
          }}
        />
      )}
    </Ctx.Provider>
  );
}

const input = {
  height: 46,
  padding: '0 14px',
  borderRadius: 14,
  border: '1px solid color-mix(in srgb, var(--bg) 20%, transparent)',
  background: '#FFFFFF',
  fontSize: 14,
  color: 'var(--bg)',
} as const;

function SignInSheet({
  next,
  onClose,
}: {
  next?: string;
  onClose: (cancelled: boolean) => void;
}) {
  const login = useLogin();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const emailRef = useRef<HTMLInputElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const cancel = useCallback(() => onClose(true), [onClose]);
  useEscape(true, cancel);
  useInertOutside(sheetRef);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    emailRef.current?.focus({ preventScroll: true });
    return () => prev?.focus?.({ preventScroll: true });
  }, []);

  // Empty fields get the same inline message as a wrong password, next to
  // the form, instead of the browser's own bubble.
  const [missing, setMissing] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setMissing(
        !email.trim() && !password
          ? 'Enter your work email and password.'
          : !email.trim()
            ? 'Enter your work email.'
            : 'Enter your password.',
      );
      return;
    }
    setMissing(null);
    login.mutate(
      { email, password },
      {
        onSuccess: () => {
          onClose(false);
          if (next) setTimeout(() => navigate(next), 250);
        },
      },
    );
  };

  const err = login.error;
  const message =
    missing ??
    (err instanceof ApiRequestError && err.status === 401
      ? 'That email and password don’t match.'
      : err instanceof ApiRequestError && err.status === 429
        ? 'Too many attempts. Wait a minute and try again.'
        : err
          ? 'Couldn’t sign in. Check your connection and try again.'
          : null);

  return createPortal(
    <div
      ref={sheetRef}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 200,
        display: 'grid',
        placeItems: 'center',
        padding: 16,
        boxSizing: 'border-box',
        background: 'color-mix(in srgb, var(--shade) 65%, transparent)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
      }}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="signin-title"
        className="wm-fadein"
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: 760,
          display: 'flex',
          flexWrap: 'wrap',
          borderRadius: 30,
          background: '#F2F1EC',
          padding: 8,
          boxSizing: 'border-box',
          boxShadow: '0 50px 100px -30px rgba(0,0,0,0.8)',
        }}
      >
        <div
          style={{
            position: 'relative',
            flex: '1 1 260px',
            minHeight: 220,
            borderRadius: 24,
            overflow: 'hidden',
          }}
        >
          <img
            src="/assets/sp-deer.jpg"
            alt="A roe deer buck looking straight at the camera"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
            }}
          />
          <span
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'linear-gradient(0deg, color-mix(in srgb, var(--shade) 80%, transparent), color-mix(in srgb, var(--shade) 0%, transparent) 60%)',
            }}
          />
          <span
            style={{
              position: 'absolute',
              left: 20,
              bottom: 18,
              right: 20,
              fontSize: 30,
              fontWeight: 300,
              lineHeight: 1.05,
              color: '#F2F1EC',
            }}
          >
            step into the{' '}
            <span style={{ fontWeight: 700, color: 'var(--mint)' }}>LIVE</span>{' '}
            canopy
          </span>
        </div>
        <form
          onSubmit={submit}
          noValidate
          className="wm-signin"
          style={{
            flex: '1 1 300px',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            padding: '22px 22px 18px',
            color: 'var(--bg)',
          }}
        >
          <h2
            id="signin-title"
            style={{
              margin: 0,
              fontFamily: 'var(--mono)',
              fontSize: 11,
              fontWeight: 400,
              letterSpacing: '0.18em',
              color: 'var(--bg)',
            }}
          >
            STAFF ACCESS
          </h2>
          <span
            style={{
              fontSize: 13,
              color:
                'rgb(from var(--panel) calc(r + 46) calc(g + 48) calc(b + 44))',
              lineHeight: 1.55,
            }}
          >
            The live 3D map, sensor health and pipeline status are for park
            administrators, city officials and developers.
          </span>
          <label
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: 12,
              color:
                'rgb(from var(--panel) calc(r + 46) calc(g + 48) calc(b + 44))',
            }}
          >
            Work email
            <input
              ref={emailRef}
              type="email"
              autoComplete="username"
              aria-invalid={missing != null && !email.trim()}
              placeholder="you@example.org"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={input}
            />
          </label>
          <label
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: 12,
              color:
                'rgb(from var(--panel) calc(r + 46) calc(g + 48) calc(b + 44))',
            }}
          >
            Password
            <input
              type="password"
              autoComplete="current-password"
              aria-invalid={missing != null && !password}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={input}
            />
          </label>
          {message && (
            <span role="alert" style={{ fontSize: 13, color: '#9E3423' }}>
              {message}
            </span>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
            <button
              type="button"
              onClick={cancel}
              style={{
                flex: 1,
                height: 48,
                borderRadius: 999,
                border:
                  '1px solid color-mix(in srgb, var(--bg) 25%, transparent)',
                background: 'transparent',
                color: 'var(--bg)',
                cursor: 'pointer',
              }}
            >
              Not now
            </button>
            <button
              type="submit"
              disabled={login.isPending}
              style={{
                flex: 1.4,
                height: 48,
                borderRadius: 999,
                border: 0,
                // The site's own dark ink, like the active tab in the nav:
                // rust is kept for live and for errors.
                background: 'var(--bg)',
                color: '#F2F1EC',
                cursor: login.isPending ? 'progress' : 'pointer',
                fontWeight: 500,
                opacity: login.isPending ? 0.75 : 1,
              }}
            >
              {login.isPending ? 'Signing in…' : 'Sign in'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
