/**
 * Background Keep-Alive & Unthrottled Web Worker Timer Service
 *
 * Prevents desktop and mobile browsers from throttling or pausing trading loops,
 * market heartbeats, and SMC analysis when the tab/window is minimized or backgrounded:
 *  1. Dedicated inline Blob Web Worker scheduler for setInterval / setTimeout (exempt
 *     from main-thread 1Hz / 60s background timer throttling).
 *  2. Inaudible looping PCM WAV <audio> element + ultra-silent Web Audio gain node
 *     (only active while auto-trading is ON) to prevent tab freezing/suspension on
 *     Chromium (desktop & Android) and Safari (macOS & iOS).
 *  3. Screen Wake Lock API (re-acquired on visibility restore while auto-trading).
 *  4. Web Locks API exclusive pending lock to discourage tab discarding/freezing.
 */

type TimerCallback = () => void;

class WorkerTimerScheduler {
  private worker: Worker | null = null;
  private workerFailed = false;
  private nextId = 1;
  private callbacks = new Map<number, { fn: TimerCallback; isInterval: boolean; nativeId?: ReturnType<typeof setTimeout> }>();

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker;
    if (this.workerFailed || typeof window === 'undefined' || typeof Worker === 'undefined' || typeof Blob === 'undefined') {
      return null;
    }

    try {
      const workerCode = `
        const timers = new Map();
        self.onmessage = function(e) {
          const msg = e.data;
          if (!msg || typeof msg !== 'object') return;
          if (msg.cmd === 'setInterval') {
            if (timers.has(msg.id)) clearInterval(timers.get(msg.id));
            const handle = setInterval(function() {
              self.postMessage({ id: msg.id });
            }, Math.max(10, msg.delay || 10));
            timers.set(msg.id, { handle: handle, isInterval: true });
          } else if (msg.cmd === 'setTimeout') {
            if (timers.has(msg.id)) clearTimeout(timers.get(msg.id));
            const handle = setTimeout(function() {
              timers.delete(msg.id);
              self.postMessage({ id: msg.id });
            }, Math.max(0, msg.delay || 0));
            timers.set(msg.id, { handle: handle, isInterval: false });
          } else if (msg.cmd === 'clear') {
            const entry = timers.get(msg.id);
            if (entry) {
              if (entry.isInterval) clearInterval(entry.handle);
              else clearTimeout(entry.handle);
              timers.delete(msg.id);
            }
          }
        };
      `;
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      const worker = new Worker(url);
      URL.revokeObjectURL(url);

      worker.onmessage = (event: MessageEvent<{ id?: number }>) => {
        const id = event.data?.id;
        if (typeof id !== 'number') return;
        const entry = this.callbacks.get(id);
        if (!entry) return;
        if (!entry.isInterval) {
          this.callbacks.delete(id);
        }
        try {
          entry.fn();
        } catch (err) {
          console.error('[WorkerTimer] Callback error:', err);
        }
      };

      worker.onerror = () => {
        this.workerFailed = true;
        try {
          worker.terminate();
        } catch {}
        this.worker = null;
        this.migrateToNativeTimers();
      };

      this.worker = worker;
      return worker;
    } catch {
      this.workerFailed = true;
      return null;
    }
  }

  private migrateToNativeTimers(): void {
    // Only pending callbacks stay in map; we don't store original delay to stay minimal,
    // so new calls cleanly fall back to native timers and in-flight one-shots fire promptly.
    for (const [id, entry] of this.callbacks.entries()) {
      if (!entry.nativeId && !entry.isInterval) {
        entry.nativeId = setTimeout(() => {
          this.callbacks.delete(id);
          try {
            entry.fn();
          } catch {}
        }, 0);
      }
    }
  }

  public setInterval(fn: TimerCallback, delayMs: number): () => void {
    const id = this.nextId++;
    const safeDelay = Math.max(10, Math.floor(delayMs));
    const worker = this.ensureWorker();

    if (worker) {
      this.callbacks.set(id, { fn, isInterval: true });
      try {
        worker.postMessage({ cmd: 'setInterval', id, delay: safeDelay });
        return () => this.clear(id);
      } catch {
        this.callbacks.delete(id);
      }
    }

    const nativeId = setInterval(() => {
      try {
        fn();
      } catch (err) {
        console.error('[Timer] Interval error:', err);
      }
    }, safeDelay);
    this.callbacks.set(id, { fn, isInterval: true, nativeId });
    return () => this.clear(id);
  }

  public setTimeout(fn: TimerCallback, delayMs: number): () => void {
    const id = this.nextId++;
    const safeDelay = Math.max(0, Math.floor(delayMs));
    const worker = this.ensureWorker();

    if (worker) {
      this.callbacks.set(id, { fn, isInterval: false });
      try {
        worker.postMessage({ cmd: 'setTimeout', id, delay: safeDelay });
        return () => this.clear(id);
      } catch {
        this.callbacks.delete(id);
      }
    }

    const nativeId = setTimeout(() => {
      this.callbacks.delete(id);
      try {
        fn();
      } catch (err) {
        console.error('[Timer] Timeout error:', err);
      }
    }, safeDelay);
    this.callbacks.set(id, { fn, isInterval: false, nativeId });
    return () => this.clear(id);
  }

  private clear(id: number): void {
    const entry = this.callbacks.get(id);
    if (!entry) return;
    this.callbacks.delete(id);
    if (entry.nativeId !== undefined) {
      if (entry.isInterval) clearInterval(entry.nativeId);
      else clearTimeout(entry.nativeId);
    } else if (this.worker) {
      try {
        this.worker.postMessage({ cmd: 'clear', id });
      } catch {}
    }
  }
}

