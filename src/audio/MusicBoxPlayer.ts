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

export class MusicBoxPlayer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private delayNode: DelayNode | null = null;
  private timerId: number | null = null;
  private stepIndex = 0;
  private playing = false;

  // 自定义本地音频通道
  private customAudio: HTMLAudioElement | null = null;
  private customObjectUrl: string | null = null;
  private customTrackName: string | null = null;
  private unlockBound = false;
  private readonly handleAutoUnlock = (): void => {
    this.detachAutoUnlock();
    void this.startLoopInternal();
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
    return true;
  }

  /**
   * 自动循环播放入口：加载时立即尝试启动；若受浏览器 Autoplay 策略拦截，则在首次任意交互时无感自动解锁播放。
   */
  enableAutoPlayLoop(): void {
    void this.startLoopInternal().then((started) => {
      if (!started) {
        this.attachAutoUnlock();
      }
    });
  }

  private attachAutoUnlock(): void {
    if (this.unlockBound) return;
    this.unlockBound = true;
    window.addEventListener('pointerdown', this.handleAutoUnlock, { passive: true });
    window.addEventListener('keydown', this.handleAutoUnlock, { passive: true });
    window.addEventListener('wheel', this.handleAutoUnlock, { passive: true });
    window.addEventListener('touchstart', this.handleAutoUnlock, { passive: true });
  }

  private detachAutoUnlock(): void {
    if (!this.unlockBound) return;
    this.unlockBound = false;
    window.removeEventListener('pointerdown', this.handleAutoUnlock);
    window.removeEventListener('keydown', this.handleAutoUnlock);
    window.removeEventListener('wheel', this.handleAutoUnlock);
    window.removeEventListener('touchstart', this.handleAutoUnlock);
  }

  private async startLoopInternal(): Promise<boolean> {
    if (this.playing) {
      if (this.ctx?.state === 'running' || (this.customAudio && !this.customAudio.paused)) {
        return true;
      }
    }

    if (this.customAudio) {
      try {
        await this.customAudio.play();
        this.playing = true;
        return true;
      } catch {
        this.playing = false;
        return false;
      }
    }

    try {
      this.ensureSynthContext();
      if (this.ctx?.state === 'suspended') {
        await this.ctx.resume();
      }
      if (!this.ctx || this.ctx.state !== 'running') {
        this.playing = false;
        return false;
      }
      this.playing = true;
      if (this.masterGain) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
        this.masterGain.gain.linearRampToValueAtTime(0.36, now + 0.45);
      }
      if (this.timerId === null) {
        this.scheduleNextNote();
      }
      return true;
    } catch {
      this.playing = false;
      return false;
    }
  }

  async play(): Promise<void> {
    const ok = await this.startLoopInternal();
    if (!ok) {
      this.attachAutoUnlock();
    }
  }

  pause(): void {
    this.playing = false;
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
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.25);
    }
  }

  async loadCustomAudioFile(file: File): Promise<void> {
    const wasPlaying = this.playing;
    this.pause();
    this.clearCustomAudio();

    this.customObjectUrl = URL.createObjectURL(file);
    this.customTrackName = file.name.replace(/\.[^.]+$/, '').slice(0, 20);
    this.customAudio = new Audio(this.customObjectUrl);
    this.customAudio.loop = true;
    this.customAudio.volume = 0.65;

    if (wasPlaying) {
      await this.play();
    }
  }

  useBuiltInSynth(): void {
    const wasPlaying = this.playing;
    this.pause();
    this.clearCustomAudio();
    this.stepIndex = 0;
    if (wasPlaying) {
      void this.play();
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
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx();

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.0001;

    // 柔和低通滤波 + 轻度回声营造空灵八音盒空间感
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 3400;

    this.delayNode = this.ctx.createDelay(1.0);
    this.delayNode.delayTime.value = 0.28;
    const feedback = this.ctx.createGain();
    feedback.gain.value = 0.24;
    const wetGain = this.ctx.createGain();
    wetGain.gain.value = 0.22;

    this.delayNode.connect(feedback);
    feedback.connect(this.delayNode);
    this.delayNode.connect(wetGain);
    wetGain.connect(this.masterGain);

    filter.connect(this.masterGain);
    filter.connect(this.delayNode);
    this.masterGain.connect(this.ctx.destination);

    // 复用到 filter 作为音符统一输入端
    this.masterGain = Object.assign(this.masterGain, { _input: filter });
  }

  private triggerChime(midi: number, velocity: number, durationSec: number): void {
    if (!this.ctx || !this.masterGain) return;
    const target = (this.masterGain as GainNode & { _input?: AudioNode })._input ?? this.masterGain;
    const now = this.ctx.currentTime;
    const freq = midiToFreq(midi);

    // 基频正弦 + 轻柔高八度泛音模拟金属音梳质感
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
    env.connect(target);

    const stopAt = now + Math.max(1.3, durationSec * 2.1);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(stopAt);
    osc2.stop(stopAt);
  }

  private scheduleNextNote(): void {
    if (!this.playing || this.customAudio) return;
    const beatMs = 465; // 舒缓优雅的冬夜节拍
    const ev = MELODY_SEQUENCE[this.stepIndex];
    this.stepIndex = (this.stepIndex + 1) % MELODY_SEQUENCE.length;

    const durSec = (ev.beats * beatMs) / 1000;
    if (ev.midi > 0) {
      this.triggerChime(ev.midi + 12, 0.42, durSec);
    }
    if (ev.bassMidi && ev.bassMidi > 0) {
      this.triggerChime(ev.bassMidi, 0.22, durSec * 1.6);
    }

    this.timerId = window.setTimeout(() => {
      this.scheduleNextNote();
    }, ev.beats * beatMs);
  }

  dispose(): void {
    this.detachAutoUnlock();
    this.pause();
    this.clearCustomAudio();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
