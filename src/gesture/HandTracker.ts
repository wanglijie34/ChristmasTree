import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { MEDIAPIPE_PATHS } from '../config/defaults';
import {
  GestureStateMachine,
  getPalmCenter,
  selectPrimaryHand,
  type GestureFrameResult,
  type Point3D,
} from './GestureClassifier';

export type TrackerStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'permission-denied'
  | 'no-camera'
  | 'error';

export interface HandFrameCallbackPayload {
  result: GestureFrameResult;
  landmarks: Point3D[] | null;
  videoAspect: number;
}

export class HandTracker {
  private landmarker: HandLandmarker | null = null;
  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private readonly fsm = new GestureStateMachine();

  private status: TrackerStatus = 'idle';
  private statusDetail = '手势已关闭';
  private running = false;
  private lastInferMs = 0;
  private lastVideoTime = -1;
  private lastPrimaryPalm: Point3D | null = null;

  private onStatusChange: ((status: TrackerStatus, detail: string) => void) | null = null;

  getStatus(): { status: TrackerStatus; detail: string } {
    return { status: this.status, detail: this.statusDetail };
  }

  isActive(): boolean {
    return this.running && this.status === 'ready';
  }

  subscribeStatus(cb: (status: TrackerStatus, detail: string) => void): void {
    this.onStatusChange = cb;
  }

  private setStatus(status: TrackerStatus, detail: string): void {
    this.status = status;
    this.statusDetail = detail;
    this.onStatusChange?.(status, detail);
  }

  async start(): Promise<boolean> {
    if (this.running && this.status === 'ready') return true;
    if (this.status === 'loading') return false;

    if (!navigator.mediaDevices?.getUserMedia) {
      this.setStatus('no-camera', '当前环境不支持摄像头，已切换键鼠模式');
      return false;
    }

    this.setStatus('loading', '正在开启高清镜头并加载手势模型…');

    try {
      // 请求 720p 高清采集，确保完整人像场景中远离镜头的手部依然保留充足细节像素
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280, min: 640 },
          height: { ideal: 720, min: 480 },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: false,
      });

      // 视频节点仅驻留内存推理，绝不挂载到 DOM，杜绝暴露人像与背景原画面
      this.video = document.createElement('video');
      this.video.srcObject = this.stream;
      this.video.playsInline = true;
      this.video.muted = true;
      await this.video.play();

      if (!this.landmarker) {
        this.landmarker = await this.createLandmarkerWithFallback();
      }

      this.fsm.reset();
      this.lastPrimaryPalm = null;
      this.running = true;
      this.lastVideoTime = -1;
      this.setStatus('ready', '手势追踪已就绪');
      return true;
    } catch (err) {
      this.releaseCameraOnly();
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.setStatus('permission-denied', '摄像头权限被拒绝，已保持键鼠模式');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        this.setStatus('no-camera', '未检测到摄像头，已保持键鼠模式');
      } else {
        const msg = err instanceof Error ? err.message : '模型初始化异常';
        this.setStatus('error', `手势引擎启动失败：${msg.slice(0, 40)}`);
      }
      return false;
    }
  }

  stop(): void {
    this.running = false;
    this.fsm.reset();
    this.lastPrimaryPalm = null;
    this.releaseCameraOnly();
    this.setStatus('idle', '');
  }

  /**
   * 约 30Hz 节流推理：从完整人像画面中实时提取所有手部，择优锁定主交互手并输出镜像归一化关键点。
   */
  poll(nowMs: number): HandFrameCallbackPayload | null {
    if (!this.running || !this.landmarker || !this.video) return null;
    if (this.video.readyState < 2) return null;
    if (nowMs - this.lastInferMs < 32) return null;
    if (this.video.currentTime === this.lastVideoTime) return null;

    this.lastInferMs = nowMs;
    this.lastVideoTime = this.video.currentTime;

    const vw = this.video.videoWidth || 1280;
    const vh = this.video.videoHeight || 720;
    const videoAspect = vw / vh;

    try {
      const detection = this.landmarker.detectForVideo(this.video, nowMs);
      const mirroredHands: Point3D[][] = (detection.landmarks ?? []).map((hand) =>
        hand.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z })),
      );

      const primary = selectPrimaryHand(mirroredHands, this.lastPrimaryPalm, videoAspect);
      const landmarks: Point3D[] | null = primary ? [...primary] : null;

      if (landmarks) {
        this.lastPrimaryPalm = getPalmCenter(landmarks);
      } else {
        this.lastPrimaryPalm = null;
      }

      const result = this.fsm.update(landmarks, videoAspect);
      return { result, landmarks, videoAspect };
    } catch {
      return null;
    }
  }

  private async createLandmarkerWithFallback(): Promise<HandLandmarker> {
    const attempts: Array<{ wasm: string; model: string; delegate: 'GPU' | 'CPU' }> = [
      { wasm: MEDIAPIPE_PATHS.localWasmBase, model: MEDIAPIPE_PATHS.localModelPath, delegate: 'GPU' },
      { wasm: MEDIAPIPE_PATHS.localWasmBase, model: MEDIAPIPE_PATHS.localModelPath, delegate: 'CPU' },
      { wasm: MEDIAPIPE_PATHS.cdnWasmBase, model: MEDIAPIPE_PATHS.cdnModelPath, delegate: 'GPU' },
      { wasm: MEDIAPIPE_PATHS.cdnWasmBase, model: MEDIAPIPE_PATHS.cdnModelPath, delegate: 'CPU' },
    ];

    let lastError: unknown = null;
    for (const cfg of attempts) {
      try {
        const vision = await FilesetResolver.forVisionTasks(cfg.wasm);
        return await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: cfg.model,
            delegate: cfg.delegate,
          },
          runningMode: 'VIDEO',
          // 允许同时检出 2 只手并由主手择优器过滤下垂手/背景人手，降低远景漏检阈值
          numHands: 2,
          minHandDetectionConfidence: 0.35,
          minHandPresenceConfidence: 0.35,
          minTrackingConfidence: 0.4,
        });
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError ?? new Error('无法加载 MediaPipe 手势模型');
  }

  private releaseCameraOnly(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video = null;
    }
  }

  dispose(): void {
    this.stop();
    this.landmarker?.close();
    this.landmarker = null;
  }
}
