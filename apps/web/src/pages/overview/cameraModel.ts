/**
 * The Trop camera: a classic mirrorless body built from scratch in code:
 * bevelled magnesium plates, grained leatherette, the three engraved top
 * dials, the finder hump and hot shoe, a prime lens with its knurled rings
 * and coated glass, and the back with screen, finder cup, keys and thumb pad.
 *
 * Units: 30 mm ≈ 1. The lens points to +z. Parts on the back are placed in a
 * group turned half round, so there +x is the reader's right.
 */
import {
  CircleGeometry,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RingGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  type BufferGeometry,
  type Material,
  type Texture,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  dialFace,
  grain,
  knurled,
  lettering,
  materials,
  ringText,
  roundedRect,
  slab,
} from './cameraParts';

const W = 4.3;
const DEPTH = 1.26;
/** The body proper runs between these; the hump and dials stand above. */
const BOTTOM = -1.42;
const TOP = 0.98;
/** The whole camera is dropped by this so that it turns about its middle. */
export const DROP = -0.12;

/** The screen and thumb pad, in the back's own coordinates. */
export const SCREEN = {
  x: -0.5,
  y: -0.34 + DROP,
  z: DEPTH / 2 + 0.178,
  w: 2.52,
  h: 1.68,
};
export const PAD = {
  x: 1.4,
  y: -0.5 + DROP,
  z: DEPTH / 2 + 0.12,
  /** From the centre key to the left and right keys. */
  reach: 0.29,
  key: 0.19,
};
/** The camera's highest and lowest points, for framing it whole. */
export const CROWN = 1.62 + DROP;
export const FOOT = BOTTOM + DROP;
/** Half the depth, for framing the back. */
export const BACK = DEPTH / 2 + 0.18;
export const FLOOR = BOTTOM + DROP - 0.16;

