import * as THREE from 'three';
import type { PhotoCardData } from '../storage/PhotoStore';

// 拍立得相纸尺寸比例常量（与 Canvas 512x620 精准对齐）
const CARD_W = 1.18;
const CARD_H = 1.43;
const CANVAS_W = 512;
const CANVAS_H = 620;
const PAD_X = 28;
const PAD_TOP = 30;
const IMG_PX = CANVAS_W - PAD_X * 2; // 456

const VIDEO_WINDOW_W = (IMG_PX / CANVAS_W) * CARD_W;
const VIDEO_WINDOW_H = (IMG_PX / CANVAS_H) * CARD_H;
// 图片视窗中心相对卡片中心的 Y 偏移（上方边距小、底部留白宽）
const VIDEO_WINDOW_Y = (0.5 - (PAD_TOP + IMG_PX / 2) / CANVAS_H) * CARD_H;

interface PolaroidMeshItem {
  id: string;
  pivot: THREE.Group;
  frontMesh: THREE.Mesh;
  frontMat: THREE.MeshBasicMaterial;
  backMat: THREE.MeshBasicMaterial;
  texture: THREE.CanvasTexture;
  // 可选视频覆盖层（仅在特写放大时显示并循环播放）
  videoEl?: HTMLVideoElement;
  videoTexture?: THREE.VideoTexture;
  videoMesh?: THREE.Mesh;
  videoMat?: THREE.MeshBasicMaterial;
  treePos: THREE.Vector3;
  treeRot: THREE.Euler;
  galaxyPos: THREE.Vector3;
  galaxyRot: THREE.Euler;
  floatPhase: number;
  baseScale: number;
}

function createPolaroidTexture(card: PhotoCardData): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d')!;

  const paperGrad = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
  paperGrad.addColorStop(0, '#eae6df');
  paperGrad.addColorStop(1, '#ded9d0');
  ctx.fillStyle = paperGrad;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, CANVAS_W - 4, CANVAS_H - 4);

  ctx.save();
  ctx.beginPath();
  ctx.rect(PAD_X, PAD_TOP, IMG_PX, IMG_PX);
  ctx.clip();

  const srcW = card.source.width;
  const srcH = card.source.height;
  const minSide = Math.min(srcW, srcH);
  const sx = (srcW - minSide) / 2;
  const sy = (srcH - minSide) / 2;
  ctx.drawImage(card.source, sx, sy, minSide, minSide, PAD_X, PAD_TOP, IMG_PX, IMG_PX);

  // 视频卡片在静止封面右下角添加细腻的半透明播放角标，便于识别
  if (card.mediaType === 'video') {
    const bx = PAD_X + IMG_PX - 38;
    const by = PAD_TOP + IMG_PX - 38;
    ctx.fillStyle = 'rgba(10, 12, 22, 0.62)';
    ctx.beginPath();
    ctx.arc(bx, by, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 250, 240, 0.72)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#fffaf2';
    ctx.beginPath();
    ctx.moveTo(bx - 6, by - 9);
    ctx.lineTo(bx + 10, by);
    ctx.lineTo(bx - 6, by + 9);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(30, 26, 22, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(PAD_X, PAD_TOP, IMG_PX, IMG_PX);

  const footerY = PAD_TOP + IMG_PX + 62;
  ctx.fillStyle = '#3c3632';
  ctx.font = '500 28px "Noto Serif SC", "Songti SC", "Microsoft YaHei", serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(card.caption.slice(0, 14), PAD_X + 6, footerY - 8);

  ctx.fillStyle = '#8b8178';
  ctx.font = '400 20px Georgia, serif';
  ctx.fillText(
    card.mediaType === 'video' ? `${card.dateLabel} · VIDEO` : card.dateLabel,
    PAD_X + 6,
    footerY + 26,
  );

  const hx = CANVAS_W - PAD_X - 18;
  const hy = footerY + 4;
  ctx.fillStyle = '#d46a76';
  ctx.beginPath();
  ctx.moveTo(hx, hy + 8);
  ctx.bezierCurveTo(hx - 14, hy - 2, hx - 14, hy - 14, hx, hy - 5);
  ctx.bezierCurveTo(hx + 14, hy - 14, hx + 14, hy - 2, hx, hy + 8);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function createBackTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 310;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 256, 310);
  grad.addColorStop(0, '#191a26');
  grad.addColorStop(1, '#0e1019');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 310);
  ctx.strokeStyle = 'rgba(231, 200, 150, 0.35)';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 14, 228, 282);
  ctx.fillStyle = 'rgba(231, 200, 150, 0.55)';
  ctx.font = 'italic 24px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('Merry Christmas', 128, 162);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 为横屏或竖屏视频计算居中 Cover 裁切 UV，嵌入正方形拍立得画框时不拉伸变形。
 */
