/**
 * Draws the camera (cameraModel.ts) with three.js. Loaded only on the landing
 * page.
 *
 * It turns, then comes close so its back screen fills the middle of the view.
 * A plane on that screen carries the current photograph while the camera
 * moves; once it is still, TrailCamera.tsx lays real HTML over the screen and
 * the thumb pad beside it, placed from the rectangles this reports.
 */
import {
  ACESFilmicToneMapping,
  CanvasTexture,
  CircleGeometry,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Texture,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  BACK,
  buildCamera,
  CROWN,
  FLOOR,
  FOOT,
  PAD,
  SCREEN,
} from './cameraModel';
import type { Pose } from './cameraRig';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Button = 'prev' | 'open' | 'next';

function shadowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(128, 128, 8, 128, 128, 126);
  r.addColorStop(0, 'rgba(0,0,0,0.7)');
  r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 256, 256);
  return new CanvasTexture(c);
}

export class CameraScene {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private eye = new PerspectiveCamera(28, 1, 0.1, 90);
  private rig = new Group();
  private back: Group;
  private screenMat = new MeshBasicMaterial({
    color: '#08110d',
    toneMapped: false,
  });
  private key = new DirectionalLight('#ffffff', 2.1);
  private rim = new DirectionalLight('#bee3c9', 4);
  private top = new DirectionalLight('#ffffff', 1.6);
  private photos = new Map<string, Texture>();
  private wanted = '';
  private disposables: { dispose(): void }[] = [];
  private size = { w: 1, h: 1 };
  private whole = 14;
  private close = 7;
  /** Up close on a wide view: how far down the frame the camera is set. */
  private settle = 0;
  /** Called when a photo has arrived, so a still view redraws. */
  onLoad?: () => void;
  readonly ready = true;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    const pmrem = new PMREMGenerator(this.renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.03);
    this.scene.environment = env.texture;
    this.scene.environmentIntensity = 0.72;
    this.disposables.push(env, pmrem);
    this.key.position.set(5, 6, 7);
    this.rim.position.set(-7, 3, -5);
    this.top.position.set(-1, 8, 1);
    this.scene.add(this.key, this.rim, this.top, this.rig);

    const model = buildCamera();
    this.rig.add(model.root);
    this.back = model.back;
    this.disposables.push(...model.owned);

    const screenGeo = new PlaneGeometry(SCREEN.w, SCREEN.h);
    const screen = new Mesh(screenGeo, this.screenMat);
    // The back group sits inside the dropped camera: undo the drop.
    screen.position.set(
      SCREEN.x,
      SCREEN.y - this.back.parent!.position.y,
      SCREEN.z,
    );
    this.back.add(screen);

