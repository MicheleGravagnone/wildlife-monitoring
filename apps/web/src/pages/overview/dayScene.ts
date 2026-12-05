/**
 * The WebGL renderer behind the daily-rhythm section: the pond in Park
 * Helenów, drawn behind the clock as the section's backdrop.
 *
 * Every hour is made of real photographs: the four relit looks (night, dawn,
 * day, dusk), blended two at a time. On top of that the shader does what a
 * camera would do, never a colour filter:
 *
 *  - Focus. The photo is out of focus while the section scrolls in and out,
 *    and sharp while it fills the screen (a rack focus). Its top and bottom
 *    edges are always soft, like a shallow depth of field, so they melt into
 *    the page's own blurred backdrop instead of ending on a hard line.
 *  - Light that travels. When the hour changes, the new light does not fade
 *    in everywhere at once: it reaches the sky first and comes down through
 *    the trees to the water (or, as it gets darker, the ground goes first and
 *    the sky last), with a soft, uneven edge.
 *  - The pond moves: inside a matte traced from the photo, the reflections
 *    drift and shimmer.
 *  - A fine grain sits on top.
 *
 * The lamps are lit in the photos themselves (dusk and night), so nothing
 * is painted on for them.
 *
 * It needs WebGL2 (for mipmaps on the photos, which make the blur smooth and
 * cheap). Without it, Rhythm.tsx shows the plain photos instead.
 */

export const SCENE_SIZE = { w: 1600, h: 1064 };

export const LOOKS = ['night', 'dawn', 'day', 'dusk'] as const;
export type SceneLook = (typeof LOOKS)[number];
export type Weights = [number, number, number, number];

export const LOOK_SRC: Record<SceneLook, string> = {
  night: '/assets/pk-hel-night.jpg',
  dawn: '/assets/pk-hel-dawn.jpg',
  day: '/assets/pk-hel.jpg',
  dusk: '/assets/pk-hel-dusk.jpg',
};
const WATER_SRC = '/assets/pk-hel-water.png';

/** How bright each look is, to tell which way the light is going. */
const LOOK_LIGHT: Weights = [0, 1, 2, 1];

export interface Camera {
  /** Zoom on top of cover-fit: 1 fills the frame exactly. */
  zoom: number;
  /** The photo point (0–1) that sits in the centre of the frame. */
  fx: number;
  fy: number;
}

/** Which part of the photo (0–1) the frame shows, for a camera. */
export function cameraMap(cam: Camera, frameW: number, frameH: number) {
  const k = Math.max(frameW / SCENE_SIZE.w, frameH / SCENE_SIZE.h) * cam.zoom;
  const ex = frameW / (SCENE_SIZE.w * k);
  const ey = frameH / (SCENE_SIZE.h * k);
  // Keep the focus far enough in that the frame never runs off the photo.
  const fx = Math.min(1 - ex / 2, Math.max(ex / 2, cam.fx));
  const fy = Math.min(1 - ey / 2, Math.max(ey / 2, cam.fy));
  return { ex, ey, fx, fy, k };
}

const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = vec2(0.5 * (a_pos.x + 1.0), 0.5 * (1.0 - a_pos.y));
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const TAPS = 24;

const FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o_col;
uniform sampler2D u_night, u_dawn, u_day, u_dusk, u_water;
uniform vec4 u_wa;         // the light we are leaving (night, dawn, day, dusk)
uniform vec4 u_wb;         // the light we are going to
uniform vec4 u_use;        // which photos are in either, so the rest are skipped
uniform float u_t;         // 0 → 1 through the change of light
uniform float u_dir;       // 1 getting lighter (sky first), -1 getting darker
uniform vec4 u_cam;        // ex, ey, fx, fy
uniform float u_px;        // photo pixels per canvas pixel
uniform float u_focus;     // blur radius from the rack focus, in canvas pixels
uniform vec2 u_edge;       // where the soft top and bottom edges start (0–1 of the frame)
uniform float u_time;      // seconds, for the water and the grain
uniform float u_ripple;    // 0 freezes the water (reduced motion)
uniform vec2 u_res;        // canvas pixels
uniform vec2 u_glint;      // a far light on the water: x across the frame, strength

// 2D simplex noise (Ashima / Stefan Gustavson, MIT).
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                      -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m; m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

