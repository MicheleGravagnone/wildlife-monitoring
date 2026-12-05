/**
 * The WebGL renderer for the walk: the Arturówek woodland, and the eight
 * animals standing inside it rather than pasted over it. Each animal is a
 * flat cut-out at its own distance, and the renderer gives it what a camera
 * and the air would:
 *
 *  - focus: sharp at the distance the camera is looking, soft away from it;
 *  - haze: the further off, the more it takes the colour of the wood behind;
 *  - light wrap: the background light spills over its edges;
 *  - ground: a shadow under it, and blades of grass over its feet.
 *
 * Nothing is tinted by hand: every colour comes from the photographs, which
 * are the relit versions for the hour.
 */

import { CAST, place, smooth, type View } from './walk';

export interface WoodArt {
  wood: string;
  leaves: string;
  animal: (key: string) => string;
}

export interface WoodDraw {
  view: View;
  /** Blend from the first set of photos to the second. */
  mix: number;
  /** The mist's colour, 0–1. */
  mist: [number, number, number];
  time: number;
  /** The animal under the pointer. */
  lit: string | null;
}

/** Clear margin added round each cut-out, so blur and mip levels fade into
 * nothing instead of smearing the picture's own edge into a rectangle. */
const PAD = 1.3;

const VERT = `#version 300 es
in vec2 a_pos;
uniform vec4 u_rect;       // left, bottom, width, height in clip space
out vec2 v_uv;             // 0–1 across the rectangle, from its top left
out vec2 v_screen;         // 0–1 across the view, from its top left
void main() {
  vec2 p = u_rect.xy + a_pos * u_rect.zw;
  v_uv = vec2(a_pos.x, 1.0 - a_pos.y);
  v_screen = vec2(0.5 + 0.5 * p.x, 0.5 - 0.5 * p.y);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
const float PAD = ${PAD.toFixed(2)};
in vec2 v_uv, v_screen;
out vec4 o_col;
uniform sampler2D u_woodA, u_woodB, u_a, u_b;
uniform int u_pass;        // 0 woodland, 1 shadow, 2 animal, 3 near leaves
uniform float u_mix, u_time, u_zoom, u_alpha, u_blur, u_haze, u_lit, u_aspect;
uniform vec3 u_mist;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

// A soft disc of taps over a matching mip level: blur without blockiness.
vec4 soft(sampler2D t, vec2 uv, float lod) {
  if (lod < 0.4) return texture(t, uv);
  vec2 r = exp2(lod) / vec2(textureSize(t, 0));
  vec4 c = textureLod(t, uv, lod - 1.0) * 2.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 2.39996;
    vec2 o = vec2(cos(a), sin(a)) * r * (0.45 + 0.55 * float(i) / 7.0);
    c += textureLod(t, uv + o, lod - 1.0);
  }
  return c / 10.0;
}

// The woodland behind a point of the screen, covering the view.
vec3 wood(vec2 screen, float lod) {
  const float PHOTO = 900.0 / 506.0;
  vec2 k = u_aspect > PHOTO ? vec2(1.0, PHOTO / u_aspect) : vec2(u_aspect / PHOTO, 1.0);
  vec2 uv = (screen - vec2(0.5, 0.54)) * k / u_zoom + vec2(0.55, 0.60);
  return mix(soft(u_woodA, uv, lod).rgb, soft(u_woodB, uv, lod).rgb, u_mix);
}

// The textures hold premultiplied alpha, so their mip levels stay clean.
vec4 straight(vec4 c) { return vec4(c.rgb / max(c.a, 0.001), c.a); }

void main() {
  if (u_pass == 0) {
    vec3 c = wood(v_screen, u_blur);
    // Mist lying along the path, drifting.
    float band = exp(-pow((v_screen.y - 0.53) / 0.12, 2.0));
    float n = noise(vec2(v_screen.x * 3.2 + u_time * 0.035, v_screen.y * 9.0))
            * noise(vec2(v_screen.x * 7.0 - u_time * 0.02, v_screen.y * 4.0));
    c = mix(c, u_mist, band * (0.12 + 0.5 * n));
    // The edges of the frame fall off, holding the eye in the middle.
    vec2 q = (v_screen - 0.5) * vec2(1.0, 0.9);
    c *= 1.0 - 0.55 * smoothstep(0.28, 0.72, length(q));
    c += (hash(gl_FragCoord.xy + fract(u_time) * 61.0) - 0.5) * 0.016;
    o_col = vec4(c, 1.0);
  } else if (u_pass == 1) {
    // Shadow, thrown a little to the left: the sun stands to the right.
    vec2 q = (v_uv - 0.5) * 2.0;
    q.x += q.y * 0.18;
    o_col = vec4(0.0, 0.015, 0.008, u_alpha * 0.72 * smoothstep(1.0, 0.12, length(q)));
  } else if (u_pass == 2) {
    vec4 c = straight(mix(soft(u_a, v_uv, u_blur), soft(u_b, v_uv, u_blur), u_mix));
    vec2 own = (v_uv - 0.5) * PAD + 0.5;   // 0–1 across the cut-out itself
    // Feet in the grass: an uneven line of blades eats the bottom edge, and
    // the real grass behind shows between them.
    float up = 1.0 - own.y;
    float x = own.x + own.y * 0.015 * sin(u_time * 0.9 + v_uv.x * 30.0);
    float blades = 0.025 + 0.085 * pow(noise(vec2(x * 38.0, 3.0)), 1.6)
                 + 0.075 * pow(noise(vec2(x * 105.0, 9.0)), 3.0);
    c.a *= smoothstep(blades * 0.55, blades + 0.02, up);
    if (c.a < 0.004) discard;
    vec3 around = wood(v_screen, 4.2);
    // Light from behind spilling over the edges of the silhouette.
    float inside = mix(textureLod(u_a, v_uv, 4.6).a, textureLod(u_b, v_uv, 4.6).a, u_mix);
    float rim = clamp((1.0 - inside) * 1.5, 0.0, 1.0);
    c.rgb = 1.0 - (1.0 - c.rgb) * (1.0 - around * rim * 0.75);
    // Air between the animal and the lens.
    c.rgb = mix(c.rgb, around * 1.08 + u_mist * 0.1, u_haze);
    c.rgb *= 1.0 + 0.2 * u_lit;
    c.rgb += (hash(gl_FragCoord.xy + fract(u_time) * 61.0) - 0.5) * 0.016;
    o_col = vec4(c.rgb, c.a * u_alpha);
  } else {
    // Leaves close to the lens, swimming past as the camera walks.
    vec2 uv = (v_screen - vec2(0.5, 0.3)) / u_zoom + vec2(0.62, 0.22);
    vec4 c = straight(mix(soft(u_a, uv, 3.2), soft(u_b, uv, 3.2), u_mix));
    float edge = smoothstep(0.16, 0.5, abs(v_screen.x - 0.5));
    edge = max(edge, smoothstep(0.34, 0.04, v_screen.y));
    float inFrame = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    o_col = vec4(c.rgb * 0.42, c.a * u_alpha * edge * inFrame);
  }
}`;