function applyCoverAspect(tex: THREE.VideoTexture, vw: number, vh: number): void {
  if (vw <= 0 || vh <= 0) return;
  const videoAspect = vw / vh;
  const windowAspect = VIDEO_WINDOW_W / VIDEO_WINDOW_H;
  if (videoAspect > windowAspect) {
    const scaleX = windowAspect / videoAspect;
    tex.repeat.set(scaleX, 1);
    tex.offset.set((1 - scaleX) * 0.5, 0);
  } else {
    const scaleY = videoAspect / windowAspect;
    tex.repeat.set(1, scaleY);
    tex.offset.set(0, (1 - scaleY) * 0.5);
  }
}

export class PolaroidGallery {
  readonly group = new THREE.Group();
  private items: PolaroidMeshItem[] = [];
  private readonly frontGeometry = new THREE.PlaneGeometry(CARD_W, CARD_H);
  private readonly backGeometry = new THREE.PlaneGeometry(CARD_W, CARD_H);
  private readonly videoWindowGeometry = new THREE.PlaneGeometry(VIDEO_WINDOW_W, VIDEO_WINDOW_H);
  private readonly backTexture: THREE.CanvasTexture;
  private readonly raycaster = new THREE.Raycaster();

  private focusedIndex = -1;
  private lastPinchIndex = -1;
  private readonly tempPos = new THREE.Vector3();
  private readonly tempQuat = new THREE.Quaternion();
  private readonly tempEuler = new THREE.Euler();
  private readonly tempForward = new THREE.Vector3();
  private readonly tempRight = new THREE.Vector3();
  private readonly tempUp = new THREE.Vector3();
  private readonly tempTilt = new THREE.Quaternion();
  private readonly focusedTint = new THREE.Color(0xaaa6a0);
  private readonly idleTint = new THREE.Color(0xc5c1ba);
  private readonly focusCenterVec = new THREE.Vector3();

  constructor() {
    this.backTexture = createBackTexture();
  }

  getFocusedIndex(): number {
    return this.focusedIndex;
  }

  hasFocusedCard(): boolean {
    return this.focusedIndex >= 0;
  }