const scheduler = new WorkerTimerScheduler();

/**
 * Unthrottled interval backed by a dedicated Web Worker (falls back to native setInterval).
 * Returns a cancel function.
 */
export function bgSetInterval(fn: TimerCallback, delayMs: number): () => void {
  return scheduler.setInterval(fn, delayMs);
}

/**
 * Unthrottled timeout backed by a dedicated Web Worker (falls back to native setTimeout).
 * Returns a cancel function.
 */
export function bgSetTimeout(fn: TimerCallback, delayMs: number): () => void {
  return scheduler.setTimeout(fn, delayMs);
}

/**
 * Unthrottled Promise delay backed by the dedicated Web Worker.
 */
export function bgSleep(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    scheduler.setTimeout(resolve, delayMs);
  });
}

// --- Silent WAV builder (1 second of digital silence, 8kHz mono 8-bit PCM) ---
function createSilentWavUrl(): string | null {
  try {
    const sampleRate = 8000;
    const numSamples = sampleRate; // 1.0s loop
    const buffer = new ArrayBuffer(44 + numSamples);
    const view = new DataView(buffer);

    const writeString = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + numSamples, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // PCM format
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate, true); // Byte rate
    view.setUint16(32, 1, true); // Block align
    view.setUint16(34, 8, true); // 8-bit unsigned PCM
    writeString(36, 'data');
    view.setUint32(40, numSamples, true);

    // 0x80 is exact digital zero (complete silence) in unsigned 8-bit PCM
    const data = new Uint8Array(buffer, 44);
    data.fill(128);

    const blob = new Blob([buffer], { type: 'audio/wav' });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

class BackgroundKeepAliveManager {
  private active = false;
  private audioEl: HTMLAudioElement | null = null;
  private silentWavUrl: string | null = null;
  private audioCtx: AudioContext | null = null;
  private wakeLock: any = null;
  private webLockResolver: (() => void) | null = null;
  private gestureListenerAttached = false;
  private visibilityListenerAttached = false;

  private readonly handleUserGesture = () => {
    if (!this.active) {
      this.detachGestureListeners();
      return;
    }
    this.startSilentAudio();
    this.acquireWakeLock();
  };

  private readonly handleVisibilityChange = () => {
    if (!this.active) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.acquireWakeLock();
      this.startSilentAudio();
    } else if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
  };

  public enable(): void {
    if (typeof window === 'undefined') return;
    const wasActive = this.active;
    this.active = true;

    this.startSilentAudio();
    this.acquireWakeLock();
    this.acquireWebLock();

    if (!this.visibilityListenerAttached && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      window.addEventListener('pageshow', this.handleVisibilityChange);
      this.visibilityListenerAttached = true;
    }

    if (!wasActive) {
      this.attachGestureListeners();
    }
  }

  public disable(): void {
    this.active = false;
    this.detachGestureListeners();

    if (this.visibilityListenerAttached && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      window.removeEventListener('pageshow', this.handleVisibilityChange);
      this.visibilityListenerAttached = false;
    }

    this.stopSilentAudio();
    this.releaseWakeLock();
    this.releaseWebLock();
  }

  private attachGestureListeners(): void {
    if (this.gestureListenerAttached || typeof window === 'undefined') return;
    window.addEventListener('pointerdown', this.handleUserGesture, { passive: true });
    window.addEventListener('touchstart', this.handleUserGesture, { passive: true });
    window.addEventListener('keydown', this.handleUserGesture, { passive: true });
    this.gestureListenerAttached = true;
  }

  private detachGestureListeners(): void {
    if (!this.gestureListenerAttached || typeof window === 'undefined') return;
    window.removeEventListener('pointerdown', this.handleUserGesture);
    window.removeEventListener('touchstart', this.handleUserGesture);
    window.removeEventListener('keydown', this.handleUserGesture);
    this.gestureListenerAttached = false;
  }

  private startSilentAudio(): void {
    if (!this.active || typeof document === 'undefined') return;

    // 1. Looping inaudible HTML5 <audio> element (keeps Android Chrome & iOS Safari sockets alive)
    try {
      if (!this.silentWavUrl) {
        this.silentWavUrl = createSilentWavUrl();
      }
      if (this.silentWavUrl && !this.audioEl) {
        const audio = document.createElement('audio');
        audio.src = this.silentWavUrl;
        audio.loop = true;
        audio.preload = 'auto';
        audio.setAttribute('playsinline', '');
        audio.setAttribute('webkit-playsinline', '');
        audio.volume = 0.001; // Must remain unmuted with >0 volume for browser throttling exemption; PCM samples are 100% digital silence
        this.audioEl = audio;
      }
      if (this.audioEl && this.audioEl.paused) {
        const playPromise = this.audioEl.play();
        if (playPromise && typeof playPromise.then === 'function') {
          playPromise
            .then(() => {
              // Successfully playing — remove fallback gesture unlock if AudioContext is also running
              if (!this.audioCtx || this.audioCtx.state === 'running') {
                this.detachGestureListeners();
              }
            })
            .catch(() => {
              // Autoplay blocked prior to gesture; keep gesture listener armed
              this.attachGestureListeners();
            });
        }
      }
    } catch {}

    // 2. Ultra-silent Web Audio buffer loop (exempts desktop Chromium from Intensive Wake-Up Throttling)
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        if (!this.audioCtx) {
          const ctx = new AudioCtx();
          const silentBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
          const source = ctx.createBufferSource();
          source.buffer = silentBuffer;
          source.loop = true;
          const gain = ctx.createGain();
          gain.gain.value = 0.00001;
          source.connect(gain);
          gain.connect(ctx.destination);
          source.start();
          this.audioCtx = ctx;
        }
        if (this.audioCtx.state === 'suspended') {
          this.audioCtx.resume().catch(() => {
            this.attachGestureListeners();
          });
        }
      }
    } catch {}
  }

  private stopSilentAudio(): void {
    try {
      if (this.audioEl) {
        this.audioEl.pause();
        this.audioEl.currentTime = 0;
      }
    } catch {}

    try {
      if (this.audioCtx && this.audioCtx.state === 'running') {
        this.audioCtx.suspend().catch(() => {});
      }
    } catch {}
  }

  private acquireWakeLock(): void {
    if (!this.active || typeof navigator === 'undefined') return;
    const wl = (navigator as unknown as { wakeLock?: { request: (type: 'screen') => Promise<any> } }).wakeLock;
    if (!wl || this.wakeLock) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;

    wl.request('screen')
      .then((sentinel) => {
        if (!this.active) {
          sentinel.release().catch(() => {});
          return;
        }
        this.wakeLock = sentinel;
        sentinel.addEventListener?.('release', () => {
          if (this.wakeLock === sentinel) {
            this.wakeLock = null;
          }
        });
      })
      .catch(() => {
        // Wake lock unsupported or denied by OS battery mode
      });
  }

  private releaseWakeLock(): void {
    if (!this.wakeLock) return;
    const sentinel = this.wakeLock;
    this.wakeLock = null;
    try {
      sentinel.release().catch(() => {});
    } catch {}
  }

  private acquireWebLock(): void {
    if (!this.active || this.webLockResolver || typeof navigator === 'undefined') return;
    const locks = (navigator as unknown as { locks?: { request: (name: string, opts: { ifAvailable?: boolean }, cb: (lock: unknown) => Promise<void>) => Promise<void> } }).locks;
    if (!locks) return;

    locks
      .request('deriv_autotrader_keepalive', { ifAvailable: true }, (lock) => {
        if (!lock || !this.active) return Promise.resolve();
        return new Promise<void>((resolve) => {
          this.webLockResolver = resolve;
        });
      })
      .catch(() => {});
  }

  private releaseWebLock(): void {
    if (!this.webLockResolver) return;
    const resolve = this.webLockResolver;
    this.webLockResolver = null;
    try {
      resolve();
    } catch {}
  }
}

const keepAliveManager = new BackgroundKeepAliveManager();

/**
 * Enable background execution protections (silent media exemption, Wake Lock, Web Lock)
 * while Auto-Trading is active. Safe to call repeatedly.
 */
export function enableBackgroundKeepAlive(): void {
  keepAliveManager.enable();
}

/**
 * Release background execution protections when Auto-Trading stops or the user logs out.
 */
export function disableBackgroundKeepAlive(): void {
  keepAliveManager.disable();
}
