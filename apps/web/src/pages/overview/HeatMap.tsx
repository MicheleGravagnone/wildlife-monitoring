import {
  LngLatBounds,
  Map as MapLibre,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type FillExtrusionLayerSpecification,
  type GeoJSONSource,
  type HeatmapLayerSpecification,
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
import {
  clamp01,
  flightCamera,
  flightHeat,
  plantTrees,
  WARM_STOPS,
  type WoodShape,
} from './flight';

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

export interface MapInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export default function HeatMap({
  parks,
  selected,
  insets,
  track,
  lead,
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
  /** The tall element whose scroll flies the camera; the map sticks inside
   * it. When it is no taller than the screen there is no flight. */
  track: RefObject<HTMLElement | null>;
  /** Screens of the track, before the flight, that something else uses. */
  lead: number;
  /** Told how far the flight has got, every time that changes. */
  onFlight: (p: number) => void;
  marker: (p: AtlasPark) => ReactNode;
  onClear: () => void;
  /** The real map could not start; the drawn one is shown instead. */
  onFail: () => void;
  fallback: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const [markers, setMarkers] = useState<{ name: string; el: HTMLElement }[]>(
    [],
  );
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [styled, setStyled] = useState(false);
  useMapDaylight(map, styled, EXTRA_LAYERS);
  const latest = useRef({ parks, insets, onClear, onFlight, onFail, selected });
  /** How far the flight is drawn: -1 before the first frame, 1 landed. */
  const flown = useRef(-1);
  useEffect(() => {
    latest.current = { parks, insets, onClear, onFlight, onFail, selected };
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

  // The sky above the tilted start, in the page's colours.
  const { from, to, t } = useDaylight();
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
        if (wasFlying) frameCity(m, padding, 0);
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
      const r = el.getBoundingClientRect();
      const skip = lead * window.innerHeight;
      const travel = r.height - window.innerHeight - skip;
      const target =
        travel > 40 && !still() ? clamp01((-r.top - skip) / travel) : 1;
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
      const r = track.current?.getBoundingClientRect();
      // Hidden above or below, or still covered by what comes before the
      // flight (the map only shows as that leaves).
      return (
        !!r && (-r.top < (lead - 0.65) * window.innerHeight || r.bottom < 0)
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
    const restore = () => {
      if (!warming) return;
      warming = false;
      if (flown.current >= 0) apply(flown.current, true);
      settle();
    };
    const warm = async () => {
      await settled();
      if (over || still() || !unseen()) return;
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
  }, [styled, insets, track, lead]);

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
        heatData(latest.current.parks),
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
      <div
        ref={container}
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
