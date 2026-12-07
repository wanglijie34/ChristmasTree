export interface Point3D {
  x: number;
  y: number;
  z?: number;
}

export type GestureType = 'NONE' | 'FIST' | 'OPEN_PALM' | 'PINCH';

export interface GestureFrameResult {
  rawGesture: GestureType;
  stableGesture: GestureType;
  gestureChanged: boolean;
  handDetected: boolean;
  palmX: number;
  palmY: number;
  deltaX: number;
  deltaY: number;
  pinchRatio: number;
}

export interface ClassifierOptions {
  pinchEnterRatio?: number;
  pinchExitRatio?: number;
  holdFrames?: number;
  missingResetFrames?: number;
  emaAlpha?: number;
  moveDeadzone?: number;
  maxDeltaPerFrame?: number;
}

const DEFAULT_OPTIONS: Required<ClassifierOptions> = {
  pinchEnterRatio: 0.36,
  pinchExitRatio: 0.48,
  holdFrames: 4,
  missingResetFrames: 6,
  emaAlpha: 0.35,
  moveDeadzone: 0.003,
  maxDeltaPerFrame: 0.08,
};

/**
 * 按视频宽高比修正后的二维欧氏距离（消除 16:9 等非正方形画面导致的横竖畸变）。
 */
function dist2D(a: Point3D, b: Point3D, aspectRatio = 1): number {
  return Math.hypot((a.x - b.x) * aspectRatio, a.y - b.y);
}

export function getPalmCenter(landmarks: readonly Point3D[]): Point3D {
  const indices = [0, 5, 9, 13, 17];
  let x = 0;
  let y = 0;
  for (const idx of indices) {
    x += landmarks[idx].x;
    y += landmarks[idx].y;
  }
  return { x: x / indices.length, y: y / indices.length };
}

function isFingerExtended(
  landmarks: readonly Point3D[],
  mcpIdx: number,
  pipIdx: number,
  tipIdx: number,
  palmSize: number,
  aspectRatio: number,
): boolean {
  const wrist = landmarks[0];
  const mcp = landmarks[mcpIdx];
  const pip = landmarks[pipIdx];
  const tip = landmarks[tipIdx];
  const tipToWrist = dist2D(tip, wrist, aspectRatio);
  const pipToWrist = dist2D(pip, wrist, aspectRatio);
  const tipToMcp = dist2D(tip, mcp, aspectRatio);
  return tipToWrist > pipToWrist * 1.1 && tipToMcp > palmSize * 0.42;
}

function isFingerCurled(
  landmarks: readonly Point3D[],
  pipIdx: number,
  tipIdx: number,
  palmCenter: Point3D,
  palmSize: number,
  aspectRatio: number,
): boolean {
  const wrist = landmarks[0];
  const pip = landmarks[pipIdx];
  const tip = landmarks[tipIdx];
  const tipToWrist = dist2D(tip, wrist, aspectRatio);
  const pipToWrist = dist2D(pip, wrist, aspectRatio);
  const tipToPalm = dist2D(tip, palmCenter, aspectRatio);
  return tipToWrist < pipToWrist * 1.08 || tipToPalm < palmSize * 0.82;
}

/**
 * 单帧纯几何分类：
 * 1) 按视频宽高比 aspectRatio 还原真实比例；
 * 2) 所有度量按手掌基准长度 palmSize 归一化，确保完整人像远景小手与近景大手同等稳定。
 */
