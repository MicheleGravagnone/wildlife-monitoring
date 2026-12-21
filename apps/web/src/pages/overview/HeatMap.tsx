import {
  LngLatBounds,
  Map as MapLibre,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type FillExtrusionLayerSpecification,
  type FilterSpecification,
  type GeoJSONSource,
  type HeatmapLayerSpecification,
  type LineLayerSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { Loader } from '../../components/Loader';
import { PARKS } from '../../lib/parks';
import { paletteAt, useDaylight } from '../../lib/timeTheme';
import { mapStyle, useMapDaylight } from '../live/mapStyle';
import { heatData, type AtlasPark } from './atlas';
import { darkOf } from './day';
import {
  clamp01,
  flightCamera,
  flightHeat,
  plantTrees,
  WARM_STOPS,
  type WoodShape,
} from './flight';
import { travelled, wholeHeight } from './rewind';

setWorkerUrl(workerUrl);

const SOURCE = 'park-heat';
const HEAT_OPACITY = 0.92;

/** The density layer, in its day colours (retoned by useMapDaylight). It runs
 * from forest green through mint to a warm core, so "busy" reads as heat. */
const HEAT_LAYER: HeatmapLayerSpecification = {
  id: SOURCE,
  type: 'heatmap',
  source: SOURCE,
  paint: {
    'heatmap-weight': ['get', 'w'],
    'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 9, 1.5, 14, 2.4],
    'heatmap-radius': [
      'interpolate',
      ['exponential', 2],
      ['zoom'],
      9,
      34,
      11,
      96,
      12.5,
      180,
      14,
      400,
    ],
    'heatmap-color': [
      'interpolate',
      ['linear'],
      ['heatmap-density'],
      0,
      'rgba(60,130,100,0)',
      0.12,
      'rgba(60,140,105,0.35)',
      0.35,
      'rgba(110,190,140,0.6)',
      0.6,
      'rgba(190,227,201,0.78)',
      0.82,
      'rgba(236,226,168,0.9)',
      1,
      'rgba(255,214,140,0.97)',
    ],
    // Dark at take-off: the flight brings it up.
    'heatmap-opacity': 0,
    'heatmap-opacity-transition': { duration: 380 },
  },
};

const TREES = 'wm-trees';

/** The 3D woodland under the start of the flight, in day colours. */
const TREE_LAYER: FillExtrusionLayerSpecification = {
  id: TREES,
  type: 'fill-extrusion',
  source: TREES,
  paint: {
    'fill-extrusion-color': [
      'interpolate',
      ['linear'],
      ['get', 'shade'],
      0,
      '#1B432E',
      0.6,
      '#2D6344',
      1,
      '#4A8456',
    ],
    'fill-extrusion-base': ['get', 'base'],
    'fill-extrusion-height': ['get', 'top'],
    'fill-extrusion-opacity': [
      'interpolate',
      ['linear'],
      ['zoom'],
      12.4,
      0,
      13.6,
      0.96,
    ],
  },
};

const EXTRA_LAYERS = [HEAT_LAYER, TREE_LAYER];

const STREETS: FilterSpecification = [
  'all',
  [
    'in',
    ['get', 'class'],
    ['literal', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary']],
  ],
  // Slip roads pile up at junctions into bright knots.
  ['!=', ['get', 'ramp'], 1],
];

/** The city after dark: its main streets, from the real map, lit like sodium
 * lamps. Their colours stay warm in every look, so they are not retoned; only
 * their opacity follows the dark. */
const NIGHT_LAYERS: LineLayerSpecification[] = [
  {
    id: 'wm-street-glow',
    type: 'line',
    source: 'omt',
    'source-layer': 'transportation',
    filter: STREETS,
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: {
      'line-color': '#ff9d3c',
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 6, 15, 22],
      'line-blur': ['interpolate', ['linear'], ['zoom'], 10, 6, 15, 20],
      'line-opacity': 0,
    },
  },
  {
    id: 'wm-street-core',
    type: 'line',
    source: 'omt',
    'source-layer': 'transportation',
    filter: STREETS,
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: {
      'line-color': '#ffcf8a',
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 15, 2.2],
      'line-opacity': 0,
    },
  },
];

/** Each night layer's opacity in full dark. */
const NIGHT_OPACITY: [string, number][] = [
  ['wm-street-glow', 0.34],
  ['wm-street-core', 0.66],
];

