import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { PerformanceTier } from '../config/defaults';
import type { ThemeConfig } from '../config/themes';

export interface PointerClickEvent {
  ndcX: number;
  ndcY: number;
}

export class SceneManager {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly worldRoot = new THREE.Group();

  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly container: HTMLElement;
  private readonly pixelRatioCap: number;
  private readonly targetBgColor = new THREE.Color();
  private readonly bgColor = new THREE.Color();

  // 球面轨道相机状态（带平滑阻尼与竖屏自适应构图）
  private yaw = 0;
  private targetYaw = 0;
  private pitch = 0.08;
  private targetPitch = 0.08;
  private distance = 18.8;
  private targetDistance = 18.8;
  private lookAtY = 0.35;
  private targetLookAtY = 0.35;
  private autoRotateSpeed = 0.14;
  private autoRotatePaused = false;

  // 指针拖拽、点选与双击切星海判别
  private isDragging = false;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private activePointerId: number | null = null;
  private pinchStartDist = 0;
  private activeTouches = new Map<number, { x: number; y: number }>();
  private lastEmptyTapMs = 0;
  private lastEmptyTapX = 0;
  private lastEmptyTapY = 0;

  private clickHandler: ((ev: PointerClickEvent) => boolean) | null = null;
  private doubleTapHandler: (() => void) | null = null;
  private wheelMorphHandler: ((toGalaxy: boolean) => void) | null = null;
  private lastWheelMorphMs = 0;
  private resizeListeners: Array<(pixelRatio: number) => void> = [];

  private targetBloomStrength = 0.92;
  private targetBloomRadius = 0.58;
  private targetBloomThreshold = 0.34;

  constructor(container: HTMLElement, tier: PerformanceTier, theme: ThemeConfig) {
    this.container = container;
    this.pixelRatioCap = tier.pixelRatioCap;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, this.pixelRatioCap);

    this.scene = new THREE.Scene();
    this.bgColor.set(theme.bgHex);
    this.targetBgColor.set(theme.bgHex);
    this.scene.background = this.bgColor;
    this.scene.fog = new THREE.FogExp2(theme.bgHex, 0.012);