export function classifyHandPose(
  landmarks: readonly Point3D[],
  currentlyPinching = false,
  pinchEnterRatio = DEFAULT_OPTIONS.pinchEnterRatio,
  pinchExitRatio = DEFAULT_OPTIONS.pinchExitRatio,
  aspectRatio = 1,
): { gesture: GestureType; pinchRatio: number; palmCenter: Point3D; palmSize: number } {
  if (landmarks.length < 21) {
    return { gesture: 'NONE', pinchRatio: 1, palmCenter: { x: 0.5, y: 0.5 }, palmSize: 0 };
  }

  const safeAspect = aspectRatio > 0.2 ? aspectRatio : 1;
  const wrist = landmarks[0];
  const middleMcp = landmarks[9];
  const palmSize = Math.max(dist2D(wrist, middleMcp, safeAspect), 0.001);
  const palmCenter = getPalmCenter(landmarks);

  const thumbTip = landmarks[4];
  const indexMcp = landmarks[5];
  const indexTip = landmarks[8];
  const pinchRatio = dist2D(thumbTip, indexTip, safeAspect) / palmSize;

  const indexExt = isFingerExtended(landmarks, 5, 6, 8, palmSize, safeAspect);
  const middleExt = isFingerExtended(landmarks, 9, 10, 12, palmSize, safeAspect);
  const ringExt = isFingerExtended(landmarks, 13, 14, 16, palmSize, safeAspect);
  const pinkyExt = isFingerExtended(landmarks, 17, 18, 20, palmSize, safeAspect);
  const extendedCount =
    (indexExt ? 1 : 0) + (middleExt ? 1 : 0) + (ringExt ? 1 : 0) + (pinkyExt ? 1 : 0);
  const otherExtendedCount = (middleExt ? 1 : 0) + (ringExt ? 1 : 0) + (pinkyExt ? 1 : 0);

  const pinchThreshold = currentlyPinching ? pinchExitRatio : pinchEnterRatio;
  const indexNotFullyTucked =
    dist2D(indexTip, wrist, safeAspect) > dist2D(indexMcp, wrist, safeAspect) * 1.15;

  // 1. 优先识别捏合（OK/抓放动作），通过其余指或食指伸出姿态与紧握拳隔离
  if (pinchRatio < pinchThreshold && (otherExtendedCount >= 1 || indexNotFullyTucked)) {
    return { gesture: 'PINCH', pinchRatio, palmCenter, palmSize };
  }

  // 2. 张开五指：四指伸直且拇指远离食指根部
  const thumbSpan = dist2D(thumbTip, indexMcp, safeAspect) / palmSize;
  if (extendedCount >= 4 && thumbSpan > 0.42 && pinchRatio > pinchExitRatio) {
    return { gesture: 'OPEN_PALM', pinchRatio, palmCenter, palmSize };
  }

  // 3. 握拳：四指均弯曲收敛
  const allCurled =
    isFingerCurled(landmarks, 6, 8, palmCenter, palmSize, safeAspect) &&
    isFingerCurled(landmarks, 10, 12, palmCenter, palmSize, safeAspect) &&
    isFingerCurled(landmarks, 14, 16, palmCenter, palmSize, safeAspect) &&
    isFingerCurled(landmarks, 18, 20, palmCenter, palmSize, safeAspect);

  if (allCurled && extendedCount === 0) {
    return { gesture: 'FIST', pinchRatio, palmCenter, palmSize };
  }

  return { gesture: 'NONE', pinchRatio, palmCenter, palmSize };
}

/**
 * 完整人像场景多手择优：
 * 在同时检测到双手或背景多人手部时，综合手掌前景尺度、抬手高度、有效手势与时间连续性锁定当前主动交互手。
 */
export function selectPrimaryHand(
  hands: ReadonlyArray<readonly Point3D[]>,
  prevPalmCenter: Point3D | null,
  aspectRatio = 1,
): readonly Point3D[] | null {
  if (hands.length === 0) return null;
  if (hands.length === 1) return hands[0].length >= 21 ? hands[0] : null;

  let bestHand: readonly Point3D[] | null = null;
  let bestScore = -Infinity;

  for (const hand of hands) {
    if (hand.length < 21) continue;
    const { gesture, palmCenter, palmSize } = classifyHandPose(hand, false, undefined, undefined, aspectRatio);

    // 1) 前景尺寸权重（镜头前主动抬手明显大于远处或垂放手）
    let score = palmSize * 4.5;
    // 2) 位置靠画面中上方的抬手略加权（区分下垂静止手）
    score += (1 - palmCenter.y) * 0.25;
    // 3) 正在做出明确有效手势加权
    if (gesture !== 'NONE') {
      score += 0.22;
    }
    // 4) 帧间连续性防跳手滞回
    if (prevPalmCenter) {
      const jumpDist = dist2D(palmCenter, prevPalmCenter, aspectRatio);
      score += Math.max(0, 0.36 - jumpDist * 0.9);
    }

    if (score > bestScore) {
      bestScore = score;
      bestHand = hand;
    }
  }

  return bestHand;
}