  setCards(cards: PhotoCardData[]): void {
    this.clearItems();
    const count = cards.length;
    if (count === 0) return;

    const goldenAngle = 2.3999632;

    for (let i = 0; i < count; i += 1) {
      const card = cards[i];
      const texture = createPolaroidTexture(card);

      const frontMat = new THREE.MeshBasicMaterial({
        map: texture,
        color: new THREE.Color(0xc4c0ba),
        transparent: true,
        opacity: 0.96,
      });

      const backMat = new THREE.MeshBasicMaterial({
        map: this.backTexture,
        color: new THREE.Color(0xa8a4a0),
        transparent: true,
        opacity: 0.94,
      });

      const pivot = new THREE.Group();
      const frontMesh = new THREE.Mesh(this.frontGeometry, frontMat);
      frontMesh.userData.cardIndex = i;
      pivot.add(frontMesh);

      const backMesh = new THREE.Mesh(this.backGeometry, backMat);
      backMesh.rotation.y = Math.PI;
      backMesh.position.z = -0.012;
      backMesh.userData.cardIndex = i;
      pivot.add(backMesh);

      // 若为视频卡片，附加 GPU 直通 VideoTexture 视窗层（默认隐藏且暂停）
      let videoEl: HTMLVideoElement | undefined;
      let videoTexture: THREE.VideoTexture | undefined;
      let videoMesh: THREE.Mesh | undefined;
      let videoMat: THREE.MeshBasicMaterial | undefined;

      if (card.mediaType === 'video' && card.videoUrl) {
        videoEl = document.createElement('video');
        videoEl.crossOrigin = 'anonymous';
        videoEl.src = card.videoUrl;
        videoEl.loop = true;
        videoEl.muted = true; // 默认静音避免与背景八音盒冲突并确保全平台无阻塞自动循环
        videoEl.playsInline = true;
        videoEl.preload = 'auto';

        videoTexture = new THREE.VideoTexture(videoEl);
        videoTexture.colorSpace = THREE.SRGBColorSpace;
        videoTexture.minFilter = THREE.LinearFilter;
        videoTexture.magFilter = THREE.LinearFilter;
        videoTexture.wrapS = THREE.ClampToEdgeWrapping;
        videoTexture.wrapT = THREE.ClampToEdgeWrapping;

        if (card.videoWidth && card.videoHeight) {
          applyCoverAspect(videoTexture, card.videoWidth, card.videoHeight);
        }
        const capturedTex = videoTexture;
        const capturedVid = videoEl;
        videoEl.addEventListener('loadedmetadata', () => {
          applyCoverAspect(capturedTex, capturedVid.videoWidth, capturedVid.videoHeight);
        });

        videoMat = new THREE.MeshBasicMaterial({
          map: videoTexture,
          color: new THREE.Color(0xaaa6a0),
          transparent: true,
          opacity: 1,
        });

        videoMesh = new THREE.Mesh(this.videoWindowGeometry, videoMat);
        videoMesh.position.set(0, VIDEO_WINDOW_Y, 0.005);
        videoMesh.visible = false;
        videoMesh.userData.cardIndex = i;
        pivot.add(videoMesh);

        // 首帧解码就绪后再切显视频层，避免特写瞬间出现黑帧闪烁
        const capturedMesh = videoMesh;
        const capturedIdx = i;
        videoEl.addEventListener('playing', () => {
          if (this.focusedIndex === capturedIdx) {
            capturedMesh.visible = true;
          }
        });
      }

      const t = count === 1 ? 0.45 : i / (count - 1);
      const treeY = -3.7 + t * 7.6;
      const hNorm = (treeY + 5.45) / 12.1;
      const treeR = 4.35 * Math.pow(Math.max(0.12, 1 - hNorm), 0.92) + 0.62;
      const treeAngle = i * goldenAngle + 0.4;
      const treePos = new THREE.Vector3(
        Math.cos(treeAngle) * treeR,
        treeY,
        Math.sin(treeAngle) * treeR,
      );
      const treeRot = new THREE.Euler(
        -0.14 + (Math.random() - 0.5) * 0.14,
        Math.atan2(treePos.x, treePos.z),
        (Math.random() - 0.5) * 0.2,
      );

      const gAngle = (i / count) * Math.PI * 2 + (i % 2) * 0.22;
      const gRadius = 5.4 + (i % 3) * 2.1 + Math.random() * 0.8;
      const gY = ((i % 5) - 2) * 1.45 + (Math.random() - 0.5) * 0.8;
      const galaxyPos = new THREE.Vector3(Math.cos(gAngle) * gRadius, gY, Math.sin(gAngle) * gRadius);
      const galaxyRot = new THREE.Euler(
        (Math.random() - 0.5) * 0.22,
        Math.atan2(galaxyPos.x, galaxyPos.z),
        (Math.random() - 0.5) * 0.24,
      );

      pivot.position.copy(treePos);
      pivot.rotation.copy(treeRot);
      this.group.add(pivot);

      this.items.push({
        id: card.id,
        pivot,
        frontMesh,
        frontMat,
        backMat,
        texture,
        videoEl,
        videoTexture,
        videoMesh,
        videoMat,
        treePos,
        treeRot,
        galaxyPos,
        galaxyRot,
        floatPhase: Math.random() * Math.PI * 2,
        baseScale: count > 14 ? 0.78 : 0.92,
      });
    }
  }

