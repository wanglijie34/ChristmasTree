import type { ThemeId } from './themes';

export interface PerformanceTier {
  isMobile: boolean;
  treeParticles: number;
  ribbonParticles: number;
  ringParticles: number;
  starParticles: number;
  snowParticles: number;
  pixelRatioCap: number;
}

export interface UserSettings {
  themeId: ThemeId;
  titleLine1: string;
  titleLine2: string;
  blessing: string;
  wish: string;
}

export const LEGACY_DEFAULT_BLESSING = '愿星光点亮这个冬夜，所有美好如期而至';

export const DEFAULT_SETTINGS: UserSettings = {
  themeId: 'stardust',
  titleLine1: 'Merry',
  titleLine2: 'Christmas',
  blessing: 'To 王哲轩小朋友',
  wish: '愿星河与白雪常伴左右，平安喜乐，岁岁无忧',
};

export const THEME_AUTO_CYCLE_INTERVAL_MS = 9500;

export const PHOTO_LIMITS = {
  maxCount: 24,
  maxImageEdge: 768,
  jpegQuality: 0.86,
  maxVideoBytes: 50 * 1024 * 1024, // 50MB 单视频上限，避免拖垮 IndexedDB 配额
} as const;

export const MEDIAPIPE_PATHS = {
  localWasmBase: './mediapipe/wasm',
  localModelPath: './mediapipe/hand_landmarker.task',
  cdnWasmBase: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm',
  cdnModelPath:
    'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
} as const;

export function detectMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= 768 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function getPerformanceTier(isMobile: boolean): PerformanceTier {
  if (isMobile) {
    return {
      isMobile: true,
      treeParticles: 10000,
      ribbonParticles: 2200,
      ringParticles: 1000,
      starParticles: 700,
      snowParticles: 700,
      pixelRatioCap: 1.5,
    };
  }
  return {
    isMobile: false,
    treeParticles: 22000,
    ribbonParticles: 4500,
    ringParticles: 2000,
    starParticles: 1200,
    snowParticles: 1500,
    pixelRatioCap: 2,
  };
}
