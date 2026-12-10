import type { NotificationSoundType } from "../../shared/types";

const STORAGE_ENABLED_KEY = "wasit_notif_sound_enabled_v1";
const STORAGE_VOLUME_KEY = "wasit_notif_volume_v1";

export interface SoundEngineSnapshot {
  enabled: boolean;
  volume: number; // 0..100
  enforcedByOffice: boolean;
  unlocked: boolean;
}

type SoundListener = (snapshot: SoundEngineSnapshot) => void;

class WasitNotificationSoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private volume = 80;
  private enforcedByOffice = true;
  private unlocked = false;
  private autoUnlockInitialized = false;
  private lastPlayedAt = 0;
  private listeners = new Set<SoundListener>();

  constructor() {
    this.hydrateFromStorage();
  }

  private hydrateFromStorage() {
    if (typeof window === "undefined") return;
    try {
      const savedEnabled = window.localStorage.getItem(STORAGE_ENABLED_KEY);
      if (savedEnabled === "false") {
        this.enabled = false;
      } else {
        this.enabled = true;
      }
      const savedVol = window.localStorage.getItem(STORAGE_VOLUME_KEY);
      if (savedVol !== null) {
        const parsed = Number(savedVol);
        if (Number.isFinite(parsed)) {
          this.volume = Math.max(0, Math.min(100, Math.round(parsed)));
        }
      }
    } catch {
      this.enabled = true;
      this.volume = 80;
    }
  }

  private persistToStorage() {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(STORAGE_ENABLED_KEY, String(this.enabled));
      window.localStorage.setItem(STORAGE_VOLUME_KEY, String(this.volume));
    } catch {
      // ignore storage quota restrictions
    }
  }

  private emit() {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(snap);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  public getSnapshot(): SoundEngineSnapshot {
    return {
      enabled: this.enforcedByOffice ? true : this.enabled,
      volume: this.volume,
      enforcedByOffice: this.enforcedByOffice,
      unlocked: this.unlocked,
    };
  }

  public subscribe(listener: SoundListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public applyOfficePolicy(policy?: {
    enforceAllNotificationsSound?: boolean;
    defaultSoundVolume?: number;
  }) {
    if (!policy) return;
    let changed = false;
    if (typeof policy.enforceAllNotificationsSound === "boolean") {
      if (this.enforcedByOffice !== policy.enforceAllNotificationsSound) {
        this.enforcedByOffice = policy.enforceAllNotificationsSound;
        if (this.enforcedByOffice) {
          this.enabled = true;
        }
        changed = true;
      }
    }
    if (typeof policy.defaultSoundVolume === "number" && typeof window !== "undefined") {
      const hasUserCustomVol = window.localStorage.getItem(STORAGE_VOLUME_KEY) !== null;
      if (!hasUserCustomVol) {
        const clamped = Math.max(0, Math.min(100, Math.round(policy.defaultSoundVolume)));
        if (this.volume !== clamped) {
          this.volume = clamped;
          changed = true;
        }
      }
    }
    if (changed) this.emit();
  }

  public isEnabled(): boolean {
    return this.enforcedByOffice ? true : this.enabled;
  }

  public setEnabled(next: boolean): void {
    if (this.enforcedByOffice && !next) {
      // Office policy enforces audible alerts across all modules; keep enabled
      this.enabled = true;
      this.persistToStorage();
      this.emit();
      return;
    }
    this.enabled = next;
    this.persistToStorage();
    this.emit();
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(next: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(Number.isFinite(next) ? next : 80)));
    if (this.volume === clamped) return;
    this.volume = clamped;
    this.persistToStorage();
    this.emit();
  }

  private getOrCreateContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    return this.ctx;
  }

  public unlockAudio(): void {
    const ctx = this.getOrCreateContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      ctx
        .resume()
        .then(() => {
          if (!this.unlocked) {
            this.unlocked = true;
            this.emit();
          }
        })
        .catch(() => {
          // Will retry on next gesture
        });
    } else if (ctx.state === "running" && !this.unlocked) {
      this.unlocked = true;
      this.emit();
    }
  }

  public initAutoUnlock(): () => void {
    if (typeof window === "undefined") return () => {};
    if (this.autoUnlockInitialized) return () => {};
    this.autoUnlockInitialized = true;

    const handleGesture = () => {
      this.unlockAudio();
    };

    window.addEventListener("pointerdown", handleGesture, { passive: true });
    window.addEventListener("click", handleGesture, { passive: true });
    window.addEventListener("keydown", handleGesture, { passive: true });

    return () => {
      window.removeEventListener("pointerdown", handleGesture);
      window.removeEventListener("click", handleGesture);
      window.removeEventListener("keydown", handleGesture);
      this.autoUnlockInitialized = false;
    };
  }

  private scheduleNote(
    ctx: AudioContext,
    freq: number,
    startOffsetSec: number,
    durationSec: number,
    peakGain: number,
    wave: OscillatorType = "sine"
  ) {
    const now = ctx.currentTime + startOffsetSec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = wave;
    osc.frequency.setValueAtTime(freq, now);

    // Smooth attack & exponential decay to eliminate clicks/pops
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  /**
   * Plays a synthesized chime scaled by the user's volume (0..100).
   * - standard: clean warm 2-note chime (C5 -> E5)
   * - urgent: attention-grabbing double-chime (G5 -> C6, pause, G5 -> C6)
   * - reminder: melodic 3-note bell arpeggio (E5 -> G#5 -> B5)
   */
  public playChime(type: NotificationSoundType = "standard", options?: { force?: boolean }): boolean {
    const force = Boolean(options?.force);
    if (!force && !this.isEnabled()) return false;

    const effectiveVol = force && this.volume === 0 ? 0.5 : this.volume / 100;
    if (effectiveVol <= 0) return false;

    const nowMs = Date.now();
    // Prevent overlapping blasts if multiple alerts land within 250ms (unless forced test)
    if (!force && nowMs - this.lastPlayedAt < 250) return false;
    this.lastPlayedAt = nowMs;

    const ctx = this.getOrCreateContext();
    if (!ctx) return false;

    const runSynthesis = () => {
      const baseGain = 0.28 * effectiveVol;
      if (type === "urgent") {
        // Double-chime: G5 -> C6, brief pause, G5 -> C6
        this.scheduleNote(ctx, 783.99, 0.0, 0.16, baseGain * 1.15, "triangle");
        this.scheduleNote(ctx, 1046.5, 0.13, 0.22, baseGain * 1.2, "sine");
        this.scheduleNote(ctx, 783.99, 0.36, 0.16, baseGain * 1.15, "triangle");
        this.scheduleNote(ctx, 1046.5, 0.49, 0.28, baseGain * 1.2, "sine");
      } else if (type === "reminder") {
        // Melodic 3-note bell: E5 -> G#5 -> B5
        this.scheduleNote(ctx, 659.25, 0.0, 0.22, baseGain * 1.0, "sine");
        this.scheduleNote(ctx, 830.61, 0.15, 0.24, baseGain * 1.05, "sine");
        this.scheduleNote(ctx, 987.77, 0.31, 0.38, baseGain * 1.15, "triangle");
      } else {
        // Clean standard 2-note chime: C5 -> E5
        this.scheduleNote(ctx, 523.25, 0.0, 0.2, baseGain * 0.95, "sine");
        this.scheduleNote(ctx, 659.25, 0.14, 0.3, baseGain * 1.05, "triangle");
      }
    };

    if (ctx.state === "suspended") {
      ctx
        .resume()
        .then(() => {
          this.unlocked = true;
          this.emit();
          runSynthesis();
        })
        .catch(() => {
          // Browser blocked before first user gesture
        });
      return true;
    }

    if (!this.unlocked && ctx.state === "running") {
      this.unlocked = true;
      this.emit();
    }
    runSynthesis();
    return true;
  }
}

export const wasitSoundEngine = new WasitNotificationSoundEngine();