// The photos mixed with these weights, at a mip level (0 = full detail).
vec3 photo(vec2 uv, vec4 w, float lod) {
  vec3 c = vec3(0.0);
  if (u_use.x > 0.0) c += textureLod(u_night, uv, lod).rgb * w.x;
  if (u_use.y > 0.0) c += textureLod(u_dawn, uv, lod).rgb * w.y;
  if (u_use.z > 0.0) c += textureLod(u_day, uv, lod).rgb * w.z;
  if (u_use.w > 0.0) c += textureLod(u_dusk, uv, lod).rgb * w.w;
  return c;
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  // Frame -> photo coordinates.
  vec2 uv = (v_uv - 0.5) * u_cam.xy + u_cam.zw;

  // The change of light, per pixel: each spot takes the new light at its
  // own moment. Sky first when it gets lighter, ground first when darker,
  // with a slow, uneven edge so it never reads as a straight wipe.
  float height = u_dir > 0.0 ? uv.y : 1.0 - uv.y;
  float order = clamp(0.62 * height
    + 0.38 * (0.5 + 0.5 * snoise(uv * vec2(2.4, 3.2) + 7.0)), 0.0, 1.0);
  const float S = 0.55;
  float local = smoothstep(0.0, 1.0, (u_t - order * S) / (1.0 - S));
  vec4 w = mix(u_wa, u_wb, local);

  // Water: reflections stretch along the surface, so the noise is fine
  // across rows and broad along them, and it drifts slowly.
  float water = textureLod(u_water, uv, 0.0).r;
  float t = u_time * u_ripple;
  float n1 = snoise(vec2(uv.x * 5.0 + t * 0.04, uv.y * 55.0 - t * 0.35));
  float n2 = snoise(vec2(uv.x * 14.0 - t * 0.06, uv.y * 150.0 + t * 0.6));
  vec2 d = vec2(n1 * 0.0016 + n2 * 0.0005, n2 * 0.0004) * water;

  // Focus: the rack focus for the whole frame, plus a shallow depth of field
  // that softens the top and bottom edges, where the photo meets the page.
  float edge = smoothstep(u_edge.x, 0.0, v_uv.y)
             + smoothstep(u_edge.y, 1.0, v_uv.y);
  float r = u_focus + edge * 34.0;         // canvas pixels
  float rPhoto = r * u_px;                 // photo pixels

  vec3 col;
  if (rPhoto < 0.75) {
    col = photo(uv + d, w, 0.0);
  } else {
    // A disc of taps on a golden-angle spiral, each read from a mip level
    // that matches the gap between taps, so the blur is smooth, not dotted.
    float lod = max(0.0, log2(rPhoto / sqrt(float(${TAPS})) * 1.6));
    vec2 spread = rPhoto / vec2(${SCENE_SIZE.w}.0, ${SCENE_SIZE.h}.0);
    float spin = hash(v_uv * u_res) * 6.2831;
    col = vec3(0.0);
    for (int i = 0; i < ${TAPS}; i++) {
      float fi = float(i) + 0.5;
      float a = fi * 2.39996 + spin;
      vec2 o = vec2(cos(a), sin(a)) * sqrt(fi / float(${TAPS}));
      col += photo(uv + d + o * spread, w, lod);
    }
    col /= float(${TAPS});
  }

  // A faint lift on the ripple crests, so the surface reads as moving
  // even where the reflection is flat.
  col += water * smoothstep(0.6, 1.0, n2) * 0.03 * (w.z + 0.6 * (w.y + w.w));

  // The park's light from the map above, caught on the pond: a column under
  // its place on screen, broken up and swayed by the same ripples, only where
  // the matte says there is water.
  if (u_glint.y > 0.0) {
    float dx = (v_uv.x - u_glint.x + n1 * 0.012 + n2 * 0.006) * u_res.x / u_res.y;
    float spread = mix(0.012, 0.05, smoothstep(0.45, 0.85, v_uv.y));
    float column = exp(-dx * dx / (spread * spread));
    float broken = 0.25 + 0.75 * smoothstep(-0.15, 0.75, n2 + 0.45 * n1);
    float reach = smoothstep(0.42, 0.54, v_uv.y) * smoothstep(0.84, 0.62, v_uv.y);
    vec3 lamp = vec3(1.0, 0.87, 0.62) * column * broken * reach * water * u_glint.y;
    col = 1.0 - (1.0 - col) * (1.0 - clamp(lamp, 0.0, 1.0));
  }

  // Fine grain, a touch stronger in the dark like a real sensor.
  float g = hash(v_uv * u_res + fract(u_time * 13.0) * 91.0) - 0.5;
  col += g * (0.014 + 0.03 * w.x);

  o_col = vec4(col, 1.0);
}`;

export interface DrawState {
  cam: Camera;
  /** Blur radius from the rack focus, in canvas pixels. */
  focus: number;
  /** Where the soft edges start, as a share of the frame from the top and bottom. */
  edgeTop: number;
  edgeBottom: number;
  time: number;
  ripple: boolean;
  /** A light reflected on the water: where across the frame (0–1), how bright. */
  glint?: { x: number; strength: number };
}

const same = (a: Weights, b: Weights) =>
  a.every((v, i) => Math.abs(v - b[i]) < 1e-3);
const light = (w: Weights) => w.reduce((s, v, i) => s + v * LOOK_LIGHT[i], 0);

export class DayScene {
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private tex: WebGLTexture[] = [];
  private loaded = 0;
  private u: Record<string, WebGLUniformLocation | null> = {};
  /** True once every photo is on the GPU. */
  ready = false;
  onReady?: () => void;

  // The change of light in progress: from wa to wb, t from 0 to 1.
  private wa: Weights = [1, 0, 0, 0];
  private wb: Weights = [1, 0, 0, 0];
  private t = 1;
  private dir = 1;

  static create(canvas: HTMLCanvasElement): DayScene | null {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      powerPreference: 'low-power',
    });
    if (!gl) return null;
    try {
      return new DayScene(gl);
    } catch {
      return null;
    }
  }

  private constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
    this.prog = prog;
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    for (const name of [
      'u_night',
      'u_dawn',
      'u_day',
      'u_dusk',
      'u_water',
      'u_wa',
      'u_wb',
      'u_use',
      'u_t',
      'u_dir',
      'u_cam',
      'u_px',
      'u_focus',
      'u_edge',
      'u_time',
      'u_ripple',
      'u_res',
      'u_glint',
    ])
      this.u[name] = gl.getUniformLocation(prog, name);

    const srcs = [...LOOKS.map((l) => LOOK_SRC[l]), WATER_SRC];
    const names = ['u_night', 'u_dawn', 'u_day', 'u_dusk', 'u_water'];
    srcs.forEach((src, i) => {
      const t = gl.createTexture()!;
      this.tex.push(t);
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
      // A 1px black placeholder until the photo arrives.
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([0, 0, 0, 255]),
      );
      gl.uniform1i(this.u[names[i]], i);
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (gl.isContextLost()) return;
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          img,
        );
        // Mipmaps: smaller, pre-blurred copies the blur reads from.
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(
          gl.TEXTURE_2D,
          gl.TEXTURE_MIN_FILTER,
          gl.LINEAR_MIPMAP_LINEAR,
        );
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (++this.loaded === srcs.length) {
          this.ready = true;
          this.onReady?.();
        }
      };
      img.src = src;
    });
  }

  /**
   * Sets the light to move to. A change already under way carries on from
   * where it is, so quick changes never jump.
   */
  setLight(target: Weights, instant = false) {
    if (same(target, this.wb)) return;
    const k = this.t * this.t * (3 - 2 * this.t);
    const now = this.wa.map((v, i) => v + (this.wb[i] - v) * k) as Weights;
    this.wa = instant ? target : now;
    this.wb = target;
    this.t = instant ? 1 : 0;
    this.dir = light(target) >= light(now) ? 1 : -1;
  }

  /** True while a change of light is still playing. */
  get moving() {
    return this.t < 1;
  }

  /** Moves the change of light on by dt seconds. */
  advance(dt: number, seconds = 1.9) {
    this.t = Math.min(1, this.t + dt / seconds);
  }

  draw(s: DrawState) {
    const { gl } = this;
    const c = gl.canvas as HTMLCanvasElement;
    const m = cameraMap(s.cam, c.width, c.height);
    const use = this.wa.map((v, i) => (v + this.wb[i] > 1e-3 ? 1 : 0));
    gl.viewport(0, 0, c.width, c.height);
    gl.uniform4fv(this.u.u_wa, this.wa);
    gl.uniform4fv(this.u.u_wb, this.wb);
    gl.uniform4fv(this.u.u_use, use);
    gl.uniform1f(this.u.u_t, this.t);
    gl.uniform1f(this.u.u_dir, this.dir);
    gl.uniform4f(this.u.u_cam, m.ex, m.ey, m.fx, m.fy);
    gl.uniform1f(this.u.u_px, 1 / m.k);
    gl.uniform1f(this.u.u_focus, s.focus);
    gl.uniform2f(this.u.u_edge, s.edgeTop, 1 - s.edgeBottom);
    gl.uniform1f(this.u.u_time, s.time);
    gl.uniform1f(this.u.u_ripple, s.ripple ? 1 : 0);
    gl.uniform2f(this.u.u_res, c.width, c.height);
    gl.uniform2f(this.u.u_glint, s.glint?.x ?? 0, s.glint?.strength ?? 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose() {
    const { gl } = this;
    this.tex.forEach((t) => gl.deleteTexture(t));
    gl.deleteProgram(this.prog);
  }
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * How much of each photo to use at a (fractional) local hour, given today's
 * sunrise and sunset. At most two looks are ever mixed.
 */
export function lookWeights(
  h: number,
  sunrise: number,
  sunset: number,
): Weights {
  // Key moments: [hour, look index]. Night 0, dawn 1, day 2, dusk 3.
  const keys: [number, number][] = [
    [sunrise - 1.4, 0],
    [sunrise + 0.3, 1],
    [sunrise + 2.2, 2],
    [sunset - 1.9, 2],
    [sunset - 0.1, 3],
    [sunset + 1.3, 0],
  ];
  const w: Weights = [0, 0, 0, 0];
  if (h <= keys[0][0] || h >= keys[keys.length - 1][0]) {
    w[0] = 1;
    return w;
  }
  for (let i = 0; i < keys.length - 1; i++) {
    const [h0, a] = keys[i];
    const [h1, b] = keys[i + 1];
    if (h >= h0 && h <= h1) {
      const t = smooth(h0, h1, h);
      w[a] += 1 - t;
      w[b] += t;
      return w;
    }
  }
  w[2] = 1;
  return w;
}
