import type { WakeSoundPreset } from "../types/priyu";

let wakeSuppressUntil = 0;

export function isWakeSoundSuppressing(): boolean {
  return Date.now() < wakeSuppressUntil;
}

export async function playWakeSignature(options: {
  preset: WakeSoundPreset;
  volume: number; // 0..100
  muted: boolean;
  enabled: boolean;
  customAudioDataUrl?: string | null;
}): Promise<void> {
  if (!options.enabled || options.muted || options.volume <= 0) return;

  // Suppress microphone wake-word detection during playback + brief tail to prevent self-triggering
  wakeSuppressUntil = Date.now() + 750;
  const gainScale = Math.max(0, Math.min(1, options.volume / 100)) * 0.28;

  if (options.preset === "custom" && options.customAudioDataUrl) {
    try {
      const audio = new Audio(options.customAudioDataUrl);
      audio.volume = Math.max(0, Math.min(1, options.volume / 100));
      await audio.play();
      return;
    } catch {
      // Fall through to synthesized crystal cue if custom audio fails
    }
  }

  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) return;
  const ctx = new AudioCtx();

  try {
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.connect(ctx.destination);

    if (options.preset === "pulse") {
      // Soft spatial low-mid resonance pulse (280ms)
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(680, now + 0.14);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.27);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1400, now);

      master.gain.linearRampToValueAtTime(gainScale * 0.85, now + 0.025);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 0.29);

      osc.connect(filter);
      filter.connect(master);
      osc.start(now);
      osc.stop(now + 0.31);
    } else if (options.preset === "whisper") {
      // Ultra-minimal soft harmonic tick (210ms)
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(980, now);
      osc.frequency.exponentialRampToValueAtTime(1320, now + 0.11);

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1250, now);
      filter.Q.setValueAtTime(3.0, now);

      master.gain.linearRampToValueAtTime(gainScale * 0.65, now + 0.015);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

      osc.connect(filter);
      filter.connect(master);
      osc.start(now);
      osc.stop(now + 0.24);
    } else {
      // Default "crystal": Original futuristic glass-like transient + subtle spatial shimmer (270ms)
      const oscA = ctx.createOscillator();
      oscA.type = "sine";
      oscA.frequency.setValueAtTime(1180, now);
      oscA.frequency.exponentialRampToValueAtTime(1760, now + 0.065);

      const oscB = ctx.createOscillator();
      oscB.type = "sine";
      oscB.frequency.setValueAtTime(590, now + 0.03);
      oscB.frequency.exponentialRampToValueAtTime(880, now + 0.22);

      const gA = ctx.createGain();
      gA.gain.setValueAtTime(0.0001, now);
      gA.gain.linearRampToValueAtTime(gainScale * 0.75, now + 0.012);
      gA.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

      const gB = ctx.createGain();
      gB.gain.setValueAtTime(0.0001, now + 0.025);
      gB.gain.linearRampToValueAtTime(gainScale * 0.48, now + 0.07);
      gB.gain.exponentialRampToValueAtTime(0.0001, now + 0.29);

      oscA.connect(gA);
      gA.connect(master);
      oscB.connect(gB);
      gB.connect(master);
      master.gain.setValueAtTime(1, now);

      oscA.start(now);
      oscA.stop(now + 0.2);
      oscB.start(now + 0.025);
      oscB.stop(now + 0.31);
    }

    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 520);
  } catch {
    ctx.close().catch(() => {});
  }
}