function lightCity(m: MapLibre, dark: number) {
  for (const [id, full] of NIGHT_OPACITY)
    m.setPaintProperty(id, 'line-opacity', full * dark);
}

const CITY_BOUNDS: [[number, number], [number, number]] = [
  [19.39, 51.748],
  [19.525, 51.84],
];

/** Roughly the city limits of Łódź: the map never wanders past them. */
const LODZ_LIMITS = new LngLatBounds([19.32, 51.686], [19.642, 51.862]);

/**
 * Frames the whole city in what the panels leave free, then pins the map there:
 * no zooming further out, no panning beyond the city. A wide screen's opening
 * view already reaches past the limits, so the fence is the two combined.
 */
function frameCity(m: MapLibre, padding: MapInsets, duration: number) {
  m.setMaxBounds(null);
  m.setMinZoom(0);
  const home = m.cameraForBounds(CITY_BOUNDS, { padding });
  m.fitBounds(CITY_BOUNDS, { padding, duration: 0 });
  const fence = new LngLatBounds(
    LODZ_LIMITS.getSouthWest(),
    LODZ_LIMITS.getNorthEast(),
  )
    .extend(m.getBounds().getSouthWest())
    .extend(m.getBounds().getNorthEast());
  m.setMaxBounds(fence);
  if (home?.zoom !== undefined) m.setMinZoom(home.zoom - 0.05);
  m.fitBounds(CITY_BOUNDS, { padding, duration });
}

const still = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The map as the day has it: how far the day has taken over, how dark that
 * moment is, and each park's heat then. */
export interface MapDay {
  ui: number;
  dark: number;
  parks: AtlasPark[];
}

export interface MapInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Each park's heat part way from its own to the day's. */
function blend(own: AtlasPark[], day: MapDay): AtlasPark[] {
  return own.map((p) => {
    const then = day.parks.find((q) => q.park.name === p.park.name);
    return { ...p, share: p.share + ((then?.share ?? 0) - p.share) * day.ui };
  });
}