  private setFocusedIndex(nextIndex: number): void {
    if (nextIndex === this.focusedIndex) return;
    this.focusedIndex = nextIndex;
    this.syncVideoPlayback();
  }

  /**
   * 仅在特写放大状态自动循环播放当前视频卡片，其余视频一律暂停并隐藏覆盖层，节省 GPU/CPU 解码。
   */
  private syncVideoPlayback(): void {
    for (let i = 0; i < this.items.length; i += 1) {
      const item = this.items[i];
      if (!item.videoEl || !item.videoMesh) continue;

      if (i === this.focusedIndex) {
        item.videoEl.loop = true;
        item.videoEl.muted = true;
        if (item.videoEl.readyState >= 2) {
          item.videoMesh.visible = true;
        }
        void item.videoEl.play().catch(() => {
          if (item.videoMesh) item.videoMesh.visible = false;
        });
      } else {
        item.videoMesh.visible = false;
        if (!item.videoEl.paused) {
          item.videoEl.pause();
        }
      }
    }
  }

  handlePointerClick(ndcX: number, ndcY: number, camera: THREE.Camera): boolean {
    if (this.items.length === 0) return false;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    const pickTargets: THREE.Object3D[] = [];
    for (const item of this.items) {
      pickTargets.push(item.frontMesh);
      if (item.videoMesh?.visible) {
        pickTargets.push(item.videoMesh);
      }
    }

    const hits = this.raycaster.intersectObjects(pickTargets, false);
    if (hits.length > 0) {
      const idx = hits[0].object.userData.cardIndex as number;
      if (idx === this.focusedIndex) {
        this.setFocusedIndex(-1);
      } else {
        this.setFocusedIndex(idx);
        this.lastPinchIndex = idx;
      }
      return true;
    }

    if (this.focusedIndex >= 0) {
      this.setFocusedIndex(-1);
      return true;
    }
    return false;
  }

