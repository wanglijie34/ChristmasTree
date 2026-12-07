import type { UserSettings } from '../config/defaults';
import type { ThemeConfig } from '../config/themes';
import type { GestureType } from '../gesture/GestureClassifier';
import type { TrackerStatus } from '../gesture/HandTracker';
import { getChristmasCountdown } from '../utils/countdown';

export interface HudCallbacks {
  onToggleMorph: () => void;
  onOpenSettings: () => void;
  onToggleGesture: () => void;
  onToggleCleanMode: () => void;
}

export class HudController {
  private readonly hudLayer = document.getElementById('hud-layer')!;
  private readonly restoreBtn = document.getElementById('btn-restore-hud')!;
  private readonly statusPill = document.getElementById('status-pill')!;
  private readonly statusDot = document.getElementById('status-dot')!;
  private readonly statusText = document.getElementById('status-text')!;
  private readonly countdownEl = document.getElementById('countdown-label')!;
  private readonly skeletonCard = document.getElementById('skeleton-card')!;
  private readonly legendItems = Array.from(
    document.querySelectorAll<HTMLLIElement>('#gesture-legend li'),
  );

  private readonly title1El = document.getElementById('title-line-1')!;
  private readonly title2El = document.getElementById('title-line-2')!;
  private readonly blessingEl = document.getElementById('greeting-blessing')!;
  private readonly wishEl = document.getElementById('greeting-wish')!;

  private readonly btnMorph = document.getElementById('btn-morph')!;
  private readonly btnMorphLabel = document.getElementById('btn-morph-label')!;
  private readonly btnSettings = document.getElementById('btn-settings')!;
  private readonly btnGesture = document.getElementById('btn-gesture')!;
  private readonly btnGestureLabel = document.getElementById('btn-gesture-label')!;
  private readonly btnClean = document.getElementById('btn-clean')!;
  private readonly toastEl = document.getElementById('toast')!;

  private toastTimer: number | null = null;
  private cleanMode = false;

  constructor(callbacks: HudCallbacks) {
    this.updateCountdown();
    window.setInterval(() => this.updateCountdown(), 60_000);

    this.btnMorph.addEventListener('click', callbacks.onToggleMorph);
    this.btnSettings.addEventListener('click', callbacks.onOpenSettings);
    this.btnGesture.addEventListener('click', callbacks.onToggleGesture);
    this.skeletonCard.addEventListener('click', callbacks.onToggleGesture);
    this.btnClean.addEventListener('click', callbacks.onToggleCleanMode);
    this.restoreBtn.addEventListener('click', callbacks.onToggleCleanMode);
    this.statusPill.classList.add('hidden');
  }

  getSkeletonCanvas(): HTMLCanvasElement {
    return document.getElementById('skeleton-canvas') as HTMLCanvasElement;
  }

  updateCountdown(): void {
    const info = getChristmasCountdown(new Date());
    this.countdownEl.textContent = info.label;
  }

  applySettings(settings: UserSettings): void {
    this.title1El.textContent = settings.titleLine1;
    this.title2El.textContent = settings.titleLine2;
    this.renderBlessingText(settings.blessing);
    this.wishEl.textContent = settings.wish;
  }

  private renderBlessingText(raw: string): void {
    this.blessingEl.textContent = '';
    const match = raw.match(/^(To)\s+(.+)$/i);
    if (match) {
      const prefix = document.createElement('span');
      prefix.className = 'blessing-prefix';
      prefix.textContent = match[1];

      const recipient = document.createElement('span');
      recipient.className = 'blessing-recipient';
      recipient.textContent = match[2];

      this.blessingEl.appendChild(prefix);
      this.blessingEl.appendChild(recipient);
      return;
    }

    const body = document.createElement('span');
    body.className = 'blessing-recipient';
    body.textContent = raw;
    this.blessingEl.appendChild(body);
  }

  applyTheme(theme: ThemeConfig): void {
    document.documentElement.style.setProperty('--bg-color', theme.bgHex);
    document.documentElement.style.setProperty('--accent', theme.accentCss);
  }

  setMorphState(isGalaxy: boolean): void {
    this.btnMorph.classList.toggle('active', true);
    this.btnMorphLabel.textContent = isGalaxy ? '星海态' : '圣诞树';
  }

  setGestureStatus(status: TrackerStatus, detail: string): void {
    const showPill = status === 'loading' || status === 'ready';
    this.statusPill.classList.toggle('hidden', !showPill);
    this.statusText.textContent = showPill ? detail : '';
    this.statusDot.classList.remove('ready', 'loading', 'warn');

    const active = status === 'ready';
    this.btnGesture.classList.toggle('active', active);
    this.skeletonCard.classList.toggle('active', showPill);
    this.btnGestureLabel.textContent =
      status === 'loading' ? '加载中' : active ? '手势开' : '手势';

    if (status === 'ready') {
      this.statusDot.classList.add('ready');
    } else if (status === 'loading') {
      this.statusDot.classList.add('loading');
    }
  }

  highlightGesture(gesture: GestureType, isMoving: boolean): void {
    for (const li of this.legendItems) {
      const key = li.dataset.gesture;
      const lit =
        (key === 'MOVE' && isMoving && gesture !== 'PINCH') ||
        (key !== 'MOVE' && key === gesture);
      li.classList.toggle('active', lit);
    }
  }

  setCleanMode(clean: boolean): void {
    this.cleanMode = clean;
    this.hudLayer.classList.toggle('hud-hidden', clean);
    this.restoreBtn.classList.toggle('hidden', !clean);
  }

  isCleanMode(): boolean {
    return this.cleanMode;
  }

  showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('visible');
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove('visible');
      this.toastTimer = null;
    }, 2400);
  }
}
