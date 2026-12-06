/**
 * Cross-browser Microphone Audio Capture Utility (16kHz Mono PCM WAV + Live Level Meter)
 *
 * Uses Web Audio API (AudioContext + AnalyserNode + PCM capture) to encode universal
 * 16kHz 16-bit mono WAV (`audio/wav`) that works consistently across Chrome, Safari,
 * iOS, Android, Firefox, Edge, and embedded iframes — with automatic fallback to
 * MediaRecorder when Web Audio capture is unavailable.
 */

export interface VoiceRecordingResult {
  blob: Blob;
  mimeType: string;
  durationSec: number;
  peakLevel: number;
}

const TARGET_SAMPLE_RATE = 16000;

function downsampleFloat32(
  chunks: Float32Array[],
  inputSampleRate: number,
  targetSampleRate: number
): Float32Array {
  let totalLength = 0;
  for (const c of chunks) totalLength += c.length;
  if (totalLength === 0) return new Float32Array(0);

  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  if (!inputSampleRate || inputSampleRate <= targetSampleRate) {
    return merged;
  }

  const ratio = inputSampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.floor(totalLength / ratio));
  const result = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const srcPos = i * ratio;
    const idx0 = Math.floor(srcPos);
    const idx1 = Math.min(idx0 + 1, totalLength - 1);
    const frac = srcPos - idx0;
    result[i] = merged[idx0] * (1 - frac) + merged[idx1] * frac;
  }
  return result;
}

