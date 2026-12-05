/**
 * Materials, drawn textures and shapes for the camera model (cameraModel.ts).
 * Everything is generated in code: no image or model files.
 */
import {
  BufferAttribute,
  CanvasTexture,
  CylinderGeometry,
  ExtrudeGeometry,
  MeshPhysicalMaterial,
  RepeatWrapping,
  Shape,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from 'three';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d')! };
}

/** A repeatable pebble grain, as a normal map: the leatherette. */
export function grain(): CanvasTexture {
  const N = 512;
  const height = new Float32Array(N * N);
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let k = 0; k < 5200; k++) {
    const cx = rand() * N;
    const cy = rand() * N;
    const r = 3.5 + rand() * 5;
    for (let y = Math.floor(cy - r); y <= cy + r; y++)
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const d = Math.hypot(x - cx, y - cy) / r;
        if (d >= 1) continue;
        const i = (((y % N) + N) % N) * N + (((x % N) + N) % N);
        height[i] = Math.max(height[i], Math.sqrt(1 - d * d));
      }
  }
  const { c, g } = canvas(N, N);
  const out = g.createImageData(N, N);
  const at = (x: number, y: number) =>
    height[((y + N) % N) * N + ((x + N) % N)];
  const n = new Vector3();
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      n.set(
        (at(x - 1, y) - at(x + 1, y)) * 1.6,
        (at(x, y + 1) - at(x, y - 1)) * 1.6,
        1,
      ).normalize();
      const i = (y * N + x) * 4;
      out.data[i] = (n.x * 0.5 + 0.5) * 255;
      out.data[i + 1] = (n.y * 0.5 + 0.5) * 255;
      out.data[i + 2] = (n.z * 0.5 + 0.5) * 255;
      out.data[i + 3] = 255;
    }
  g.putImageData(out, 0, 0);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

export function materials(normal: CanvasTexture) {
  const leatherMap = normal.clone();
  // Extruded shapes take their UVs in scene units.
  leatherMap.repeat.set(1.75, 1.75);
  return {
    /** The painted magnesium plates. */
    paint: new MeshPhysicalMaterial({
      color: '#17181a',
      metalness: 0.65,
      roughness: 0.42,
      clearcoat: 0.35,
      clearcoatRoughness: 0.45,
    }),
    leather: new MeshPhysicalMaterial({
      color: '#090a0b',
      metalness: 0,
      roughness: 0.66,
      specularIntensity: 0.55,
      normalMap: leatherMap,
      normalScale: new Vector2(0.75, 0.75),
    }),
    /** Dials and rings: brighter, so their knurling catches the light. */
    knurl: new MeshPhysicalMaterial({
      color: '#202225',
      metalness: 0.85,
      roughness: 0.34,
    }),
    rubber: new MeshPhysicalMaterial({ color: '#0b0c0d', roughness: 0.74 }),
    steel: new MeshPhysicalMaterial({
      color: '#c9ccd0',
      metalness: 1,
      roughness: 0.24,
    }),
    black: new MeshPhysicalMaterial({
      color: '#030304',
      roughness: 0.55,
      metalness: 0.2,
    }),
    /** Coated optical glass over a black barrel. */
    glass: new MeshPhysicalMaterial({
      color: '#020306',
      roughness: 0.015,
      metalness: 0.2,
      clearcoat: 1,
      clearcoatRoughness: 0,
      iridescence: 1,
      iridescenceIOR: 1.45,
      iridescenceThicknessMinimum: 220,
      iridescenceThicknessMaximum: 420,
      transparent: true,
      opacity: 0.74,
    }),
    red: new MeshPhysicalMaterial({
      color: '#c5301f',
      roughness: 0.35,
      clearcoat: 1,
    }),
  };
}

export type Materials = ReturnType<typeof materials>;

interface Print {
  /** Size of the printed area, in scene units. */
  w: number;
  h: number;
  size?: number;
  color?: string;
  weight?: number;
  spacing?: number;
}

/** Lettering as a transparent texture, at 360 px per scene unit. */
export function lettering(text: string, p: Print): CanvasTexture {
  const k = 360;
  const { c, g } = canvas(Math.ceil(p.w * k), Math.ceil(p.h * k));
  g.fillStyle = p.color ?? '#e8e8e6';
  g.font = `${p.weight ?? 700} ${(p.size ?? p.h * 0.8) * k}px Ubuntu, Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.letterSpacing = `${(p.spacing ?? 0) * k}px`;
  g.fillText(text, c.width / 2, c.height / 2);
  return finish(c);
}

const finish = (c: HTMLCanvasElement) => {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};

/** The engraved scale on top of a dial: labels round the rim. */
export function dialFace(labels: string[], accent = 0): CanvasTexture {
  const N = 512;
  const { c, g } = canvas(N, N);
  g.fillStyle = '#17181a';
  g.fillRect(0, 0, N, N);
  // Fine turned rings.
  for (let r = 8; r < 150; r += 5) {
    g.strokeStyle = r % 10 === 3 ? '#202225' : '#121315';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(N / 2, N / 2, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${labels.length > 12 ? 34 : 42}px Ubuntu, Arial, sans-serif`;
  labels.forEach((label, i) => {
    g.save();
    g.translate(N / 2, N / 2);
    g.rotate((i / labels.length) * Math.PI * 2);
    g.fillStyle = i === accent ? '#ff5a45' : '#ececea';
    g.fillText(label, 0, -196);
    g.restore();
  });
  return finish(c);
}

/** Lettering bent round a ring, for the face of the lens. */
export function ringText(text: string): CanvasTexture {
  const N = 1024;
  const { c, g } = canvas(N, N);
  g.fillStyle = '#d9dad8';
  g.font = '700 40px Ubuntu, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const radius = N * 0.435;
  let a = -g.measureText(text).width / radius / 2 - text.length * 0.0035;
  for (const ch of text) {
    const step = g.measureText(ch).width / radius + 0.007;
    g.save();
    g.translate(N / 2, N / 2);
    g.rotate(a + step / 2);
    g.fillText(ch, 0, -radius);
    g.restore();
    a += step;
  }
  return finish(c);
}

/** A cylinder whose side is cut into fine teeth: dials, lens grips. */
export function knurled(
  radius: number,
  height: number,
  teeth: number,
  depth = 0.018,
) {
  const geo = new CylinderGeometry(radius, radius, height, teeth * 4, 1);
  const pos = geo.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < radius * 0.99) continue;
    const step = Math.round(
      ((Math.atan2(x, z) + Math.PI) / (Math.PI * 2)) * teeth * 4,
    );
    const k = step % 4 < 2 ? 1 : (radius - depth) / radius;
    pos.setXYZ(i, x * k, pos.getY(i), z * k);
  }
  // Flat facets, so each tooth keeps a crisp edge.
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals();
  geo.dispose();
  return flat;
}

export function roundedRect(w: number, h: number, r: number): Shape {
  const s = new Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** A flat outline given depth along z, centred, with smooth rolled edges. */
export function slab(shape: Shape, depth: number, bevel = 0.045) {
  const geo = new ExtrudeGeometry(shape, {
    depth: Math.max(0.001, depth - bevel * 2),
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 6,
    curveSegments: 24,
  });
  geo.translate(0, 0, -(depth - bevel * 2) / 2);
  return geo;
}
