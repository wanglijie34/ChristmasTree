import type { GestureType, Point3D } from './GestureClassifier';

const HAND_CONNECTIONS: ReadonlyArray<[number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [0, 17],
];

const PALM_POLYGON_INDICES = [0, 1, 5, 9, 13, 17] as const;
const FINGERTIP_INDICES = new Set([4, 8, 12, 16, 20]);

const GESTURE_BADGE_LABELS: Record<GestureType, string> = {
  NONE: '手部追踪中',
  FIST: '握拳 · 聚树',
  OPEN_PALM: '张开 · 星海',
  PINCH: '捏合 · 特写',
};

export interface ProjectedPoint {
  x: number;
  y: number;
}

export interface ViewportSmoothState {
  cx: number;
  cy: number;
  spanX: number;
  spanY: number;
}

/**
 * 纯几何提取投影：从任意宽高比的完整人像画面中仅提取 21 点手部，
 * 按真实宽高比等比缩放并居中适配到手势框内（即使远景小手仅占画面 4% 也能清晰饱满重绘）。
 */
export function projectExtractedHandToBox(
  landmarks: readonly Point3D[],
  videoAspect: number,
  boxWidth: number,
  boxHeight: number,
  padding = 14,
  smoothViewport?: ViewportSmoothState,
): { points: ProjectedPoint[]; nextViewport: ViewportSmoothState } {
  const safeAspect = videoAspect > 0.2 ? videoAspect : 16 / 9;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const metricPts: ProjectedPoint[] = new Array(landmarks.length);
  for (let i = 0; i < landmarks.length; i += 1) {
    const mx = landmarks[i].x * safeAspect;
    const my = landmarks[i].y;
    metricPts[i] = { x: mx, y: my };
    if (mx < minX) minX = mx;
    if (mx > maxX) maxX = mx;
    if (my < minY) minY = my;
    if (my > maxY) maxY = my;
  }

  const rawCx = (minX + maxX) * 0.5;
  const rawCy = (minY + maxY) * 0.5;
  // 极低最小下限 0.028，确保 2 米外完整人像中的小手也能放大铺满手势框
  const rawSpanX = Math.max(maxX - minX, 0.028);
  const rawSpanY = Math.max(maxY - minY, 0.028);

  const vp: ViewportSmoothState = smoothViewport
    ? {
        cx: smoothViewport.cx + (rawCx - smoothViewport.cx) * 0.36,
        cy: smoothViewport.cy + (rawCy - smoothViewport.cy) * 0.36,
        spanX: smoothViewport.spanX + (rawSpanX - smoothViewport.spanX) * 0.22,
        spanY: smoothViewport.spanY + (rawSpanY - smoothViewport.spanY) * 0.22,
      }
    : { cx: rawCx, cy: rawCy, spanX: rawSpanX, spanY: rawSpanY };

  const usableW = Math.max(boxWidth - padding * 2, 16);
  const usableH = Math.max(boxHeight - padding * 2 - 8, 16);
  const scale = Math.min(usableW / vp.spanX, usableH / vp.spanY);

  const centerBoxX = boxWidth * 0.5;
  const centerBoxY = (boxHeight - 8) * 0.5;

  const points: ProjectedPoint[] = metricPts.map((pt) => ({
    x: centerBoxX + (pt.x - vp.cx) * scale,
    y: centerBoxY + (pt.y - vp.cy) * scale,
  }));

  return { points, nextViewport: vp };
}

