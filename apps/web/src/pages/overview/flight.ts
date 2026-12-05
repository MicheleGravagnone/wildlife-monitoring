/**
 * The passage from the field guide into the map: the camera starts low and
 * tilted over the woods at Arturówek and, as the page scrolls, climbs,
 * levels and turns north until it is the city heatmap. This file holds the
 * maths and the 3D woodland; HeatMap.tsx drives the real map with them.
 */

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export interface Camera {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
}

export const TAKE_OFF: Camera = {
  center: [19.5125, 51.8272],
  zoom: 15.3,
  pitch: 72,
  bearing: -34,
};

/**
 * The camera at scroll progress p (0–1) on the way to `home`. It has landed
 * by 0.84, leaving the last stretch for the panels to settle.
 */
export function flightCamera(
  p: number,
  home: { center: [number, number]; zoom: number },
): Camera {
  const k = smooth(0.04, 0.84, p);
  const zoom = TAKE_OFF.zoom + (home.zoom - TAKE_OFF.zoom) * k;
  // The centre travels in step with the widening view, not with k: otherwise
  // the ground races sideways while the camera is still close to it.
  const span = 2 ** -home.zoom - 2 ** -TAKE_OFF.zoom;
  const t = span === 0 ? k : (2 ** -zoom - 2 ** -TAKE_OFF.zoom) / span;
  return {
    center: [
      TAKE_OFF.center[0] + (home.center[0] - TAKE_OFF.center[0]) * t,
      TAKE_OFF.center[1] + (home.center[1] - TAKE_OFF.center[1]) * t,
    ],
    zoom,
    pitch: TAKE_OFF.pitch * (1 - smooth(0.12, 0.84, p)),
    bearing: TAKE_OFF.bearing * (1 - smooth(0.08, 0.8, p)),
  };
}

/**
 * Points along the flight whose tiles are fetched ahead of time, widest view
 * first: if a detailed tile is ever late, the map can still draw the coarser
 * one above it instead of an empty square. Ends at take-off.
 */
export const WARM_STOPS = [
  0.84, 0.74, 0.66, 0.59, 0.53, 0.48, 0.43, 0.39, 0.35, 0.31, 0.27, 0.23, 0.19,
  0.14, 0.08, 0,
];

/** How much of the heat shows at progress p. */
export const flightHeat = (p: number) => smooth(0.42, 0.86, p);

/* ---------- The woodland in 3D ---------- */

type Ring = number[][];

export interface WoodShape {
  type: string;
  coordinates: unknown;
}

const inRing = (x: number, y: number, ring: Ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      inside = !inside;
  }
  return inside;
};

const rand = (i: number, j: number, k: number) => {
  const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

const M_LAT = 1 / 111_320;

/**
 * Trees for the ground the flight starts over: the map's own woodland
 * outlines, planted on a jittered grid. Each tree is two stacked hexagons, a
 * broad skirt and a narrow top, which reads as a conifer from the air. The
 * shapes are real; the individual trees are not surveyed ones.
 */
export function plantTrees(shapes: WoodShape[], spacing = 24) {
  const polys = shapes.flatMap((s) =>
    s.type === 'Polygon'
      ? [s.coordinates as Ring[]]
      : s.type === 'MultiPolygon'
        ? (s.coordinates as Ring[][])
        : [],
  );
  const boxed = polys.map((rings) => {
    const xs = rings[0].map((c) => c[0]);
    const ys = rings[0].map((c) => c[1]);
    return {
      rings,
      x0: Math.min(...xs),
      x1: Math.max(...xs),
      y0: Math.min(...ys),
      y1: Math.max(...ys),
    };
  });
  const [lon, lat] = TAKE_OFF.center;
  const mLon = M_LAT / Math.cos((lat * Math.PI) / 180);
  const dx = spacing * mLon;
  const dy = spacing * M_LAT;
  const west = lon - 1400 * mLon;
  const south = lat - 1100 * M_LAT;
  const cols = Math.round(2800 / spacing);
  const rows = Math.round(2900 / spacing);
  const features = [];
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const x = west + (i + rand(i, j, 1) * 0.9) * dx;
      const y = south + (j + rand(i, j, 2) * 0.9) * dy;
      const wooded = boxed.some(
        (b) =>
          x >= b.x0 &&
          x <= b.x1 &&
          y >= b.y0 &&
          y <= b.y1 &&
          inRing(x, y, b.rings[0]) &&
          !b.rings.slice(1).some((hole) => inRing(x, y, hole)),
      );
      if (!wooded) continue;
      const r = 6 + rand(i, j, 3) * 6;
      const h = 12 + rand(i, j, 4) * 14;
      const shade = rand(i, j, 5);
      const turn = rand(i, j, 6) * Math.PI;
      for (const [radius, base, top] of [
        [r, 2, h * 0.62],
        [r * 0.52, h * 0.62, h],
      ]) {
        const ring = Array.from({ length: 7 }, (_, n) => {
          const a = turn + ((n % 6) * Math.PI) / 3;
          return [
            x + Math.cos(a) * radius * mLon,
            y + Math.sin(a) * radius * M_LAT,
          ];
        });
        features.push({
          type: 'Feature' as const,
          properties: { base, top, shade },
          geometry: { type: 'Polygon' as const, coordinates: [ring] },
        });
      }
    }
  }
  return { type: 'FeatureCollection' as const, features };
}