/**
 * 带迟滞区间、连续帧防抖与 EMA 掌心平滑滤波的手势状态机。
 */
export class GestureStateMachine {
  private readonly opts: Required<ClassifierOptions>;
  private stableGesture: GestureType = 'NONE';
  private candidateGesture: GestureType = 'NONE';
  private candidateCount = 0;
  private missingFrames = 0;
  private hasPalmHistory = false;
  private smoothedPalmX = 0.5;
  private smoothedPalmY = 0.5;

  constructor(options: ClassifierOptions = {}) {
    this.opts = { ...DEFAULT_OPTIONS, ...options };
  }

  reset(): void {
    this.stableGesture = 'NONE';
    this.candidateGesture = 'NONE';
    this.candidateCount = 0;
    this.missingFrames = 0;
    this.hasPalmHistory = false;
    this.smoothedPalmX = 0.5;
    this.smoothedPalmY = 0.5;
  }

  update(landmarks: readonly Point3D[] | null | undefined, aspectRatio = 1): GestureFrameResult {
    if (!landmarks || landmarks.length < 21) {
      this.missingFrames += 1;
      this.hasPalmHistory = false;
      this.candidateGesture = 'NONE';
      this.candidateCount = 0;

      let gestureChanged = false;
      if (this.missingFrames >= this.opts.missingResetFrames && this.stableGesture !== 'NONE') {
        this.stableGesture = 'NONE';
        gestureChanged = true;
      }

      return {
        rawGesture: 'NONE',
        stableGesture: this.stableGesture,
        gestureChanged,
        handDetected: false,
        palmX: this.smoothedPalmX,
        palmY: this.smoothedPalmY,
        deltaX: 0,
        deltaY: 0,
        pinchRatio: 1,
      };
    }

    this.missingFrames = 0;
    const { gesture: rawGesture, pinchRatio, palmCenter } = classifyHandPose(
      landmarks,
      this.stableGesture === 'PINCH',
      this.opts.pinchEnterRatio,
      this.opts.pinchExitRatio,
      aspectRatio,
    );

    let gestureChanged = false;
    if (rawGesture === this.stableGesture) {
      this.candidateGesture = rawGesture;
      this.candidateCount = 0;
    } else {
      if (rawGesture === this.candidateGesture) {
        this.candidateCount += 1;
      } else {
        this.candidateGesture = rawGesture;
        this.candidateCount = 1;
      }

      if (this.candidateCount >= this.opts.holdFrames) {
        this.stableGesture = rawGesture;
        this.candidateCount = 0;
        gestureChanged = true;
      }
    }

    let deltaX = 0;
    let deltaY = 0;
    if (!this.hasPalmHistory) {
      this.smoothedPalmX = palmCenter.x;
      this.smoothedPalmY = palmCenter.y;
      this.hasPalmHistory = true;
    } else {
      const prevX = this.smoothedPalmX;
      const prevY = this.smoothedPalmY;
      const a = this.opts.emaAlpha;
      this.smoothedPalmX = prevX + a * (palmCenter.x - prevX);
      this.smoothedPalmY = prevY + a * (palmCenter.y - prevY);

      const dx = this.smoothedPalmX - prevX;
      const dy = this.smoothedPalmY - prevY;
      if (Math.hypot(dx, dy) > this.opts.moveDeadzone) {
        const cap = this.opts.maxDeltaPerFrame;
        deltaX = Math.max(-cap, Math.min(cap, dx));
        deltaY = Math.max(-cap, Math.min(cap, dy));
      }
    }

    return {
      rawGesture,
      stableGesture: this.stableGesture,
      gestureChanged,
      handDetected: true,
      palmX: this.smoothedPalmX,
      palmY: this.smoothedPalmY,
      deltaX,
      deltaY,
      pinchRatio,
    };
  }
}