const UNIFORMS = [
  'u_rect',
  'u_pass',
  'u_mix',
  'u_time',
  'u_zoom',
  'u_alpha',
  'u_blur',
  'u_haze',
  'u_lit',
  'u_aspect',
  'u_mist',
];

function padded(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * PAD);
  c.height = Math.round(img.naturalHeight * PAD);
  c.getContext('2d')!.drawImage(
    img,
    (c.width - img.naturalWidth) / 2,
    (c.height - img.naturalHeight) / 2,
  );
  return c;
}

export class WoodScene {
  private gl: WebGL2RenderingContext;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private textures = new Map<string, WebGLTexture | null>();
  onLoad?: () => void;

  static create(canvas: HTMLCanvasElement): WoodScene | null {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      powerPreference: 'low-power',
    });
    if (!gl) return null;
    try {
      return new WoodScene(gl);
    } catch {
      return null;
    }
  }

  private constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const n of UNIFORMS) this.u[n] = gl.getUniformLocation(prog, n);
    ['u_woodA', 'u_woodB', 'u_a', 'u_b'].forEach((n, i) =>
      gl.uniform1i(gl.getUniformLocation(prog, n), i),
    );
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** The texture for a file, or null while it is still on its way. */
  private texture(src: string): WebGLTexture | null {
    const have = this.textures.get(src);
    if (have !== undefined) return have;
    this.textures.set(src, null);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const { gl } = this;
      if (gl.isContextLost()) return;
      const t = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        src.includes('/cut-') ? padded(img) : img,
      );
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.textures.set(src, t);
      this.onLoad?.();
    };
    img.src = src;
    return null;
  }

  /** Binds a blend pair to two units; false until both have arrived. */
  private bind(unit: number, a: string, b: string) {
    const ta = this.texture(a);
    const tb = this.texture(b);
    if (!ta || !tb) return false;
    [ta, tb].forEach((t, i) => {
      this.gl.activeTexture(this.gl.TEXTURE0 + unit + i);
      this.gl.bindTexture(this.gl.TEXTURE_2D, t);
    });
    return true;
  }

  /** Draws a frame; false while the woodland itself is still loading. */
  draw(from: WoodArt, to: WoodArt, s: WoodDraw): boolean {
    const { gl, u } = this;
    const c = gl.canvas as HTMLCanvasElement;
    const aspect = c.width / c.height;
    if (!this.bind(0, from.wood, to.wood)) return false;
    gl.viewport(0, 0, c.width, c.height);
    gl.uniform1f(u.u_mix, s.mix);
    gl.uniform1f(u.u_time, s.time);
    gl.uniform1f(u.u_aspect, aspect);
    gl.uniform3fv(u.u_mist, s.mist);
    const zoom = 1.06 + (s.view.z + 0.75) * 0.052;
    gl.uniform1f(u.u_zoom, zoom);

    const quad = (x: number, y: number, w: number, h: number) => {
      // Screen units (from the centre, in heights) to clip space.
      gl.uniform4f(u.u_rect, (2 * x) / aspect, 2 * y, (2 * w) / aspect, 2 * h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    const full = () => {
      gl.uniform4f(u.u_rect, -1, -1, 2, 2);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    gl.uniform1i(u.u_pass, 0);
    gl.uniform1f(u.u_blur, 1.15);
    full();

    const cast = CAST.map((who) => ({ who, at: place(who, s.view, aspect) }))
      .filter((x) => x.at.alpha > 0.002)
      .sort((a, b) => b.at.d - a.at.d);
    for (const { who, at } of cast) {
      if (!this.bind(2, from.animal(who.key), to.animal(who.key))) continue;
      // Away from the focus distance means soft; far means hazy too.
      const off = Math.abs(at.d - s.view.focus) / at.d;
      // Far off, a shadow shrinks to a stray dash: it fades with distance.
      gl.uniform1f(u.u_alpha, at.alpha * (1 - smooth(2.4, 3.8, at.d)));
      gl.uniform1i(u.u_pass, 1);
      const sw = at.width * 1.18;
      const sh = at.height * 0.2;
      quad(at.x - sw * 0.56, at.y - sh * 0.4, sw, sh);
      gl.uniform1i(u.u_pass, 2);
      gl.uniform1f(u.u_alpha, at.alpha);
      gl.uniform1f(u.u_blur, Math.min(4.6, off * 7));
      gl.uniform1f(u.u_haze, 0.72 * smooth(1.8, 5.2, at.d));
      gl.uniform1f(u.u_lit, s.lit === who.key ? 1 : 0);
      const grow = (PAD - 1) / 2;
      quad(
        at.x - at.width * (0.5 + grow),
        at.y - at.height * (0.06 + grow),
        at.width * PAD,
        at.height * PAD,
      );
    }

    if (this.bind(2, from.leaves, to.leaves)) {
      gl.uniform1i(u.u_pass, 3);
      // Two sets of leaves, half a cycle apart, so one is always arriving.
      for (const half of [0, 0.5]) {
        const k = (((s.view.z * 0.36 + half) % 1) + 1) % 1;
        gl.uniform1f(u.u_zoom, 1 + k * 1.5);
        gl.uniform1f(u.u_alpha, Math.sin(Math.PI * k) * 0.85);
        full();
      }
    }
    return true;
  }

  dispose() {
    this.textures.forEach((t) => t && this.gl.deleteTexture(t));
  }
}
