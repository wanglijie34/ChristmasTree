import './styles/main.css';
import * as THREE from 'three';
import { MusicBoxPlayer } from './audio/MusicBoxPlayer';
import {
  detectMobileViewport,
  getPerformanceTier,
  THEME_AUTO_CYCLE_INTERVAL_MS,
  type UserSettings,
} from './config/defaults';
import { getNextTheme, getThemeById, type ThemeId } from './config/themes';
import { Atmosphere } from './engine/Atmosphere';
import { ParticleTree } from './engine/ParticleTree';
import { PolaroidGallery } from './engine/PolaroidGallery';
import { SceneManager } from './engine/SceneManager';
import { HandTracker } from './gesture/HandTracker';
import { SkeletonOverlay } from './gesture/SkeletonOverlay';
import { PhotoStore, type PhotoCardData } from './storage/PhotoStore';
import { SettingsStore } from './storage/SettingsStore';
import { HudController } from './ui/HudController';
import { SettingsModal } from './ui/SettingsModal';

class ChristmasTreeApp {
  private readonly settingsStore = new SettingsStore();
  private readonly photoStore = new PhotoStore();
  private readonly musicPlayer = new MusicBoxPlayer();
  private readonly handTracker = new HandTracker();

  private settings: UserSettings;
  private cards: PhotoCardData[] = [];
  private readonly sceneManager: SceneManager;
  private readonly particleTree: ParticleTree;
  private readonly atmosphere: Atmosphere;
  private readonly gallery: PolaroidGallery;
  private readonly hud: HudController;
  private readonly modal: SettingsModal;
  private readonly skeletonOverlay: SkeletonOverlay;

  private readonly clock = new THREE.Clock();
  private rafId = 0;
  private themeCycleTimer: number | null = null;
  private handCurrentlyVisible = false;

  constructor() {
    this.settings = this.settingsStore.load();
    const initialTheme = getThemeById(this.settings.themeId);
    const tier = getPerformanceTier(detectMobileViewport());

    const canvasRoot = document.getElementById('canvas-root')!;
    this.sceneManager = new SceneManager(canvasRoot, tier, initialTheme);
    const pr = this.sceneManager.getPixelRatio();

    this.particleTree = new ParticleTree(tier, initialTheme, pr);
    this.atmosphere = new Atmosphere(tier, initialTheme, pr);
    this.gallery = new PolaroidGallery();

    this.sceneManager.worldRoot.add(this.particleTree.group);
    this.sceneManager.worldRoot.add(this.atmosphere.group);
    this.sceneManager.worldRoot.add(this.gallery.group);

    this.sceneManager.onResize((nextPr) => {
      this.particleTree.setPixelRatio(nextPr);
      this.atmosphere.setPixelRatio(nextPr);
    });

    this.sceneManager.onPointerClick(({ ndcX, ndcY }) => {
      if (this.modal.isOpen()) return false;
      return this.gallery.handlePointerClick(ndcX, ndcY, this.sceneManager.camera);
    });

    this.sceneManager.onDoubleTapEmpty(() => {
      if (this.modal.isOpen()) return;
      this.toggleMorph();
    });

    this.sceneManager.onWheelMorph((toGalaxy) => {
      if (this.modal.isOpen()) return;
      const currentlyGalaxy = this.particleTree.getTargetMorph() >= 0.5;
      if (currentlyGalaxy === toGalaxy) return;
      this.gallery.clearFocus();
      this.setMorphMode(toGalaxy);
      this.hud.showToast(toGalaxy ? '星海绽放' : '聚合成圣诞树');
    });

    this.hud = new HudController({
      onToggleMorph: () => this.toggleMorph(),
      onOpenSettings: () => this.openSettings(),
      onToggleGesture: () => void this.toggleGesture(),
      onToggleCleanMode: () => this.toggleCleanMode(),
    });

    this.skeletonOverlay = new SkeletonOverlay(this.hud.getSkeletonCanvas());

    this.modal = new SettingsModal({
      onSelectTheme: (id) => {
        this.applyTheme(id, true);
        this.restartThemeAutoCycle();
      },
      onUploadPhotos: (files) => this.handleUploadPhotos(files),
      onUpdatePhotoCaption: (id, caption) => this.handleUpdateCaption(id, caption),
      onDeletePhoto: (id) => this.handleDeletePhoto(id),
      onResetPhotos: () => this.handleResetPhotos(),
      onUploadAudio: (file) => this.handleUploadAudio(file),
      onResetAudio: () => {
        this.musicPlayer.useBuiltInSynth();
        this.modal.renderAudioTrack(this.musicPlayer.getTrackLabel());
        this.hud.showToast('已切回内置水晶八音盒');
      },
    });

    this.handTracker.subscribeStatus((status, detail) => {
      this.hud.setGestureStatus(status, detail);
      if (status !== 'ready') {
        this.handCurrentlyVisible = false;
        this.hud.highlightGesture('NONE', false);
        const idleText =
          status === 'loading'
            ? '正在加载手势模型…'
            : status === 'permission-denied'
              ? '摄像头未授权 · 键鼠可用'
              : status === 'no-camera'
                ? '无摄像头 · 键鼠可用'
                : '点击开启手势控制';
        this.skeletonOverlay.drawIdle(idleText);
      }
    });

    this.hud.applySettings(this.settings);
    this.hud.applyTheme(initialTheme);
    this.hud.setMorphState(false);
    this.skeletonOverlay.setAccentColor(initialTheme.accentCss);
    this.modal.renderThemes(initialTheme.id);
    this.modal.renderAudioTrack(this.musicPlayer.getTrackLabel());

    this.bindKeyboard();
    this.bindFullscreenSync();
    this.restartThemeAutoCycle();
    this.musicPlayer.enableAutoPlayLoop(() => {
      this.hud.showToast('轻触屏幕任意位置，开启圣诞八音盒旋律');
    });
    void this.reloadPhotos();
    this.animate();
  }

