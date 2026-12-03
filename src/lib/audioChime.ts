// Browser-safe synthesized audio notification chime via Web Audio API (zero external audio files).
const MUTE_STORAGE_KEY = "wasit_finance_audio_muted";

export function getFinanceAudioMuted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setFinanceAudioMuted(muted: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? "1" : "0");
  } catch {
    // ignore storage quota errors
  }
}

export type FinanceChimeTone = "payment" | "alert" | "urgent";

export function playFinanceNotificationChime(tone: FinanceChimeTone = "payment"): boolean {
  if (typeof window === "undefined") return false;
  if (getFinanceAudioMuted()) return false;

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;

  try {
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {
        // Autoplay restriction until user gesture — safely ignored
      });
    }

    const now = ctx.currentTime;
    const notes: Array<{ freq: number; start: number; dur: number; vol: number }> =
      tone === "urgent"
        ? [
            { freq: 880, start: 0, dur: 0.12, vol: 0.14 },
            { freq: 659.25, start: 0.14, dur: 0.14, vol: 0.14 },
            { freq: 880, start: 0.3, dur: 0.18, vol: 0.14 },
          ]
        : tone === "alert"
        ? [
            { freq: 698.46, start: 0, dur: 0.13, vol: 0.12 },
            { freq: 880, start: 0.14, dur: 0.18, vol: 0.12 },
          ]
        : [
            { freq: 587.33, start: 0, dur: 0.11, vol: 0.12 },
            { freq: 880, start: 0.11, dur: 0.22, vol: 0.13 },
          ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = tone === "urgent" ? "triangle" : "sine";
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(n.vol, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.03);
    }

    window.setTimeout(() => {
      ctx.close().catch(() => {
        // ignore close errors
      });
    }, 900);
    return true;
  } catch {
    return false;
  }
}

export function playSupportNotificationChime(
  tone: "urgent" | "reply" = "urgent",
  enabled = true
): boolean {
  if (!enabled) return false;
  return playFinanceNotificationChime(tone === "urgent" ? "urgent" : "alert");
}