    const shade = shadowTexture();
    const floorGeo = new CircleGeometry(1, 48);
    const floorMat = new MeshBasicMaterial({
      map: shade,
      transparent: true,
      depthWrite: false,
    });
    const floor = new Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR;
    floor.scale.set(3.2, 2.2, 1);
    this.rig.add(floor);
    this.disposables.push(screenGeo, shade, floorGeo, floorMat);
  }

  /** The page's accent, as the light that catches the camera's edges. */
  setColors(mint: string) {
    this.rim.color = new Color(mint);
  }

  /** The photograph on the screen. */
  setPhoto(src: string) {
    this.wanted = src;
    const show = (t: Texture) => {
      const img = t.image as HTMLImageElement;
      const k = img.width / img.height / (SCREEN.w / SCREEN.h);
      t.repeat.set(Math.min(1, 1 / k), Math.min(1, k));
      t.offset.set((1 - t.repeat.x) / 2, (1 - t.repeat.y) / 2);
      this.screenMat.map = t;
      this.screenMat.color.set('#ffffff');
      this.screenMat.needsUpdate = true;
    };
    const have = this.photos.get(src);
    if (have) return show(have);
    const img = new Image();
    img.onload = () => {
      const t = new CanvasTexture(img);
      t.colorSpace = SRGBColorSpace;
      this.photos.set(src, t);
      if (this.wanted === src) {
        show(t);
        this.onLoad?.();
      }
    };
    img.src = src;
  }

  /** Compiles every shader without holding the page up, so that the first
   * frame is not the one that has to. */
  async warm(): Promise<void> {
    try {
      await this.renderer.compileAsync(this.scene, this.eye);
    } catch {
      // The first frame will compile them, as it would have.
    }
  }

  resize(w: number, h: number, dpr: number) {
    if (this.size.w === w && this.size.h === h) return;
    this.size = { w, h };
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.eye.aspect = aspect;
    const tan = Math.tan((this.eye.fov * Math.PI) / 360);
    // Whole: the camera fits with room for the heading, however it is turned.
    // Close: the screen takes a set share of the view, the pad beside it.
    this.whole = Math.max(5.7 / (2 * tan), 5.6 / 0.86 / (2 * tan * aspect));
    if (aspect > 0.95) {
      // Wide: the whole back fits between the nav at the top and the hint at
      // the bottom, as large as both of those and the width allow.
      const share = Math.min(0.47, (0.6 * (SCREEN.w / SCREEN.h)) / aspect);
      const top = 96;
      const bottom = 68;
      const unit = Math.min(
        (share * w) / SCREEN.w,
        Math.max(240, h - top - bottom) / (CROWN - FOOT),
      );
      this.close = h / unit / (2 * tan) + BACK;
      this.settle = (top - bottom) / 2;
    } else {
      this.close = SCREEN.w / 0.84 / (2 * tan * aspect) + BACK;
      this.settle = 0;
    }
    this.eye.updateProjectionMatrix();
  }

  render(p: Pose, time: number) {
    const idle = (1 - p.zoom) * (1 - p.away);
    const turning = Math.sin(
      Math.min(1, Math.abs(p.yaw - Math.PI) / Math.PI) * Math.PI * 0.5,
    );
    this.rig.position.set(
      0,
      -(1 - p.rise) * 0.9 + Math.sin(time * 1.1) * 0.035 * idle - p.away * 4.4,
      -(1 - p.rise) * 5 - p.away * 28,
    );
    this.rig.rotation.set(
      // Held a little from above while it is whole, so the dials can be read.
      0.27 * idle +
        (1 - p.rise) * 0.3 +
        turning * 0.14 * (1 - p.away) +
        p.away * 0.22,
      p.yaw + p.away * 0.7,
      -(1 - p.rise) * 0.14 + p.away * 0.08,
    );
    // Coming close, a wide view takes in the whole back; a tall one only has
    // room for the screen.
    const z = p.zoom;
    const tall = this.size.w / this.size.h < 0.95;
    const aimX = (tall ? SCREEN.x : 0) * z;
    const aimY = (tall ? SCREEN.y : (CROWN + FOOT) / 2) * z;
    this.eye.position.set(
      aimX,
      aimY,
      this.whole + (this.close - this.whole) * z,
    );
    this.eye.lookAt(aimX, aimY, 0);
    // The whole camera sits under the heading; up close a wide view sets it
    // clear of the nav, and a tall one rides higher, with the words below.
    const lift = tall ? this.size.h * 0.13 * z : -this.settle * z;
    this.eye.setViewOffset(
      this.size.w,
      this.size.h,
      0,
      lift - this.size.h * 0.09 * (1 - z),
      this.size.w,
      this.size.h,
    );
    this.renderer.render(this.scene, this.eye);
  }

  private box(x: number, y: number, z: number, w: number, h: number): Box {
    // A rectangle on the back, in canvas CSS pixels.
    const drop = this.back.parent!.position.y;
    const at = (px: number, py: number) => {
      const v = this.back
        .localToWorld(new Vector3(px, py - drop, z))
        .project(this.eye);
      return [((v.x + 1) / 2) * this.size.w, ((1 - v.y) / 2) * this.size.h];
    };
    const [x0, y0] = at(x - w / 2, y + h / 2);
    const [x1, y1] = at(x + w / 2, y - h / 2);
    return {
      x: Math.min(x0, x1),
      y: Math.min(y0, y1),
      w: Math.abs(x1 - x0),
      h: Math.abs(y1 - y0),
    };
  }

  /** Where the screen and the pad's keys are, as last drawn. */
  screenBox(): Box {
    return this.box(SCREEN.x, SCREEN.y, SCREEN.z, SCREEN.w, SCREEN.h);
  }

  buttonBox(id: Button): Box {
    const dx = id === 'prev' ? -PAD.reach : id === 'next' ? PAD.reach : 0;
    return this.box(PAD.x + dx, PAD.y, PAD.z, PAD.key, PAD.key);
  }

  dispose() {
    this.disposables.forEach((d) => d.dispose());
    this.photos.forEach((t) => t.dispose());
    this.screenMat.dispose();
    this.renderer.dispose();
  }
}