  private restartThemeAutoCycle(): void {
    if (this.themeCycleTimer !== null) {
      window.clearInterval(this.themeCycleTimer);
    }
    this.themeCycleTimer = window.setInterval(() => {
      const next = getNextTheme(this.settings.themeId);
      this.applyTheme(next.id, false);
    }, THEME_AUTO_CYCLE_INTERVAL_MS);
  }

  private async reloadPhotos(): Promise<void> {
    this.cards = await this.photoStore.loadCards();
    this.gallery.setCards(this.cards);
    this.modal.renderPhotos(this.cards);
  }

  private applyTheme(themeId: ThemeId, announce: boolean): void {
    const theme = getThemeById(themeId);
    this.settings = { ...this.settings, themeId: theme.id };
    this.settingsStore.save(this.settings);

    this.sceneManager.applyTheme(theme);
    this.particleTree.applyTheme(theme);
    this.atmosphere.applyTheme(theme);
    this.hud.applyTheme(theme);
    this.skeletonOverlay.setAccentColor(theme.accentCss);
    this.modal.renderThemes(theme.id);

    if (announce) {
      this.hud.showToast(`主题已切换：${theme.name}`);
    }
  }

  private setMorphMode(toGalaxy: boolean): void {
    this.particleTree.setTargetMorph(toGalaxy ? 1 : 0);
    this.hud.setMorphState(toGalaxy);
  }

  private toggleMorph(): void {
    const nextGalaxy = this.particleTree.getTargetMorph() < 0.5;
    this.gallery.clearFocus();
    this.setMorphMode(nextGalaxy);
    this.hud.showToast(nextGalaxy ? '星海绽放' : '聚合成圣诞树');
  }

  private openSettings(): void {
    this.modal.renderThemes(this.settings.themeId);
    this.modal.renderPhotos(this.cards);
    this.modal.renderAudioTrack(this.musicPlayer.getTrackLabel());
    this.modal.open();
  }

  private async toggleGesture(): Promise<void> {
    if (this.handTracker.isActive()) {
      this.handTracker.stop();
      this.hud.showToast('摄像头手势已关闭');
      return;
    }
    const ok = await this.handTracker.start();
    if (ok) {
      this.hud.showToast('手势追踪已开启：握拳聚树 / 张开星海 / 捏合看照片');
    } else {
      const { detail } = this.handTracker.getStatus();
      this.hud.showToast(detail);
    }
  }

  private isFullscreenActive(): boolean {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(document.fullscreenElement ?? doc.webkitFullscreenElement);
  }

