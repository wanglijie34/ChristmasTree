interface NoteEvent {
  midi: number; // 0 表示休止符
  beats: number;
  bassMidi?: number;
}

// 经典《We Wish You a Merry Christmas》+《Silent Night》片段八音盒双声部编排
const MELODY_SEQUENCE: readonly NoteEvent[] = [
  // We Wish You a Merry Christmas (G 大调)
  { midi: 62, beats: 1, bassMidi: 50 },
  { midi: 67, beats: 1, bassMidi: 55 },
  { midi: 67, beats: 0.5 },
  { midi: 69, beats: 0.5 },
  { midi: 67, beats: 0.5 },
  { midi: 66, beats: 0.5 },
  { midi: 64, beats: 1, bassMidi: 52 },
  { midi: 64, beats: 1 },
  { midi: 64, beats: 1 },
  { midi: 69, beats: 1, bassMidi: 57 },
  { midi: 69, beats: 0.5 },
  { midi: 71, beats: 0.5 },
  { midi: 69, beats: 0.5 },
  { midi: 67, beats: 0.5 },
  { midi: 66, beats: 1, bassMidi: 50 },
  { midi: 62, beats: 1 },
  { midi: 62, beats: 1 },
  { midi: 71, beats: 1, bassMidi: 55 },
  { midi: 71, beats: 0.5 },
  { midi: 72, beats: 0.5 },
  { midi: 71, beats: 0.5 },
  { midi: 69, beats: 0.5 },
  { midi: 67, beats: 1, bassMidi: 52 },
  { midi: 64, beats: 1 },
  { midi: 62, beats: 0.5 },
  { midi: 62, beats: 0.5 },
  { midi: 64, beats: 1, bassMidi: 48 },
  { midi: 69, beats: 1, bassMidi: 50 },
  { midi: 66, beats: 1 },
  { midi: 67, beats: 2.5, bassMidi: 55 },
  { midi: 0, beats: 0.5 },
  // 衔接《Silent Night》空灵乐句
  { midi: 67, beats: 1.5, bassMidi: 55 },
  { midi: 69, beats: 0.5 },
  { midi: 67, beats: 1 },
  { midi: 64, beats: 3, bassMidi: 52 },
  { midi: 67, beats: 1.5, bassMidi: 55 },
  { midi: 69, beats: 0.5 },
  { midi: 67, beats: 1 },
  { midi: 64, beats: 3, bassMidi: 52 },
  { midi: 74, beats: 2, bassMidi: 50 },
  { midi: 74, beats: 1 },
  { midi: 71, beats: 3, bassMidi: 55 },
  { midi: 72, beats: 2, bassMidi: 48 },
  { midi: 72, beats: 1 },
  { midi: 67, beats: 3, bassMidi: 55 },
  { midi: 0, beats: 1 },
];

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const UNLOCK_EVENTS = ['pointerdown', 'click', 'touchend', 'keydown'] as const;