export default function HeatMap({
  parks,
  selected,
  insets,
  dayInsets,
  track,
  lead,
  tail,
  night,
  onFlight,
  marker,
  onClear,
  onFail,
  fallback,
}: {
  parks: AtlasPark[];
  selected: string | null;
  /** Space the overlaid panels take, so the city and the chosen park are
   * framed in what is left. Keep the object stable. */
  insets: MapInsets;
  /** The same, for while the day runs over the map. Keep it stable too. */
  dayInsets: MapInsets;
  /** The tall element whose scroll flies the camera; the map sticks inside
   * it. When it is no taller than the screen there is no flight. */
  track: RefObject<HTMLElement | null>;
  /** Screens of the track, before the flight, that something else uses. */
  lead: number;
  /** Screens of the track, after the flight, that the day takes. */
  tail: number;
  /** Filled in once the map can take it: hands the map over to the day, by
   * as much as `ui` says (0..1), or gives it back with `null`. */
  night: RefObject<((day: MapDay | null) => void) | null>;
  /** Told how far the flight has got, every time that changes. */
  onFlight: (p: number) => void;
  marker: (p: AtlasPark) => ReactNode;
  onClear: () => void;
  /** The real map could not start; the drawn one is shown instead. */
  onFail: () => void;
  fallback: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  const snap = useRef<HTMLCanvasElement>(null);
  const map = useRef<MapLibre | null>(null);
  const [markers, setMarkers] = useState<{ name: string; el: HTMLElement }[]>(
    [],
  );
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [styled, setStyled] = useState(false);
  useMapDaylight(map, styled, EXTRA_LAYERS);
  const latest = useRef({
    parks,
    insets,
    dayInsets,
    onClear,
    onFlight,
    onFail,
    selected,
  });
  /** The moment of the day running over the map; null when it is not. */
  const dayNow = useRef<MapDay | null>(null);
  /** How far the flight is drawn: -1 before the first frame, 1 landed. */
  const flown = useRef(-1);
  useEffect(() => {
    latest.current = {
      parks,
      insets,
      dayInsets,
      onClear,
      onFlight,
      onFail,
      selected,
    };
  });

  useEffect(() => {
    if (!container.current) return;
    let m: MapLibre;
    try {
      m = new MapLibre({
        container: container.current,
        style: mapStyle,
        bounds: CITY_BOUNDS,
        fitBoundsOptions: { padding: latest.current.insets },
        scrollZoom: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        maxPitch: 75,
        // The flight keeps zooming: tiles asked for along the way must not
        // be dropped, and those fetched ahead must stay in memory.
        cancelPendingTileRequestsWhileZooming: false,
        maxTileCacheSize: 600,
        // A one-finger swipe over a full-width map must still scroll the page.
        dragPan: !window.matchMedia('(pointer: coarse)').matches,
        attributionControl: { compact: true },
      });
    } catch {
      // The map could not start (no WebGL): there is nothing to sync, so the
      // fallback has to be set from here.
      // oxlint-disable-next-line react/set-state-in-effect
      setFailed(true);
      latest.current.onFail();
      return;
    }
    map.current = m;
    frameCity(m, latest.current.insets, 0);
    m.touchZoomRotate.disableRotation();
    m.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
    m.on('click', () => latest.current.onClear());
    const created: Marker[] = [];
    m.once('load', () => setLoaded(true));
    const giveUp = setTimeout(() => setLoaded(true), 10_000);
    m.once('style.load', () => {
      m.addSource(SOURCE, {
        type: 'geojson',
        data: heatData(latest.current.parks),
      });
      m.addLayer(HEAT_LAYER, 'wood-outline');
      m.addSource(TREES, { type: 'geojson', data: plantTrees([]) });
      // Under the heat, so no lit street cuts across a park's glow.
      for (const layer of NIGHT_LAYERS) m.addLayer(layer, SOURCE);
      m.addLayer(TREE_LAYER, 'place-labels');
      setStyled(true);
      const els = PARKS.map((p) => {
        const el = document.createElement('div');
        // A click on a park must not also count as a click on the map.
        el.addEventListener('click', (e) => e.stopPropagation());
        created.push(
          new Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(m),
        );
        return { name: p.name, el };
      });
      setMarkers(els);
    });
    return () => {
      clearTimeout(giveUp);
      created.forEach((mk) => mk.remove());
      m.remove();
      map.current = null;
    };
  }, []);

  // Plant the woodland once the tiles at the take-off point are in.
  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    const plant = () => {
      if (m.getZoom() < 13.5) return;
      const woods = m.querySourceFeatures('omt', {
        sourceLayer: 'landcover',
        filter: ['==', ['get', 'class'], 'wood'],
      });
      if (!woods.length) return;
      m.off('idle', plant);
      void (m.getSource(TREES) as GeoJSONSource | undefined)?.setData(
        plantTrees(woods.map((f) => f.geometry as WoodShape)),
      );
    };
    m.on('idle', plant);
    return () => {
      m.off('idle', plant);
    };
  }, [styled]);

  // The sky above the tilted start, in the page's colours.
  const { from, to, t } = useDaylight();
  const light = useRef({ from, to, t });
  useEffect(() => {
    light.current = { from, to, t };
  }, [from, to, t]);
  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    const pal = paletteAt({ from, to, t });
    const css = (k: string, lift = 0) => {
      const [r, g, b] = pal[k];
      const [mr, mg, mb] = pal.mint;
      const mix = (v: number, w: number) => Math.round(v + (w - v) * lift);
      return `rgb(${mix(r, mr)}, ${mix(g, mg)}, ${mix(b, mb)})`;
    };
    m.setSky({
      'sky-color': css('bg'),
      'horizon-color': css('bg', 0.3),
      'fog-color': css('bg', 0.14),
      'fog-ground-blend': 0.55,
      'horizon-fog-blend': 0.7,
      'sky-horizon-blend': 0.75,
    });
  }, [styled, from, to, t]);

  // The city's lights follow the page's light, or the day running over it.
  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    lightCity(m, dayNow.current?.dark ?? darkOf({ from, to, t }));
  }, [styled, from, to, t]);

  // The day over the map: the heat, the city's lights and the framing all
  // pass from the map's own to the day's as far as the scroll has got, so
  // neither arrives as a cut.
  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    /** The view as the day found it. */
    let from: { center: [number, number]; zoom: number } | null = null;
    // `night` is a ref the parent hands in as a channel to this map; it is
    // written here, once the map exists, and cleared on cleanup.
    // oxlint-disable-next-line react/immutability
    night.current = (day) => {
      dayNow.current = day;
      const own = darkOf(light.current);
      lightCity(m, day ? own + (day.dark - own) * day.ui : own);
      void (m.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(
        heatData(day ? blend(latest.current.parks, day) : latest.current.parks),
      );
      if (flown.current < 1) {
        from = null;
        return;
      }
      const { insets, dayInsets } = latest.current;
      if (!day) {
        if (from) frameCity(m, insets, 0);
        from = null;
        return;
      }
      const to = m.cameraForBounds(CITY_BOUNDS, { padding: dayInsets });
      if (!to?.center || to.zoom === undefined) return;
      if (!from) {
        const c = m.getCenter();
        from = { center: [c.lng, c.lat], zoom: m.getZoom() };
      }
      const end = to.center as { lng: number; lat: number };
      m.stop();
      m.setMaxBounds(null);
      m.setMinZoom(0);
      m.jumpTo({
        center: [
          from.center[0] + (end.lng - from.center[0]) * day.ui,
          from.center[1] + (end.lat - from.center[1]) * day.ui,
        ],
        zoom: from.zoom + (to.zoom - from.zoom) * day.ui,
      });
    };
    return () => {
      night.current = null;
    };
  }, [styled, night]);

  // The flight itself: scroll progress through the track moves the camera.
  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    let raf = 0;
    let last = performance.now();
    const apply = (p: number, wasFlying: boolean) => {
      const padding = latest.current.insets;
      m.setPaintProperty(SOURCE, 'heatmap-opacity-transition', {
        duration: p < 1 ? 0 : 380,
      });
      m.setPaintProperty(
        SOURCE,
        'heatmap-opacity',
        HEAT_OPACITY * flightHeat(p),
      );
      if (p >= 1) {
        // Landed: put the fence back around the city.
        if (wasFlying)
          frameCity(m, dayNow.current ? latest.current.dayInsets : padding, 0);
        return;
      }
      m.stop();
      m.setMaxBounds(null);
      m.setMinZoom(0);
      const home = m.cameraForBounds(CITY_BOUNDS, { padding });
      if (!home?.center || home.zoom === undefined) return;
      const c = home.center as { lng: number; lat: number };
      m.jumpTo(flightCamera(p, { center: [c.lng, c.lat], zoom: home.zoom }));
    };
    const frame = (now: number) => {
      raf = 0;
      const el = track.current;
      if (!el) return;
      const skip = lead * window.innerHeight;
      const travel = wholeHeight(el) - (1 + tail) * window.innerHeight - skip;
      const target =
        travel > 40 && !still() ? clamp01((travelled(el) - skip) / travel) : 1;
      const dt = Math.min(64, now - last);
      last = now;
      const before = flown.current;
      // Eased, so a mouse wheel's steps become one continuous climb.
      let p =
        before < 0 || still()
          ? target
          : before + (target - before) * (1 - Math.exp(-dt / 120));
      if (Math.abs(target - p) < 0.001) p = target;
      else raf = requestAnimationFrame(frame);
      if (p === before) return;
      flown.current = p;
      apply(p, before >= 0 && before < 1);
      latest.current.onFlight(p);
    };
    const run = () => {
      if (!raf) {
        last = performance.now() - 16;
        raf = requestAnimationFrame(frame);
      }
    };
    // Fly the route once while the map is still off screen, so its tiles are
    // already in memory when the reader gets there. Coming into view stops it
    // at once and puts the camera back where the scroll says.
    let over = false;
    let warming = false;
    let settle = () => {};
    const unseen = () => {
      const el = track.current;
      // Hidden above or below, or still covered by what comes before the
      // flight (the map only shows as that leaves).
      return (
        !!el &&
        (travelled(el) < (lead - 0.65) * window.innerHeight ||
          el.getBoundingClientRect().bottom < 0)
      );
    };
    const settled = () =>
      new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          m.off('idle', done);
          resolve();
        };
        // A slow or dead network must not hold the rest of the route.
        const timer = setTimeout(done, 6000);
        settle = done;
        m.on('idle', done);
        m.triggerRepaint();
      });
    // The woods show blurred behind the camera, and while the prewarm sends
    // the camera along the route the live map must not: the stage swaps in a
    // still of the woods as they stand at take-off (or, if there is none yet,
    // veils them) until the prewarm is done.
    const stage = () => container.current?.closest('.wm-atlas-stage');
    const veil = (on: boolean) => stage()?.toggleAttribute('data-warming', on);
    /** Copies the map as drawn now onto the still, in the frame it is drawn. */
    const capture = () =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 1500);
        m.once('render', () => {
          clearTimeout(timer);
          try {
            const from = m.getCanvas();
            const to = snap.current;
            if (to && from.width && from.height) {
              to.width = from.width;
              to.height = from.height;
              to.getContext('2d')?.drawImage(from, 0, 0);
              stage()?.setAttribute('data-snapped', '');
            }
          } catch {
            // No still: the veil does the job.
          }
          resolve();
        });
        m.triggerRepaint();
      });
    const restore = () => {
      if (!warming) return;
      warming = false;
      if (flown.current >= 0) apply(flown.current, true);
      settle();
      veil(false);
    };
    const warm = async () => {
      await settled();
      if (over) return;
      // The still is wanted whether or not there is any prewarming to do: it
      // also stands behind the camera when it rests above the map.
      if (flown.current <= 0.001) await capture();
      if (over || still() || !unseen()) {
        veil(false);
        return;
      }
      warming = true;
      for (const stop of WARM_STOPS) {
        apply(stop, false);
        await settled();
        if (over || !warming) return;
      }
      restore();
    };
    const interrupt = () => {
      if (warming && !unseen()) restore();
    };

    // A new size or new panel space: draw the current moment again.
    const redraw = () => {
      if (flown.current >= 0) apply(flown.current, true);
      run();
    };
    redraw();
    veil(true);
    void warm();
    window.addEventListener('scroll', interrupt, { passive: true });
    window.addEventListener('scroll', run, { passive: true });
    window.addEventListener('resize', run);
    m.on('resize', redraw);
    return () => {
      over = true;
      settle();
      window.removeEventListener('scroll', interrupt);
      window.removeEventListener('scroll', run);
      window.removeEventListener('resize', run);
      m.off('resize', redraw);
      cancelAnimationFrame(raf);
    };
  }, [styled, insets, track, lead, tail]);

  // New numbers (another animal  // New numbers (another animal or time range): dip the heat, swap, bring it
  // back, so the glow visibly moves instead of jumping.
  const key = parks.map((p) => `${p.park.slug}:${p.share.toFixed(3)}`).sort();
  const heatKey = key.join();
  const shown = useRef(heatKey);
  useEffect(() => {
    const m = map.current;
    if (!m || !styled || shown.current === heatKey) return;
    shown.current = heatKey;
    const swap = () => {
      void (m.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(
        heatData(
          dayNow.current
            ? blend(latest.current.parks, dayNow.current)
            : latest.current.parks,
        ),
      );
      m.setPaintProperty(
        SOURCE,
        'heatmap-opacity',
        HEAT_OPACITY * flightHeat(Math.max(0, flown.current)),
      );
    };
    if (still()) {
      swap();
      return;
    }
    m.setPaintProperty(SOURCE, 'heatmap-opacity', 0);
    const t = setTimeout(swap, 390);
    return () => {
      clearTimeout(t);
      shown.current = '';
    };
  }, [heatKey, styled]);

  // The camera glides to the chosen park, and back out to the whole city.
  const wasChosen = useRef(false);
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const aim = (duration: number) => {
      const padding = latest.current.insets;
      const city = m.cameraForBounds(CITY_BOUNDS, { padding });
      const p = PARKS.find((q) => q.name === selected);
      if (!p || !city) return false;
      m.easeTo({
        center: [p.lon, p.lat],
        zoom: (city.zoom ?? 11) + 1.25,
        // Offset rather than camera padding, which MapLibre would keep.
        offset: [
          (padding.left - padding.right) / 2,
          (padding.top - padding.bottom) / 2,
        ],
        duration,
      });
      return true;
    };
    if (aim(still() ? 0 : 1400)) wasChosen.current = true;
    else if (wasChosen.current) {
      wasChosen.current = false;
      // Mid-flight the scroll owns the camera.
      if (flown.current >= 1)
        m.fitBounds(CITY_BOUNDS, {
          padding: latest.current.insets,
          duration: still() ? 0 : 1400,
        });
    }
    const refit = () => {
      if (flown.current >= 1) aim(0);
    };
    m.on('resize', refit);
    return () => {
      m.off('resize', refit);
    };
  }, [selected, insets]);

  if (failed) return <>{fallback}</>;

  return (
    <>
      <canvas ref={snap} className="wm-map-still" aria-hidden="true" />
      <div
        ref={container}
        className="wm-map-host"
        role="region"
        aria-label="Heatmap of sightings across the parks of Łódź"
        style={{ position: 'absolute', inset: 0 }}
      />
      <Loader overlay visible={!loaded} size={64} label="Loading the map" />
      {markers.map(({ name, el }) => {
        const p = parks.find((q) => q.park.name === name);
        return p ? createPortal(marker(p), el, name) : null;
      })}
    </>
  );
}