export class SkeletonOverlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private accentColor = '#e7c896';

  private smoothedLandmarks: Point3D[] | null = null;
  private smoothViewport: ViewportSmoothState | undefined;
  private lastProjected: ProjectedPoint[] | null = null;
  private lastGesture: GestureType = 'NONE';
  private missedFrames = 0;
  private readonly maxGraceFrames = 5;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.syncSize();
    this.drawIdle('点击下方「手势」开启');
  }

  setAccentColor(color: string): void {
    this.accentColor = color;
  }

  resetTracking(): void {
    this.smoothedLandmarks = null;
    this.smoothViewport = undefined;
    this.lastProjected = null;
    this.lastGesture = 'NONE';
    this.missedFrames = 0;
  }

  private syncSize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || 176;
    const h = this.canvas.clientHeight || 116;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  drawIdle(label: string): void {
    this.resetTracking();
    this.syncSize();
    const w = this.canvas.clientWidth || 176;
    const h = this.canvas.clientHeight || 116;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1.25;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const cx = w / 2;
    const cy = h / 2 - 5;
    const fingers = [
      [-18, 6, -24, -8],
      [-10, -4, -12, -26],
      [-2, -6, -2, -30],
      [6, -4, 8, -26],
      [14, 0, 18, -18],
    ];
    ctx.beginPath();
    ctx.arc(cx, cy + 12, 14, 0, Math.PI);
    for (const [x1, y1, x2, y2] of fingers) {
      ctx.moveTo(cx + x1, cy + y1);
      ctx.lineTo(cx + x2, cy + y2);
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
    ctx.font = '11px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, h - 11);
    ctx.restore();
  }

  private smoothIncomingLandmarks(incoming: readonly Point3D[]): Point3D[] {
    if (!this.smoothedLandmarks || this.smoothedLandmarks.length !== incoming.length) {
      this.smoothedLandmarks = incoming.map((p) => ({ x: p.x, y: p.y, z: p.z }));
      return this.smoothedLandmarks;
    }

    // 自适应速度滤波：手稳停时低 alpha 抑制远景微抖，快速变手势时高 alpha 零延迟跟手
    for (let i = 0; i < incoming.length; i += 1) {
      const prev = this.smoothedLandmarks[i];
      const next = incoming[i];
      const delta = Math.hypot(next.x - prev.x, next.y - prev.y);
      const alpha = Math.min(0.82, Math.max(0.28, delta * 14));
      prev.x += (next.x - prev.x) * alpha;
      prev.y += (next.y - prev.y) * alpha;
      prev.z = next.z;
    }
    return this.smoothedLandmarks;
  }

  drawLandmarks(
    landmarks: readonly Point3D[] | null,
    gesture: GestureType,
    videoAspect = 16 / 9,
  ): void {
    this.syncSize();
    const w = this.canvas.clientWidth || 176;
    const h = this.canvas.clientHeight || 116;

    if (!landmarks || landmarks.length < 21) {
      this.missedFrames += 1;
      // 短暂 1–5 帧运动模糊漏检时平缓淡出上一帧提取的手势，避免画框频繁闪烁
      if (this.lastProjected && this.missedFrames <= this.maxGraceFrames) {
        const fade = 1 - this.missedFrames / (this.maxGraceFrames + 1);
        this.renderRedrawnHand(this.lastProjected, this.lastGesture, w, h, fade);
        return;
      }
      this.drawIdle('抬手即可实时提取');
      return;
    }

    this.missedFrames = 0;
    const smoothed = this.smoothIncomingLandmarks(landmarks);
    const { points, nextViewport } = projectExtractedHandToBox(
      smoothed,
      videoAspect,
      w,
      h,
      14,
      this.smoothViewport,
    );
    this.smoothViewport = nextViewport;
    this.lastProjected = points;
    this.lastGesture = gesture;

    this.renderRedrawnHand(points, gesture, w, h, 1);
  }

  private renderRedrawnHand(
    pts: readonly ProjectedPoint[],
    gesture: GestureType,
    w: number,
    h: number,
    opacity: number,
  ): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);

    ctx.save();
    ctx.globalAlpha = opacity;

    // 1. 极淡手掌立体多边形衬底，使完整人像提取出的握拳/张开手形更具辨识度
    ctx.fillStyle = 'rgba(255, 250, 242, 0.08)';
    ctx.beginPath();
    PALM_POLYGON_INDICES.forEach((idx, i) => {
      const p = pts[idx];
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.fill();

    // 2. 21 点白色发光手部骨骼线框
    ctx.strokeStyle = 'rgba(250, 252, 255, 0.92)';
    ctx.lineWidth = 1.65;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(255, 255, 255, 0.45)';
    ctx.shadowBlur = 5;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.moveTo(pts[a].x, pts[a].y);
      ctx.lineTo(pts[b].x, pts[b].y);
    }
    ctx.stroke();

    // 3. 捏合光环与连线高亮
    if (gesture === 'PINCH') {
      const p4 = pts[4];
      const p8 = pts[8];
      const midX = (p4.x + p8.x) * 0.5;
      const midY = (p4.y + p8.y) * 0.5;

      ctx.strokeStyle = this.accentColor;
      ctx.lineWidth = 2.4;
      ctx.shadowColor = this.accentColor;
      ctx.shadowBlur = 9;
      ctx.beginPath();
      ctx.moveTo(p4.x, p4.y);
      ctx.lineTo(p8.x, p8.y);
      ctx.stroke();

      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(midX, midY, 6.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 4. 21 关节点与指尖星点
    ctx.shadowBlur = 4;
    for (let i = 0; i < pts.length; i += 1) {
      const pt = pts[i];
      const isTip = FINGERTIP_INDICES.has(i);
      const isPinchTip = gesture === 'PINCH' && (i === 4 || i === 8);
      ctx.fillStyle = isPinchTip
        ? this.accentColor
        : isTip
          ? '#ffffff'
          : 'rgba(216, 228, 252, 0.84)';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isPinchTip ? 3.2 : isTip ? 2.4 : 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. 左下角微标指示当前实时识别出的提取手势
    ctx.shadowBlur = 0;
    ctx.font = '10px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = gesture === 'NONE' ? 'rgba(220, 228, 245, 0.55)' : this.accentColor;
    ctx.fillText(GESTURE_BADGE_LABELS[gesture], w - 8, h - 6);

    ctx.restore();
  }
}