export class MusicBoxPlayer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noteInput: AudioNode | null = null;
  private delayNode: DelayNode | null = null;
  private timerId: number | null = null;
  private stepIndex = 0;
  private playing = false;
  private desiredAutoPlay = false;

  // 自定义本地音频通道
  private customAudio: HTMLAudioElement | null = null;
  private customObjectUrl: string | null = null;
  private customTrackName: string | null = null;
  private unlockBound = false;
  private visibilityBound = false;

  /**
   * 仅在真正被 W3C 认可的用户激活手势（pointerdown/click/touchend/keydown）内同步解锁 AudioContext，
   * 且仅在确认音频已成功进入 running 后才解绑监听器，彻底修复真实浏览器无声问题。
   */
  private readonly handleAutoUnlock = (): void => {
    if (!this.desiredAutoPlay) {
      this.detachAutoUnlock();
      return;
    }

    if (this.customAudio) {
      const p = this.customAudio.play();
      if (p && typeof p.then === 'function') {
        void p
          .then(() => {
            this.playing = true;
            this.detachAutoUnlock();
          })
          .catch(() => {
            // 保留监听器等待下一次有效交互
          });
      }
      return;
    }

    try {
      this.ensureSynthContext();
      if (!this.ctx) return;

      // iOS Safari 必需：在同步手势调用栈内播放 1 采样静音缓冲触发音频硬件激活
      this.kickSilentBuffer();

      if (this.ctx.state === 'running') {
        this.beginSynthLoop();
        this.detachAutoUnlock();
        return;
      }

      const resumePromise = this.ctx.resume();
      if (resumePromise && typeof resumePromise.then === 'function') {
        void resumePromise
          .then(() => {
            if (this.desiredAutoPlay && this.ctx?.state === 'running') {
              this.beginSynthLoop();
              this.detachAutoUnlock();
            }
          })
          .catch(() => {
            // 保留监听器等待下一次有效交互
          });
      }
    } catch {
      // 保留监听器等待下一次有效交互
    }
  };

  private readonly handleVisibilityChange = (): void => {
    if (document.visibilityState !== 'visible' || !this.desiredAutoPlay) return;
    if (this.customAudio && this.customAudio.paused) {
      void this.customAudio.play().catch(() => this.attachAutoUnlock());
      return;
    }
    if (this.ctx && this.ctx.state !== 'running') {
      this.attachAutoUnlock();
      void this.ctx.resume().catch(() => {});
    }
  };

  isPlaying(): boolean {
    return this.playing;
  }

  getTrackLabel(): string {
    return this.customTrackName ? `自定义：${this.customTrackName}` : '内置水晶八音盒';
  }

  hasCustomTrack(): boolean {
    return this.customAudio !== null;
  }

  async toggle(): Promise<boolean> {
    if (this.playing) {
      this.pause();
      return false;
    }
    await this.play();
    return this.playing;
  }

  /**
   * 自动循环播放入口：
   * 1) 先无条件注册真实用户交互解锁监听器（避免被 suspended 的 resume() 永久挂起阻断注册）；
   * 2) 立即非阻塞尝试启动；若浏览器放行则立刻出声并移除监听器；
   * 3) 若浏览器按 Autoplay 策略挂起，则在首次点击/触摸/按键瞬间同步激活循环播放。
   */
  enableAutoPlayLoop(onBlockedByAutoplay?: () => void): void {
    this.desiredAutoPlay = true;
    this.attachVisibilityListener();
    this.attachAutoUnlock();

    if (this.customAudio) {
      void this.customAudio
        .play()
        .then(() => {
          this.playing = true;
          this.detachAutoUnlock();
        })
        .catch(() => {
          onBlockedByAutoplay?.();
        });
      return;
    }

    try {
      this.ensureSynthContext();
      if (!this.ctx) return;

      if (this.ctx.state === 'running') {
        this.beginSynthLoop();
        this.detachAutoUnlock();
        return;
      }

      // 非阻塞探测：不 await，防止真实浏览器中 suspended Promise 永不 resolve
      void this.ctx.resume().catch(() => {});
      window.setTimeout(() => {
        if (this.desiredAutoPlay && !this.playing && this.ctx?.state !== 'running') {
          onBlockedByAutoplay?.();
        }
      }, 220);
    } catch {
      onBlockedByAutoplay?.();
    }
  }

  private attachAutoUnlock(): void {
    if (this.unlockBound) return;
    this.unlockBound = true;
    for (const evt of UNLOCK_EVENTS) {
      window.addEventListener(evt, this.handleAutoUnlock, { capture: true, passive: true });
    }
  }

  private detachAutoUnlock(): void {
    if (!this.unlockBound) return;
    this.unlockBound = false;
    for (const evt of UNLOCK_EVENTS) {
      window.removeEventListener(evt, this.handleAutoUnlock, { capture: true });
    }
  }

  private attachVisibilityListener(): void {
    if (this.visibilityBound || typeof document === 'undefined') return;
    this.visibilityBound = true;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private detachVisibilityListener(): void {
    if (!this.visibilityBound || typeof document === 'undefined') return;
    this.visibilityBound = false;
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private beginSynthLoop(): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    this.playing = true;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
    this.masterGain.gain.linearRampToValueAtTime(0.52, now + 0.35);
    if (this.timerId === null) {
      this.scheduleNextNote();
    }
  }

  private kickSilentBuffer(): void {
    if (!this.ctx) return;
    try {
      const buffer = this.ctx.createBuffer(1, 1, 22050);
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.ctx.destination);
      src.start(0);
    } catch {
      // 忽略单次静音激活异常
    }
  }

  private isAudioRunning(): boolean {
    return this.ctx?.state === 'running';
  }

  async play(): Promise<void> {
    this.desiredAutoPlay = true;
    this.attachVisibilityListener();

    if (this.customAudio) {
      try {
        await this.customAudio.play();
        this.playing = true;
        this.detachAutoUnlock();
      } catch {
        this.playing = false;
        this.attachAutoUnlock();
      }
      return;
    }

    try {
      this.ensureSynthContext();
      if (!this.ctx) return;
      this.kickSilentBuffer();

      if (this.ctx.state === 'running') {
        this.beginSynthLoop();
        this.detachAutoUnlock();
        return;
      }

      this.attachAutoUnlock();
      await this.ctx.resume();
      if (this.desiredAutoPlay && this.isAudioRunning()) {
        this.beginSynthLoop();
        this.detachAutoUnlock();
      }
    } catch {
      this.playing = false;
      this.attachAutoUnlock();
    }
  }

  pause(): void {
    this.desiredAutoPlay = false;
    this.playing = false;
    this.detachAutoUnlock();
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
    if (this.customAudio) {
      this.customAudio.pause();
    }
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.25);
    }
  }

  async loadCustomAudioFile(file: File): Promise<void> {
    const shouldPlay = this.playing || this.desiredAutoPlay;
    this.pause();
    this.clearCustomAudio();

    this.customObjectUrl = URL.createObjectURL(file);
    this.customTrackName = file.name.replace(/\.[^.]+$/, '').slice(0, 20);
    this.customAudio = new Audio(this.customObjectUrl);
    this.customAudio.loop = true;
    this.customAudio.volume = 0.72;

    if (shouldPlay) {
      await this.play();
    }
  }

  useBuiltInSynth(): void {
    const shouldPlay = this.playing || this.desiredAutoPlay;
    this.pause();
    this.clearCustomAudio();
    this.stepIndex = 0;
    if (shouldPlay) {
      this.enableAutoPlayLoop();
    }
  }

  private clearCustomAudio(): void {
    if (this.customAudio) {
      this.customAudio.pause();
      this.customAudio.src = '';
      this.customAudio = null;
    }
    if (this.customObjectUrl) {
      URL.revokeObjectURL(this.customObjectUrl);
      this.customObjectUrl = null;
    }
    this.customTrackName = null;
  }

  private ensureSynthContext(): void {
    if (this.ctx) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx();

    // 监听状态变更：一旦被浏览器恢复至 running，立即自动启动八音盒循环并清理监听器
    this.ctx.onstatechange = () => {
      if (this.desiredAutoPlay && !this.customAudio && this.ctx?.state === 'running') {
        this.beginSynthLoop();
        this.detachAutoUnlock();
      }
    };

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.0001;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 3600;

    this.delayNode = this.ctx.createDelay(1.0);
    this.delayNode.delayTime.value = 0.28;
    const feedback = this.ctx.createGain();
    feedback.gain.value = 0.24;
    const wetGain = this.ctx.createGain();
    wetGain.gain.value = 0.24;

    this.delayNode.connect(feedback);
    feedback.connect(this.delayNode);
    this.delayNode.connect(wetGain);
    wetGain.connect(this.masterGain);

    filter.connect(this.masterGain);
    filter.connect(this.delayNode);
    this.masterGain.connect(this.ctx.destination);

    this.noteInput = filter;
  }

  private triggerChime(midi: number, velocity: number, durationSec: number): void {
    if (!this.ctx || !this.noteInput) return;
    const now = this.ctx.currentTime;
    const freq = midiToFreq(midi);

    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, now);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(velocity, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(1.1, durationSec * 1.9));

    const overtoneGain = this.ctx.createGain();
    overtoneGain.gain.setValueAtTime(velocity * 0.14, now);
    overtoneGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);

    osc1.connect(env);
    osc2.connect(overtoneGain);
    overtoneGain.connect(env);
    env.connect(this.noteInput);

    const stopAt = now + Math.max(1.3, durationSec * 2.1);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(stopAt);
    osc2.stop(stopAt);
  }

  private scheduleNextNote(): void {
    if (!this.playing || this.customAudio) return;
    const beatMs = 465;
    const ev = MELODY_SEQUENCE[this.stepIndex];
    this.stepIndex = (this.stepIndex + 1) % MELODY_SEQUENCE.length;

    const durSec = (ev.beats * beatMs) / 1000;
    if (ev.midi > 0) {
      this.triggerChime(ev.midi + 12, 0.46, durSec);
    }
    if (ev.bassMidi && ev.bassMidi > 0) {
      this.triggerChime(ev.bassMidi, 0.25, durSec * 1.6);
    }

    this.timerId = window.setTimeout(() => {
      this.scheduleNextNote();
    }, ev.beats * beatMs);
  }

  dispose(): void {
    this.detachVisibilityListener();
    this.pause();
    this.clearCustomAudio();
    if (this.ctx) {
      this.ctx.onstatechange = null;
      void this.ctx.close();
      this.ctx = null;
      this.masterGain = null;
      this.noteInput = null;
    }
  }
}
