import {
  Map as MapLibre,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type GeoJSONSource,
  type HeatmapLayerSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Loader } from '../../components/Loader';
import { PARKS } from '../../lib/parks';
import { mapStyle, useMapDaylight } from '../live/mapStyle';
import { heatData, type AtlasPark } from './atlas';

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
    'heatmap-opacity': HEAT_OPACITY,
    'heatmap-opacity-transition': { duration: 380 },
  },
};

const CITY_BOUNDS: [[number, number], [number, number]] = [
  [19.39, 51.748],
  [19.525, 51.84],
];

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
  marker,
  onClear,
  fallback,
}: {
  parks: AtlasPark[];
  selected: string | null;
  /** Space the overlaid panels take, so the city and the chosen park are
   * framed in what is left. Keep the object stable. */
  insets: MapInsets;
  marker: (p: AtlasPark) => ReactNode;
  onClear: () => void;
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
  useMapDaylight(map, styled, [HEAT_LAYER]);
  const latest = useRef({ parks, insets, onClear });
  latest.current = { parks, insets, onClear };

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
        // A one-finger swipe over a full-width map must still scroll the page.
        dragPan: !window.matchMedia('(pointer: coarse)').matches,
        attributionControl: { compact: true },
      });
    } catch {
      setFailed(true);
      return;
    }
    map.current = m;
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

  // New numbers (another animal or time range): dip the heat, swap, bring it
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
      m.setPaintProperty(SOURCE, 'heatmap-opacity', HEAT_OPACITY);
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
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const go = (animate: boolean) => {
      const padding = latest.current.insets;
      const city = m.cameraForBounds(CITY_BOUNDS, { padding });
      if (!city) return;
      const p = PARKS.find((q) => q.name === selected);
      const duration = animate && !still() ? 1400 : 0;
      if (p)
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
      else m.fitBounds(CITY_BOUNDS, { padding, duration });
    };
    go(true);
    const refit = () => go(false);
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