export function buildCamera() {
  const root = new Group();
  const camera = new Group();
  camera.position.y = DROP;
  root.add(camera);

  const normal = grain();
  const m = materials(normal);
  const owned: { dispose(): void }[] = [normal, ...Object.values(m)];

  type At = [number, number, number];
  const add = (
    geo: BufferGeometry,
    mat: Material,
    at: At,
    parent: Group = camera,
  ) => {
    const mesh = new Mesh(geo, mat);
    mesh.position.set(...at);
    parent.add(mesh);
    owned.push(geo);
    return mesh;
  };
  const box = (
    w: number,
    h: number,
    d: number,
    r: number,
    mat: Material,
    at: At,
    parent?: Group,
  ) => add(new RoundedBoxGeometry(w, h, d, 5, r), mat, at, parent);
  /** A cylinder lying along z (a button, a ring seen head on). */
  const disc = (
    r: number,
    depth: number,
    mat: Material,
    at: At,
    parent?: Group,
    r2 = r,
  ) => {
    const mesh = add(new CylinderGeometry(r, r2, depth, 64), mat, at, parent);
    mesh.rotation.x = Math.PI / 2;
    return mesh;
  };
  const ring = (
    r: number,
    tube: number,
    mat: Material,
    at: At,
    parent?: Group,
  ) => add(new TorusGeometry(r, tube, 20, 96), mat, at, parent);
  const decal = (
    map: Texture,
    w: number,
    h: number,
    at: At,
    parent: Group = camera,
  ) => {
    const mat = new MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
      opacity: 0.92,
    });
    owned.push(map, mat);
    return add(new PlaneGeometry(w, h), mat, at, parent);
  };
  const print = (
    text: string,
    w: number,
    h: number,
    at: At,
    parent?: Group,
    spacing = 0,
  ) => decal(lettering(text, { w, h, spacing }), w, h, at, parent);

  // ---- Body: top and bottom plates, leatherette between ----
  const plate = (y0: number, y1: number, mat: Material, grow = 0) => {
    const mesh = add(
      slab(roundedRect(W + grow, y1 - y0, 0.2), DEPTH + grow, 0.07),
      mat,
      [0, (y0 + y1) / 2, 0],
    );
    return mesh;
  };
  plate(BOTTOM, TOP, m.paint);
  // Leatherette wraps the middle, a hair proud of the metal.
  add(
    slab(roundedRect(W + 0.022, 1.86, 0.1), DEPTH + 0.022, 0.06),
    m.leather,
    [0, -0.34, 0],
  );
  // The fine step where the top plate begins.
  box(W + 0.03, 0.028, DEPTH + 0.03, 0.01, m.steel, [0, 0.555, 0]);
  box(W + 0.01, 0.02, DEPTH + 0.01, 0.008, m.black, [0, -1.27, 0]);

  // ---- Grip (the reader's left, seen from the front) ----
  const grip = new Shape();
  grip.moveTo(-0.38, -0.93);
  grip.lineTo(0.34, -0.93);
  grip.quadraticCurveTo(0.44, -0.9, 0.43, -0.7);
  grip.lineTo(0.37, 0.72);
  grip.quadraticCurveTo(0.34, 0.9, 0.14, 0.9);
  grip.lineTo(-0.24, 0.9);
  grip.quadraticCurveTo(-0.45, 0.88, -0.44, 0.65);
  grip.lineTo(-0.45, -0.72);
  grip.quadraticCurveTo(-0.45, -0.9, -0.38, -0.93);
  add(slab(grip, 0.58, 0.2), m.leather, [-1.66, -0.32, DEPTH / 2 + 0.14]);

  // ---- Finder hump, with its slanted shoulders ----
  const hump = new Shape();
  hump.moveTo(-0.84, 0);
  hump.lineTo(0.84, 0);
  hump.lineTo(0.57, 0.52);
  hump.quadraticCurveTo(0.54, 0.6, 0.45, 0.6);
  hump.lineTo(-0.45, 0.6);
  hump.quadraticCurveTo(-0.54, 0.6, -0.57, 0.52);
  hump.closePath();
  add(slab(hump, DEPTH + 0.1, 0.055), m.paint, [0, TOP - 0.05, 0.04]);
  box(1.0, 0.32, 0.05, 0.02, m.black, [0, 1.27, DEPTH / 2 + 0.09]);
  print('TROP', 0.92, 0.2, [0, 1.27, DEPTH / 2 + 0.12], undefined, 0.05);

  // Hot shoe.
  box(0.74, 0.06, 0.72, 0.015, m.steel, [0, 1.545, -0.04]);
  for (const side of [-1, 1]) {
    box(0.09, 0.07, 0.72, 0.012, m.steel, [side * 0.34, 1.59, -0.04]);
    box(0.17, 0.03, 0.72, 0.008, m.steel, [side * 0.29, 1.63, -0.04]);
  }
  box(0.5, 0.012, 0.5, 0.004, m.black, [0, 1.578, -0.04]);

  // ---- Top dials ----
  const dial = (
    x: number,
    z: number,
    r: number,
    h: number,
    labels: string[],
    base = TOP,
  ) => {
    add(new CylinderGeometry(r * 0.9, r * 0.96, 0.09, 64), m.paint, [
      x,
      base + 0.035,
      z,
    ]);
    add(knurled(r, h, Math.round(r * 150)), m.knurl, [
      x,
      base + 0.08 + h / 2,
      z,
    ]);
    // A polished chamfer round the engraved face.
    add(new CylinderGeometry(r * 0.9, r * 0.97, 0.04, 64), m.steel, [
      x,
      base + 0.095 + h,
      z,
    ]);
    const map = dialFace(labels);
    const face = new MeshStandardMaterial({
      map,
      roughness: 0.45,
      metalness: 0.4,
    });
    owned.push(map, face);
    const top = add(new CircleGeometry(r * 0.88, 64), face, [
      x,
      base + 0.118 + h,
      z,
    ]);
    top.rotation.x = -Math.PI / 2;
    add(new CylinderGeometry(r * 0.2, r * 0.22, 0.05, 40), m.knurl, [
      x,
      base + 0.14 + h,
      z,
    ]);
  };
  // Seen from the front, the reader's right carries ISO.
  dial(1.55, -0.04, 0.47, 0.25, [
    'A',
    '125',
    '200',
    '400',
    '800',
    '1600',
    '3200',
    '6400',
    '12800',
    'L',
    'H',
    'C',
  ]);
  dial(-1.08, -0.1, 0.45, 0.24, [
    'A',
    '15',
    '30',
    '60',
    '125',
    '250',
    '500',
    '1000',
    '2000',
    '4000',
    '8000',
    'B',
    'T',
  ]);
  dial(-1.8, -0.26, 0.31, 0.2, ['0', '+1', '+2', '+3', 'C', '-3', '-2', '-1']);
  // Shutter release on its power collar, with a threaded socket.
  add(new CylinderGeometry(0.27, 0.28, 0.12, 64), m.knurl, [
    -1.74,
    TOP + 0.06,
    0.38,
  ]);
  box(0.16, 0.08, 0.2, 0.03, m.knurl, [-1.74, TOP + 0.08, 0.68]);
  add(new CylinderGeometry(0.17, 0.18, 0.13, 48), m.steel, [
    -1.74,
    TOP + 0.17,
    0.38,
  ]);
  add(new CylinderGeometry(0.06, 0.06, 0.02, 32), m.black, [
    -1.74,
    TOP + 0.245,
    0.38,
  ]);
  add(new CylinderGeometry(0.1, 0.105, 0.09, 40), m.knurl, [
    -0.78,
    TOP + 0.05,
    0.46,
  ]);
  // Front command dial, half sunk into the grip's shoulder.
  const front = add(knurled(0.19, 0.46, 40, 0.014), m.knurl, [
    -1.74,
    0.78,
    DEPTH / 2 + 0.02,
  ]);
  front.rotation.z = Math.PI / 2;

  // ---- Front details ----
  disc(0.11, 0.06, m.black, [1.5, 0.25, DEPTH / 2 + 0.02]);
  disc(0.075, 0.07, m.glass, [1.5, 0.25, DEPTH / 2 + 0.03]);
  disc(0.17, 0.08, m.steel, [1.52, -0.62, DEPTH / 2 + 0.03]);
  disc(0.135, 0.12, m.paint, [1.52, -0.62, DEPTH / 2 + 0.04]);
  disc(0.12, 0.08, m.knurl, [-1.02, 0.3, DEPTH / 2 + 0.03]);

  // ---- Lens ----
  const lens = new Group();
  lens.position.set(0.12, -0.27, DEPTH / 2);
  camera.add(lens);
  /** A section of the barrel from z0 to z1. */
  const tube = (r: number, z0: number, z1: number, mat: Material) =>
    disc(r, z1 - z0, mat, [0, 0, (z0 + z1) / 2], lens);
  const teeth = (
    r: number,
    z0: number,
    z1: number,
    n: number,
    mat: Material,
  ) => {
    const mesh = add(
      knurled(r, z1 - z0, n, 0.024),
      mat,
      [0, 0, (z0 + z1) / 2],
      lens,
    );
    mesh.rotation.x = Math.PI / 2;
  };
  tube(1.06, -0.02, 0.1, m.steel);
  tube(1.0, 0.08, 0.2, m.paint);
  teeth(1.03, 0.2, 0.46, 96, m.knurl); // aperture ring
  tube(0.99, 0.46, 0.52, m.paint);
  ring(0.995, 0.014, m.steel, [0, 0, 0.52], lens);
  tube(0.97, 0.52, 0.62, m.paint);
  teeth(1.01, 0.62, 1.2, 150, m.rubber); // focus ring
  tube(0.97, 1.2, 1.28, m.paint);
  // The front tube is open: a lathe profile with a lip and a stepped inside.
  const mouth = add(
    new LatheGeometry(
      [
        [0.97, 0],
        [0.975, 0.24],
        [0.955, 0.285],
        [0.9, 0.295],
        [0.86, 0.27],
        [0.8, 0.25],
        [0.78, 0.17],
        [0.72, 0.16],
        [0.7, 0.07],
        [0.63, 0.06],
        [0.61, 0],
      ].map(([x, y]) => new Vector2(x, y)),
      96,
    ),
    m.paint,
    [0, 0, 1.28],
    lens,
  );
  mouth.rotation.x = Math.PI / 2;
  const nameMap = ringText('TROP LENS  ASPHERICAL  33mm  1:1.4  ø58');
  const nameMat = new MeshBasicMaterial({
    map: nameMap,
    transparent: true,
    depthWrite: false,
  });
  owned.push(nameMap, nameMat);
  add(
    new RingGeometry(0.62, 0.9, 96),
    nameMat,
    [0, 0, 1.532],
    lens,
  ).scale.setScalar(0.99);
  // Behind the glass: stepped baffles, the iris and a far element.
  disc(0.62, 0.02, m.black, [0, 0, 1.0], lens);
  for (const [r, z] of [
    [0.56, 1.1],
    [0.47, 1.06],
    [0.37, 1.03],
  ] as const)
    ring(r, 0.018, m.rubber, [0, 0, z], lens);
  const iris = add(
    new RingGeometry(0.15, 0.36, 9),
    m.knurl,
    [0, 0, 1.03],
    lens,
  );
  iris.rotation.z = 0.2;
  const inner = add(
    new SphereGeometry(0.27, 48, 24),
    m.glass,
    [0, 0, 1.0],
    lens,
  );
  inner.scale.z = 0.35;
  const element = add(
    new SphereGeometry(1.25, 96, 48, 0, Math.PI * 2, 0, 0.5),
    m.glass,
    [0, 0, 0.215],
    lens,
  );
  element.rotation.x = Math.PI / 2;
  ring(0.605, 0.022, m.steel, [0, 0, 1.31], lens);
  // Index marks.
  disc(0.035, 0.03, m.red, [0, 1.035, 0.55], lens).rotation.x = 0;
  const scale = print('16  11  8  5.6  4  2.8  2  1.4  A', 1.15, 0.085, [
    0.12,
    -0.27 + 1.047,
    DEPTH / 2 + 0.33,
  ]);
  scale.rotation.x = -Math.PI / 2;

  // ---- Strap lugs ----
  for (const side of [-1, 1]) {
    box(0.1, 0.24, 0.2, 0.035, m.steel, [side * (W / 2 + 0.025), 0.72, -0.05]);
    ring(0.11, 0.028, m.steel, [side * (W / 2 + 0.11), 0.72, -0.05]);
  }
  // Side door seam.
  box(0.012, 1.3, 0.75, 0.005, m.black, [W / 2 + 0.012, -0.35, 0]);

  // ---- Back ----
  const back = new Group();
  back.rotation.y = Math.PI;
  camera.add(back);
  const Z = DEPTH / 2;
  const sx = SCREEN.x;
  const sy = SCREEN.y - DROP;
  // The tilting screen: its own thin slab, hinged, with a glass face.
  add(
    slab(roundedRect(SCREEN.w + 0.28, SCREEN.h + 0.26, 0.12), 0.18, 0.035),
    m.paint,
    [sx, sy, Z + 0.07],
    back,
  );
  add(
    slab(roundedRect(SCREEN.w + 0.12, SCREEN.h + 0.11, 0.06), 0.03, 0.01),
    m.black,
    [sx, sy, Z + 0.16],
    back,
  );
  for (const dy of [-0.55, 0.55])
    box(
      0.1,
      0.34,
      0.13,
      0.04,
      m.knurl,
      [sx - SCREEN.w / 2 - 0.16, sy + dy, Z + 0.05],
      back,
    );

  // Finder: a slim rubber eyecup round the eyepiece.
  const cup = roundedRect(0.94, 0.56, 0.22);
  cup.holes.push(roundedRect(0.74, 0.4, 0.15));
  add(slab(cup, 0.16, 0.035), m.rubber, [0, 1.12, Z + 0.12], back);
  box(0.76, 0.42, 0.04, 0.015, m.black, [0, 1.12, Z + 0.08], back);
  const ocular = add(
    new SphereGeometry(0.19, 48, 24),
    m.glass,
    [0, 1.12, Z + 0.08],
    back,
  );
  ocular.scale.z = 0.3;
  // Diopter wheel.
  const diopter = add(
    knurled(0.09, 0.09, 22, 0.012),
    m.knurl,
    [0.59, 1.12, Z + 0.08],
    back,
  );
  diopter.rotation.z = Math.PI / 2;

  /** A round key with a chrome seat. */
  const key = (x: number, y: number, r: number) => {
    ring(r + 0.022, 0.014, m.black, [x, y, Z + 0.015], back);
    disc(r * 0.94, 0.11, m.knurl, [x, y, Z + 0.04], back, r);
  };
  key(-1.8, 0.82, 0.1); // delete
  print('✕', 0.12, 0.12, [-1.8, 0.82, Z + 0.1], back);
  key(-1.38, 0.82, 0.1); // playback
  print('▶', 0.11, 0.11, [-1.38, 0.82, Z + 0.1], back);
  key(0.98, 0.84, 0.1);
  print('AEL', 0.28, 0.085, [0.98, 0.66, Z + 0.05], back);
  key(1.88, 0.84, 0.1);
  print('AFL', 0.28, 0.085, [1.88, 0.66, Z + 0.05], back);
  // Rear command dial.
  box(0.62, 0.22, 0.05, 0.02, m.black, [1.43, 0.84, Z + 0.005], back);
  const wheel = add(
    knurled(0.095, 0.52, 30, 0.012),
    m.knurl,
    [1.43, 0.8, Z + 0.005],
    back,
  );
  wheel.rotation.z = Math.PI / 2;

  // Focus lever.
  ring(0.15, 0.022, m.knurl, [1.22, 0.24, Z + 0.015], back);
  disc(0.07, 0.15, m.paint, [1.22, 0.24, Z + 0.05], back);
  disc(0.095, 0.05, m.rubber, [1.22, 0.24, Z + 0.14], back, 0.08);
  key(1.7, 0.27, 0.095);

  // Thumb pad: a ring of four keys round MENU/OK.
  const px = PAD.x;
  const py = PAD.y - DROP;
  disc(0.43, 0.04, m.black, [px, py, Z + 0.012], back);
  for (let i = 0; i < 4; i++) {
    const petal = add(
      slab(
        arc(0.19, 0.39, Math.PI / 4 + 0.055, (3 * Math.PI) / 4 - 0.055),
        0.09,
        0.025,
      ),
      m.knurl,
      [px, py, Z + 0.05],
      back,
    );
    petal.rotation.z = (i * Math.PI) / 2;
  }
  disc(0.158, 0.12, m.paint, [px, py, Z + 0.055], back, 0.17);
  ring(0.155, 0.012, m.steel, [px, py, Z + 0.115], back);

  key(1.7, -1.1, 0.095);
  print('DISP/BACK', 0.52, 0.09, [1.67, -1.29, Z + 0.025], back);
  print('MENU', 0.3, 0.085, [1.4, -0.98, Z + 0.025], back);
  // Thumb rest.
  add(
    slab(roundedRect(0.24, 1.05, 0.11), 0.22, 0.09),
    m.leather,
    [2.0, -0.28, Z + 0.02],
    back,
  );

  return { root, back, materials: m, owned };
}

/** A segment of a ring, as an outline. */
function arc(r0: number, r1: number, a0: number, a1: number): Shape {
  const s = new Shape();
  s.absarc(0, 0, r1, a0, a1, false);
  s.absarc(0, 0, r0, a1, a0, true);
  s.closePath();
  return s;
}