function encodeWavFromFloat32(samples: Float32Array, sampleRate: number): Blob {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (byteOffset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(byteOffset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export function describeMicrophoneError(err: unknown, lang: "ar" | "en"): string {
  const name =
    err && typeof err === "object" && "name" in err ? String((err as { name?: string }).name) : "";
  const msg =
    err && typeof err === "object" && "message" in err
      ? String((err as { message?: string }).message).toLowerCase()
      : "";

  if (name === "NotAllowedError" || name === "PermissionDeniedError" || msg.includes("permission")) {
    return lang === "ar"
      ? "تم رفض صلاحية الميكروفون. يرجى السماح بالوصول للميكروفون من أيقونة القفل في شريط المتصفح ثم المحاولة مجدداً."
      : "Microphone permission was denied. Please allow microphone access in your browser address bar and try again.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return lang === "ar"
      ? "لم يتم العثور على ميكروفون متصل بهذا الجهاز. يرجى التأكد من توصيل الميكروفون وتفعيله في إعدادات النظام."
      : "No microphone device was found. Please connect or enable a microphone in your system settings.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return lang === "ar"
      ? "الميكروفون مستخدم حالياً من تطبيق آخر أو غير متاح للقراءة. أغلق التطبيق الآخر وحاول مجدداً."
      : "Your microphone is currently in use by another application. Close it and try again.";
  }
  if (name === "SecurityError" || (typeof window !== "undefined" && !window.isSecureContext)) {
    return lang === "ar"
      ? "يتطلب تسجيل الميكروفون اتصالاً آمناً (HTTPS) وسماح الإطار المضمن بالصوت."
      : "Microphone recording requires a secure (HTTPS) connection with microphone frame permission.";
  }
  return lang === "ar"
    ? "تعذر تشغيل الميكروفون حالياً. يرجى التأكد من منح صلاحية الميكروفون للمتصفح وإعادة المحاولة."
    : "Unable to start microphone recording right now. Please verify browser microphone permission and try again.";
}

export class VoiceRecorderController {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private silentGainNode: GainNode | null = null;
  private pcmChunks: Float32Array[] = [];
  private inputSampleRate = 48000;

  // Fallback MediaRecorder path if Web Audio API cannot initialize
  private mediaRecorder: MediaRecorder | null = null;
  private mediaChunks: Blob[] = [];
  private fallbackMime = "audio/webm";

  private levelTimerId: number | null = null;
  private startedAtMs = 0;
  private peakLevel = 0;
  private mode: "pcm" | "mediarecorder" | "idle" = "idle";

  async start(onLevel?: (level: number) => void): Promise<void> {
    this.cleanup();

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        typeof window !== "undefined" && !window.isSecureContext
          ? "SecurityError"
          : "NotSupportedError"
      );
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch (constraintErr) {
      const errName =
        constraintErr && typeof constraintErr === "object" && "name" in constraintErr
          ? String((constraintErr as { name?: string }).name)
          : "";
      if (errName === "OverconstrainedError" || errName === "TypeError") {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } else {
        throw constraintErr;
      }
    }

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      for (const t of stream.getTracks()) t.stop();
      const notFoundErr = new Error("No audio track");
      notFoundErr.name = "NotFoundError";
      throw notFoundErr;
    }

    this.stream = stream;
    this.startedAtMs = Date.now();
    this.peakLevel = 0;
    this.pcmChunks = [];
    this.mediaChunks = [];

    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (AudioCtxCtor) {
      try {
        const ctx = new AudioCtxCtor();
        if (ctx.state === "suspended") {
          await ctx.resume();
        }
        this.audioCtx = ctx;
        this.inputSampleRate = ctx.sampleRate || 48000;

        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.35;

        // ScriptProcessorNode captures raw mono PCM reliably across Chrome/Safari/Firefox/iframes
        const processor = ctx.createScriptProcessor(4096, 1, 1);
        const silentGain = ctx.createGain();
        silentGain.gain.value = 0;

        processor.onaudioprocess = (ev) => {
          if (this.mode !== "pcm") return;
          const input = ev.inputBuffer.getChannelData(0);
          if (!input || input.length === 0) return;

          // Copy buffer slice (browser reuses inputBuffer memory)
          const copy = new Float32Array(input.length);
          copy.set(input);
          this.pcmChunks.push(copy);

          // Track exact RMS level from captured audio frames
          let sumSq = 0;
          for (let i = 0; i < input.length; i++) {
            sumSq += input[i] * input[i];
          }
          const rms = Math.sqrt(sumSq / input.length);
          if (rms > this.peakLevel) {
            this.peakLevel = rms;
          }
        };

        source.connect(analyser);
        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(ctx.destination);

        this.sourceNode = source;
        this.analyserNode = analyser;
        this.processorNode = processor;
        this.silentGainNode = silentGain;
        this.mode = "pcm";

        if (onLevel) {
          const dataArray = new Uint8Array(analyser.fftSize);
          this.levelTimerId = window.setInterval(() => {
            if (!this.analyserNode) return;
            this.analyserNode.getByteTimeDomainData(dataArray);
            let sumSq = 0;
            for (let i = 0; i < dataArray.length; i++) {
              const norm = (dataArray[i] - 128) / 128;
              sumSq += norm * norm;
            }
            const rms = Math.sqrt(sumSq / dataArray.length);
            if (rms > this.peakLevel) this.peakLevel = rms;
            // Scale smoothly to 0..100 for UI meter
            const normalized = Math.min(100, Math.round(rms * 380));
            onLevel(normalized);
          }, 70);
        }
        return;
      } catch {
        // Fall through to MediaRecorder fallback cleanly
        this.teardownAudioGraph();
      }
    }

    // Fallback: MediaRecorder
    const preferredTypes = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/ogg;codecs=opus",
    ];
    const supportedMime =
      typeof MediaRecorder !== "undefined"
        ? preferredTypes.find((mt) => MediaRecorder.isTypeSupported(mt)) || ""
        : "";
    const recorder = supportedMime
      ? new MediaRecorder(stream, { mimeType: supportedMime })
      : new MediaRecorder(stream);

    this.fallbackMime = recorder.mimeType || supportedMime || "audio/webm";
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.mediaChunks.push(ev.data);
      }
    };
    this.mediaRecorder = recorder;
    this.mode = "mediarecorder";
    this.peakLevel = 0.05; // unknown amplitude in MediaRecorder fallback
    recorder.start(250);
  }

  async stop(): Promise<VoiceRecordingResult | null> {
    const durationSec = Math.max(0, (Date.now() - this.startedAtMs) / 1000);
    const peak = this.peakLevel;

    if (this.mode === "pcm") {
      this.mode = "idle";
      const chunks = [...this.pcmChunks];
      const sr = this.inputSampleRate;
      this.cleanup();

      const downsampled = downsampleFloat32(chunks, sr, TARGET_SAMPLE_RATE);
      if (downsampled.length === 0) return null;
      const wavBlob = encodeWavFromFloat32(downsampled, Math.min(sr, TARGET_SAMPLE_RATE));
      return {
        blob: wavBlob,
        mimeType: "audio/wav",
        durationSec,
        peakLevel: peak,
      };
    }

    if (this.mode === "mediarecorder" && this.mediaRecorder) {
      const rec = this.mediaRecorder;
      const mime = this.fallbackMime;
      this.mode = "idle";

      const resultBlob = await new Promise<Blob | null>((resolve) => {
        const finalize = () => {
          const chunks = [...this.mediaChunks];
          this.cleanup();
          if (chunks.length === 0) {
            resolve(null);
            return;
          }
          resolve(new Blob(chunks, { type: mime }));
        };

        if (rec.state === "inactive") {
          finalize();
          return;
        }
        rec.onstop = finalize;
        try {
          rec.requestData();
        } catch {
          // ignore if unsupported
        }
        rec.stop();
      });

      if (!resultBlob) return null;
      return {
        blob: resultBlob,
        mimeType: mime,
        durationSec,
        peakLevel: peak,
      };
    }

    this.cleanup();
    return null;
  }

  cancel(): void {
    this.mode = "idle";
    if (this.mediaRecorder && this.mediaRecorder.state !== "inactive") {
      try {
        this.mediaRecorder.onstop = null;
        this.mediaRecorder.stop();
      } catch {
        // ignore
      }
    }
    this.cleanup();
  }

  private teardownAudioGraph(): void {
    if (this.levelTimerId !== null) {
      window.clearInterval(this.levelTimerId);
      this.levelTimerId = null;
    }
    try {
      this.processorNode?.disconnect();
      this.sourceNode?.disconnect();
      this.analyserNode?.disconnect();
      this.silentGainNode?.disconnect();
    } catch {
      // ignore disconnect errors
    }
    if (this.processorNode) {
      this.processorNode.onaudioprocess = null;
    }
    this.processorNode = null;
    this.sourceNode = null;
    this.analyserNode = null;
    this.silentGainNode = null;
    if (this.audioCtx) {
      const ctx = this.audioCtx;
      this.audioCtx = null;
      if (ctx.state !== "closed") {
        void ctx.close().catch(() => {});
      }
    }
  }

  private cleanup(): void {
    this.teardownAudioGraph();
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.mediaRecorder = null;
    this.pcmChunks = [];
    this.mediaChunks = [];
  }
}