    this.camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 160);
    const frame = this.computeIdealFrame(width / height);
    this.distance = frame.distance;
    this.targetDistance = frame.distance;
    this.lookAtY = frame.lookAtY;
    this.targetLookAtY = frame.lookAtY;
    this.syncCameraPosition();

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene.add(this.worldRoot);

    this.composer = new EffectComposer(this.renderer);
    const renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      theme.bloom.strength,
      theme.bloom.radius,
      theme.bloom.threshold,
    );
    const outputPass = new OutputPass();
    this.composer.addPass(renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(outputPass);

    this.applyTheme(theme, true);
    this.bindEvents();
  }

  getPixelRatio(): number {
    return this.renderer.getPixelRatio();
  }

  onPointerClick(handler: (ev: PointerClickEvent) => boolean): void {
    this.clickHandler = handler;
  }

  onDoubleTapEmpty(handler: () => void): void {
    this.doubleTapHandler = handler;
  }

  onWheelMorph(handler: (toGalaxy: boolean) => void): void {
    this.wheelMorphHandler = handler;
  }

  onResize(listener: (pixelRatio: number) => void): void {
    this.resizeListeners.push(listener);
  }

  setAutoRotatePaused(paused: boolean): void {
    this.autoRotatePaused = paused;
  }

  /**
   * 外部输入（手势掌心移动）叠加视角旋转
   */
  addRotationDelta(yawDelta: number, pitchDelta: number): void {
    this.targetYaw += yawDelta;
    this.targetPitch = Math.max(-0.38, Math.min(0.56, this.targetPitch + pitchDelta));
  }

  resetView(): void {
    const frame = this.computeIdealFrame(this.camera.aspect);
    this.targetPitch = 0.08;
    this.targetDistance = frame.distance;
    this.targetLookAtY = frame.lookAtY;
  }

  /**
   * 按实时画布宽高比自适应计算相机距离与视点高度：
   * 竖屏手机自动拉远并略微下移视点，使圣诞树优雅悬浮于中上部黄金区，避开底部文案与控制栏。
   */
  private computeIdealFrame(aspect: number): { distance: number; lookAtY: number } {
    if (aspect < 0.9) {
      const ratio = Math.min(1, (0.9 - aspect) / 0.45);
      return {
        distance: 20.5 + ratio * 7.8,
        lookAtY: 0.25 - ratio * 1.15,
      };
    }
    return { distance: 18.8, lookAtY: 0.35 };
  }

  applyTheme(theme: ThemeConfig, immediate = false): void {
    this.targetBgColor.set(theme.bgHex);
    this.targetBloomStrength = theme.bloom.strength;
    this.targetBloomRadius = theme.bloom.radius;
    this.targetBloomThreshold = theme.bloom.threshold;

    if (immediate) {
      this.bgColor.copy(this.targetBgColor);
      this.scene.background = this.bgColor;
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.copy(this.bgColor);
      }
      this.bloomPass.strength = this.targetBloomStrength;
      this.bloomPass.radius = this.targetBloomRadius;
      this.bloomPass.threshold = this.targetBloomThreshold;
    }
  }

  update(dt: number): void {
    if (!this.isDragging && !this.autoRotatePaused) {
      this.targetYaw += this.autoRotateSpeed * dt;
    }

    const damping = 1 - Math.exp(-dt * 6.5);
    this.yaw += (this.targetYaw - this.yaw) * damping;
    this.pitch += (this.targetPitch - this.pitch) * damping;
    this.distance += (this.targetDistance - this.distance) * damping;
    this.lookAtY += (this.targetLookAtY - this.lookAtY) * damping;

    this.syncCameraPosition();

    // 平滑切换背景与 Bloom 强度（匹配自动轮播的丝滑渐变节奏）
    const styleDamp = 1 - Math.exp(-dt * 1.15);
    this.bgColor.lerp(this.targetBgColor, styleDamp);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(this.bgColor);
    }
    this.bloomPass.strength += (this.targetBloomStrength - this.bloomPass.strength) * styleDamp;
    this.bloomPass.radius += (this.targetBloomRadius - this.bloomPass.radius) * styleDamp;
    this.bloomPass.threshold += (this.targetBloomThreshold - this.bloomPass.threshold) * styleDamp;
  }

  render(): void {
    this.composer.render();
  }

  private syncCameraPosition(): void {
    const cosPitch = Math.cos(this.pitch);
    this.camera.position.set(
      Math.sin(this.yaw) * cosPitch * this.distance,
      this.lookAtY + 0.15 + Math.sin(this.pitch) * this.distance,
      Math.cos(this.yaw) * cosPitch * this.distance,
    );
    this.camera.lookAt(0, this.lookAtY, 0);
  }

  private readonly handleResize = (): void => {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, this.pixelRatioCap);

    const aspect = width / height;
    const frame = this.computeIdealFrame(aspect);
    this.targetDistance = frame.distance;
    this.targetLookAtY = frame.lookAtY;

    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(width, height);
    this.bloomPass.resolution.set(width, height);

    for (const fn of this.resizeListeners) {
      fn(pr);
    }
  };

  private readonly handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activeTouches.size === 2) {
      const pts = Array.from(this.activeTouches.values());
      this.pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      this.isDragging = false;
      return;
    }

    this.activePointerId = e.pointerId;
    this.isDragging = true;
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.renderer.domElement.setPointerCapture(e.pointerId);
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (this.activeTouches.has(e.pointerId)) {
      this.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (this.activeTouches.size === 2) {
      const pts = Array.from(this.activeTouches.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (this.pinchStartDist > 0) {
        const delta = (this.pinchStartDist - dist) * 0.045;
        this.targetDistance = Math.max(11.0, Math.min(34.0, this.targetDistance + delta));
      }
      this.pinchStartDist = dist;
      return;
    }

    if (!this.isDragging || e.pointerId !== this.activePointerId) return;

    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    const sensitivity = e.pointerType === 'touch' ? 0.0082 : 0.0062;
    this.addRotationDelta(-dx * sensitivity, dy * 0.005);
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    this.activeTouches.delete(e.pointerId);
    if (this.activeTouches.size < 2) {
      this.pinchStartDist = 0;
    }

    if (e.pointerId !== this.activePointerId) return;
    const moveDist = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
    this.isDragging = false;
    this.activePointerId = null;

    if (moveDist < 8 && this.clickHandler) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      const handledByCard = this.clickHandler({ ndcX, ndcY });

      if (handledByCard) {
        this.lastEmptyTapMs = 0;
        return;
      }

      // 空白区域 300ms 内双击 -> 切换圣诞树 / 星海（移动端单手友好）
      const now = performance.now();
      const tapDist = Math.hypot(e.clientX - this.lastEmptyTapX, e.clientY - this.lastEmptyTapY);
      if (now - this.lastEmptyTapMs < 320 && tapDist < 34) {
        this.lastEmptyTapMs = 0;
        this.doubleTapHandler?.();
      } else {
        this.lastEmptyTapMs = now;
        this.lastEmptyTapX = e.clientX;
        this.lastEmptyTapY = e.clientY;
      }
    }
  };

  private readonly handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    // Ctrl/Meta + 滚轮保留视角缩放；普通滚轮直接切换圣诞树 / 星海形态
    if (e.ctrlKey || e.metaKey) {
      const step = Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120) * 0.012;
      this.targetDistance = Math.max(11.0, Math.min(30.0, this.targetDistance + step));
      return;
    }

    if (!this.wheelMorphHandler || Math.abs(e.deltaY) < 8) return;
    const now = performance.now();
    if (now - this.lastWheelMorphMs < 380) return;
    this.lastWheelMorphMs = now;
    this.wheelMorphHandler(e.deltaY > 0);
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    window.addEventListener('resize', this.handleResize);
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('pointermove', this.handlePointerMove);
    dom.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('pointercancel', this.handlePointerUp);
    dom.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  dispose(): void {
    const dom = this.renderer.domElement;
    window.removeEventListener('resize', this.handleResize);
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('pointermove', this.handlePointerMove);
    dom.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('pointercancel', this.handlePointerUp);
    dom.removeEventListener('wheel', this.handleWheel);
    this.composer.dispose();
    this.renderer.dispose();
    dom.remove();
  }
}