  private async enterBrowserFullscreen(): Promise<void> {
    if (this.isFullscreenActive()) return;
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
    } catch {
      // iOS Safari 等环境不支持网页全屏时静默降级为纯清屏模式
    }
  }

  private async exitBrowserFullscreen(): Promise<void> {
    if (!this.isFullscreenActive()) return;
    const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> | void };
    try {
      if (document.exitFullscreen) {
        await document.exitFullscreen();
      } else if (doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      }
    } catch {
      // 忽略退出全屏异常
    }
  }

  private readonly handleFullscreenChange = (): void => {
    // 用户按浏览器原生 Esc 退出全屏时，自动同步恢复 HUD
    if (!this.isFullscreenActive() && this.hud.isCleanMode()) {
      this.hud.setCleanMode(false);
    }
  };

  private bindFullscreenSync(): void {
    document.addEventListener('fullscreenchange', this.handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', this.handleFullscreenChange);
  }

  private toggleCleanMode(): void {
    const next = !this.hud.isCleanMode();
    this.hud.setCleanMode(next);
    if (next) {
      void this.enterBrowserFullscreen();
    } else {
      void this.exitBrowserFullscreen();
    }
  }

  private async handleUploadPhotos(files: FileList): Promise<void> {
    try {
      const { addedImages, addedVideos, skippedCount, oversizedVideos } =
        await this.photoStore.addFiles(files);
      await this.reloadPhotos();

      const parts: string[] = [];
      if (addedImages > 0) parts.push(`${addedImages} 张照片`);
      if (addedVideos > 0) parts.push(`${addedVideos} 段视频`);

      if (parts.length > 0) {
        let msg = `已导入 ${parts.join('、')}`;
        if (oversizedVideos > 0) msg += `（${oversizedVideos} 段超 50MB 已跳过）`;
        if (skippedCount > 0) msg += `（超出数量上限跳过 ${skippedCount} 条）`;
        this.hud.showToast(msg);
      } else if (oversizedVideos > 0) {
        this.hud.showToast('所选视频超过 50MB 体积上限，请压缩后再试');
      } else {
        this.hud.showToast('已达到相册数量上限或文件格式不支持');
      }
    } catch {
      this.hud.showToast('部分照片或视频解析失败，请确认使用常见 MP4/WebM/JPG/PNG 格式');
    }
  }

  private async handleUpdateCaption(id: string, caption: string): Promise<void> {
    await this.photoStore.updateCaption(id, caption);
    await this.reloadPhotos();
  }

  private async handleDeletePhoto(id: string): Promise<void> {
    await this.photoStore.deletePhoto(id);
    await this.reloadPhotos();
    this.hud.showToast('已删除照片');
  }

  private async handleResetPhotos(): Promise<void> {
    await this.photoStore.clearUserPhotos();
    await this.reloadPhotos();
    this.hud.showToast('已清空本地新增，保留 8 份内置专属回忆');
  }

  private async handleUploadAudio(file: File): Promise<void> {
    await this.musicPlayer.loadCustomAudioFile(file);
    this.modal.renderAudioTrack(this.musicPlayer.getTrackLabel());
    if (!this.musicPlayer.isPlaying()) {
      await this.musicPlayer.play();
    }
    this.hud.showToast(`已切换音乐：${this.musicPlayer.getTrackLabel()}`);
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        if (e.key === 'Escape' && this.modal.isOpen()) {
          this.modal.close();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (this.modal.isOpen()) {
          this.modal.close();
        } else if (this.gallery.hasFocusedCard()) {
          this.gallery.clearFocus();
        } else if (this.hud.isCleanMode()) {
          this.toggleCleanMode();
        }
        return;
      }

      if (this.modal.isOpen()) return;

      switch (e.code) {
        case 'Space':
          e.preventDefault();
          this.toggleMorph();
          break;
        case 'KeyM':
          void this.musicPlayer.toggle().then((playing) => {
            this.hud.showToast(playing ? '背景音乐已恢复' : '背景音乐已静音');
          });
          break;
        case 'KeyG':
          void this.toggleGesture();
          break;
        case 'KeyH':
          this.toggleCleanMode();
          break;
      }
    });
  }

  private processGestureFrame(nowMs: number): void {
    const payload = this.handTracker.poll(nowMs);
    if (!payload) return;

    const { result, landmarks, videoAspect } = payload;
    this.handCurrentlyVisible = result.handDetected;
    this.skeletonOverlay.drawLandmarks(landmarks, result.stableGesture, videoAspect);

    const isMoving = Math.hypot(result.deltaX, result.deltaY) > 0.004;
    this.hud.highlightGesture(result.stableGesture, isMoving);

    if (result.gestureChanged) {
      if (result.stableGesture === 'FIST') {
        this.gallery.clearFocus();
        this.setMorphMode(false);
      } else if (result.stableGesture === 'OPEN_PALM') {
        this.gallery.clearFocus();
        this.setMorphMode(true);
      } else if (result.stableGesture === 'PINCH') {
        this.gallery.focusForPinch(this.sceneManager.camera);
      } else if (result.stableGesture === 'NONE') {
        this.gallery.clearFocus();
      }
    }

    if (result.handDetected && result.stableGesture !== 'PINCH' && isMoving) {
      this.sceneManager.addRotationDelta(result.deltaX * 6.8, result.deltaY * 3.8);
    }
  }

  private readonly animate = (): void => {
    this.rafId = window.requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    this.processGestureFrame(performance.now());

    this.sceneManager.setAutoRotatePaused(
      this.gallery.hasFocusedCard() || this.handCurrentlyVisible,
    );

    this.sceneManager.update(dt);
    this.particleTree.update(elapsed, dt);
    this.atmosphere.update(elapsed, dt, this.sceneManager.camera);
    this.gallery.update(elapsed, dt, this.particleTree.getMorph(), this.sceneManager.camera);
    this.sceneManager.render();
  };

  dispose(): void {
    window.cancelAnimationFrame(this.rafId);
    document.removeEventListener('fullscreenchange', this.handleFullscreenChange);
    document.removeEventListener('webkitfullscreenchange', this.handleFullscreenChange);
    if (this.themeCycleTimer !== null) {
      window.clearInterval(this.themeCycleTimer);
    }
    this.handTracker.dispose();
    this.musicPlayer.dispose();
    this.photoStore.dispose();
    this.gallery.dispose();
    this.atmosphere.dispose();
    this.particleTree.dispose();
    this.sceneManager.dispose();
  }
}

const app = new ChristmasTreeApp();
window.addEventListener('beforeunload', () => app.dispose());
