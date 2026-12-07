import { afterEach, describe, expect, it, vi } from 'vitest';
import { MusicBoxPlayer } from '../src/audio/MusicBoxPlayer';

type ListenerMap = Map<string, Set<EventListener>>;

function createMockWindow() {
  const listeners: ListenerMap = new Map();
  const win = {
    addEventListener: vi.fn((type: string, fn: EventListener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: EventListener) => {
      listeners.get(type)?.delete(fn);
    }),
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    dispatch(type: string) {
      for (const fn of Array.from(listeners.get(type) ?? [])) {
        fn({ type } as Event);
      }
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
  return win;
}

class FakeAudioContext {
  state: AudioContextState = 'suspended';
  currentTime = 0;
  destination = {};
  onstatechange: (() => void) | null = null;
  resumeCalls = 0;
  private allowResume = false;

  unlockOnNextResume(): void {
    this.allowResume = true;
  }

  resume(): Promise<void> {
    this.resumeCalls += 1;
    if (!this.allowResume) {
      // 模拟真实 Chrome/Safari 无用户手势时 resume() 永久悬起（pending）的行为
      return new Promise(() => {});
    }
    this.state = 'running';
    this.onstatechange?.();
    return Promise.resolve();
  }

  createGain() {
    return {
      gain: {
        value: 0.0001,
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    };
  }

  createBiquadFilter() {
    return { type: 'lowpass', frequency: { value: 3600 }, connect: vi.fn() };
  }

  createDelay() {
    return { delayTime: { value: 0.28 }, connect: vi.fn() };
  }

  createOscillator() {
    return {
      type: 'sine',
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
  }

  createBuffer() {
    return {};
  }

  createBufferSource() {
    return { buffer: null, connect: vi.fn(), start: vi.fn() };
  }

  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
}

describe('MusicBoxPlayer 真实浏览器 Autoplay 解锁', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    (globalThis as unknown as { window: unknown }).window = originalWindow;
  });

  it('无手势时 resume() 永久 pending 不会阻断监听器注册，首次 click 即同步解锁播放并清理监听器', async () => {
    let createdCtx: FakeAudioContext | null = null;
    const mockWin = createMockWindow();
    (mockWin as unknown as { AudioContext: unknown }).AudioContext = class extends FakeAudioContext {
      constructor() {
        super();
        createdCtx = this;
      }
    };
    (globalThis as unknown as { window: unknown }).window = mockWin;

    const player = new MusicBoxPlayer();
    player.enableAutoPlayLoop();

    // 1. 真实浏览器未交互前：处于未播放态，但解锁监听器必须立刻注册成功（且不监听 wheel）
    expect(player.isPlaying()).toBe(false);
    expect(mockWin.listenerCount('pointerdown')).toBe(1);
    expect(mockWin.listenerCount('click')).toBe(1);
    expect(mockWin.listenerCount('touchend')).toBe(1);
    expect(mockWin.listenerCount('keydown')).toBe(1);
    expect(mockWin.listenerCount('wheel')).toBe(0);

    // 2. 如果某次事件未成功激活音频（仍为 suspended），监听器不得提前解绑
    mockWin.dispatch('pointerdown');
    expect(player.isPlaying()).toBe(false);
    expect(mockWin.listenerCount('click')).toBe(1);

    // 3. 真实用户点击触发同步 resume() 激活后，立即进入播放态并解绑全部解锁监听器
    createdCtx!.unlockOnNextResume();
    mockWin.dispatch('click');
    await Promise.resolve();

    expect(player.isPlaying()).toBe(true);
    expect(mockWin.listenerCount('pointerdown')).toBe(0);
    expect(mockWin.listenerCount('click')).toBe(0);
    expect(mockWin.listenerCount('touchend')).toBe(0);
    expect(mockWin.listenerCount('keydown')).toBe(0);

    player.dispose();
  });
});