  focusForPinch(camera: THREE.Camera): void {
    if (this.items.length === 0) return;
    if (this.items.length === 1) {
      this.setFocusedIndex(0);
      return;
    }

    let bestIndex = (this.lastPinchIndex + 1) % this.items.length;
    let bestScore = Infinity;
    const projected = new THREE.Vector3();

    for (let i = 0; i < this.items.length; i += 1) {
      if (i === this.lastPinchIndex) continue;
      this.items[i].pivot.getWorldPosition(projected);
      projected.project(camera);
      if (projected.z > 1) continue;
      const score = Math.hypot(projected.x, projected.y);
      if (score < bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }

    this.setFocusedIndex(bestIndex);
    this.lastPinchIndex = bestIndex;
  }

  clearFocus(): void {
    this.setFocusedIndex(-1);
  }

  update(elapsed: number, dt: number, morph: number, camera: THREE.PerspectiveCamera): void {
    if (this.items.length === 0) return;

    const posLerp = 1 - Math.exp(-dt * 6.4);
    const rotLerp = 1 - Math.exp(-dt * 7.0);
    const scaleLerp = 1 - Math.exp(-dt * 6.8);

    camera.getWorldDirection(this.tempForward);
    this.tempRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    this.tempUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    const isPortrait = camera.aspect < 0.85;
    const focusDist = isPortrait ? 7.3 : 6.4;
    const focusOffsetY = isPortrait ? 0.52 : 0.08;
    const focusCenter = this.focusCenterVec
      .copy(camera.position)
      .addScaledVector(this.tempForward, focusDist)
      .addScaledVector(this.tempUp, focusOffsetY);

    for (let i = 0; i < this.items.length; i += 1) {
      const item = this.items[i];
      const isFocused = i === this.focusedIndex;

      if (isFocused) {
        const floatY = Math.sin(elapsed * 1.9 + item.floatPhase) * 0.07;
        this.tempPos.copy(focusCenter).addScaledVector(this.tempUp, floatY);
        item.pivot.position.lerp(this.tempPos, posLerp);

        this.tempEuler.set(
          Math.sin(elapsed * 1.1) * 0.035,
          Math.cos(elapsed * 0.9) * 0.055,
          Math.sin(elapsed * 0.8 + item.floatPhase) * 0.032,
        );
        this.tempTilt.setFromEuler(this.tempEuler);
        this.tempQuat.copy(camera.quaternion).multiply(this.tempTilt);
        item.pivot.quaternion.slerp(this.tempQuat, rotLerp);

        const targetScale = isPortrait ? 1.88 : 2.38;
        const nextS = item.pivot.scale.x + (targetScale - item.pivot.scale.x) * scaleLerp;
        item.pivot.scale.setScalar(nextS);

        item.frontMat.opacity += (1.0 - item.frontMat.opacity) * scaleLerp;
        item.frontMat.color.lerp(this.focusedTint, scaleLerp);
        item.frontMesh.renderOrder = 20;
        if (item.videoMesh) {
          item.videoMesh.renderOrder = 21;
        }
      } else {
        this.tempPos.lerpVectors(item.treePos, item.galaxyPos, morph);
        this.tempPos.y += Math.sin(elapsed * 1.25 + item.floatPhase) * (0.1 + morph * 0.14);
        item.pivot.position.lerp(this.tempPos, posLerp);

        if (morph > 0.35) {
          this.tempQuat.copy(camera.quaternion);
          this.tempEuler.set(0, 0, Math.sin(elapsed * 0.7 + item.floatPhase) * 0.08);
          this.tempTilt.setFromEuler(this.tempEuler);
          this.tempQuat.multiply(this.tempTilt);
        } else {
          this.tempEuler.set(
            THREE.MathUtils.lerp(item.treeRot.x, item.galaxyRot.x, morph),
            THREE.MathUtils.lerp(item.treeRot.y, item.galaxyRot.y, morph) +
              Math.sin(elapsed * 0.6 + item.floatPhase) * 0.06,
            THREE.MathUtils.lerp(item.treeRot.z, item.galaxyRot.z, morph),
          );
          this.tempQuat.setFromEuler(this.tempEuler);
        }
        item.pivot.quaternion.slerp(this.tempQuat, rotLerp);

        const idleScale = item.baseScale * THREE.MathUtils.lerp(0.84, 1.34, morph);
        const nextS = item.pivot.scale.x + (idleScale - item.pivot.scale.x) * scaleLerp;
        item.pivot.scale.setScalar(nextS);

        const targetOpacity = this.focusedIndex >= 0 ? 0.36 : 0.95;
        item.frontMat.opacity += (targetOpacity - item.frontMat.opacity) * scaleLerp;
        item.backMat.opacity = item.frontMat.opacity;
        item.frontMat.color.lerp(this.idleTint, scaleLerp);
        item.frontMesh.renderOrder = 1;
      }
    }
  }

  private clearItems(): void {
    this.focusedIndex = -1;
    for (const item of this.items) {
      if (item.videoEl) {
        item.videoEl.pause();
        item.videoEl.src = '';
        item.videoEl.load();
      }
      item.videoTexture?.dispose();
      item.videoMat?.dispose();
      this.group.remove(item.pivot);
      item.frontMat.dispose();
      item.backMat.dispose();
      item.texture.dispose();
    }
    this.items = [];
  }

  dispose(): void {
    this.clearItems();
    this.frontGeometry.dispose();
    this.backGeometry.dispose();
    this.videoWindowGeometry.dispose();
    this.backTexture.dispose();
  }
}
