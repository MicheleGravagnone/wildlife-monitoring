import { useLayoutEffect, useRef, useState } from 'react';

/** Eased in and out, like the rest of the page's long moves. */
const ease = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const STEPS = 90;

/**
 * The mint frame drawing itself round the hero: from the top middle down both
 * sides to the bottom middle.
 *
 * It is built from plain strips and corner pieces that only ever scale and
 * turn. Those run on the browser's compositor, so the drawing stays smooth
 * while the page is busy loading, which a stroked SVG path (repainted by the
 * main thread every frame) did not. One half is built; the other is its
 * mirror image.
 */
export function FrameDraw({
  thickness,
  inner,
  radius,
  duration,
  onDone,
}: {
  thickness: number;
  /** The corner radius inside the frame, and outside it. */
  inner: number;
  radius: number;
  duration: number;
  onDone: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const done = useRef(onDone);

  useLayoutEffect(() => {
    done.current = onDone;
  });

  useLayoutEffect(() => {
    const el = ref.current?.parentElement;
    if (!el) return;
    setSize({ w: el.offsetWidth, h: el.offsetHeight });
  }, []);

  const k = inner + thickness;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !size) return;
    const bend = (Math.PI / 2) * (inner + thickness / 2);
    const lengths = [
      size.w / 2 - k,
      bend,
      size.h - 2 * k,
      bend,
      size.w / 2 - k,
    ];
    const total = lengths.reduce((a, b) => a + b, 0);
    const all: Animation[] = [];
    el.querySelectorAll<HTMLElement>('[data-part]').forEach((node) => {
      const i = Number(node.dataset.part);
      const before = lengths.slice(0, i).reduce((a, b) => a + b, 0);
      const frames = Array.from({ length: STEPS + 1 }, (_, n) => {
        const drawn = ease(n / STEPS) * total;
        const p = Math.min(1, Math.max(0, (drawn - before) / lengths[i]));
        const turn = (1 - p) * 90;
        const kind = node.dataset.kind;
        return {
          transform:
            kind === 'x'
              ? `scaleX(${p})`
              : kind === 'y'
                ? `scaleY(${p})`
                : `rotate(${kind === 'turn' ? -turn : turn}deg)`,
        };
      });
      all.push(node.animate(frames, { duration, fill: 'both' }));
    });
    let over = false;
    void all[0]?.finished.then(
      () => !over && done.current(),
      () => {},
    );
    return () => {
      over = true;
      all.forEach((a) => a.cancel());
    };
  }, [size, k, inner, thickness, duration]);

  const strip = {
    position: 'absolute',
    background: 'var(--frame)',
    willChange: 'transform',
  } as const;
  /** The top right corner: a window that swings open over a still shape. */
  const corner = (part: number) => (
    <div
      data-part={part}
      data-kind="turn"
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        transformOrigin: '0 100%',
        willChange: 'transform',
      }}
    >
      <svg
        data-part={part}
        data-kind="back"
        width={k}
        height={k}
        style={{
          display: 'block',
          transformOrigin: '0 100%',
          willChange: 'transform',
        }}
      >
        <path
          d={`M0 0H${k - radius}A${radius} ${radius} 0 0 1 ${k} ${radius}V${k}H${inner}A${inner} ${inner} 0 0 0 0 ${thickness}Z`}
          fill="var(--frame)"
        />
      </svg>
    </div>
  );
  const half = size && (
    <>
      <div
        data-part={0}
        data-kind="x"
        style={{
          ...strip,
          // Each half reaches a pixel past the middle: two edges that only
          // meet there leave a hairline between them.
          left: size.w / 2 - 1,
          top: 0,
          width: size.w / 2 - k + 1.5,
          height: thickness,
          transformOrigin: '0 0',
        }}
      />
      <div
        style={{ position: 'absolute', right: 0, top: 0, width: k, height: k }}
      >
        {corner(1)}
      </div>
      <div
        data-part={2}
        data-kind="y"
        style={{
          ...strip,
          right: 0,
          top: k - 0.5,
          width: thickness,
          height: size.h - 2 * k + 1,
          transformOrigin: '0 0',
        }}
      />
      <div
        style={{
          position: 'absolute',
          right: 0,
          bottom: 0,
          width: k,
          height: k,
          rotate: '90deg',
        }}
      >
        {corner(3)}
      </div>
      <div
        data-part={4}
        data-kind="x"
        style={{
          ...strip,
          left: size.w / 2 - 1,
          bottom: 0,
          width: size.w / 2 - k + 1.5,
          height: thickness,
          transformOrigin: '100% 0',
        }}
      />
    </>
  );

  return (
    <div
      ref={ref}
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 1,
      }}
    >
      <div style={{ position: 'absolute', inset: 0 }}>{half}</div>
      <div style={{ position: 'absolute', inset: 0, scale: '-1 1' }}>
        {half}
      </div>
    </div>
  );
}
