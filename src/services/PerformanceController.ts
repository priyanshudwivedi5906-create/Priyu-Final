import { priyuAudio } from "./audioEngine";
import type {
  AvatarEmotion,
  AvatarExpressionHint,
  AvatarSettingsConfig,
  CoreRuntimeState,
  ExpressionClipKey,
  FacialBlendshapes,
  VisemeId,
} from "../types/priyu";

export function createNeutralBlendshapes(): FacialBlendshapes {
  return {
    eyeBlinkLeft: 0,
    eyeBlinkRight: 0,
    eyeSquintLeft: 0,
    eyeSquintRight: 0,
    eyeWideLeft: 0,
    eyeWideRight: 0,
    browInnerUp: 0,
    browDownLeft: 0,
    browDownRight: 0,
    browOuterUpLeft: 0,
    browOuterUpRight: 0,
    cheekSquintLeft: 0,
    cheekSquintRight: 0,
    noseSneerLeft: 0,
    noseSneerRight: 0,
    jawOpen: 0,
    mouthClose: 0,
    mouthSmileLeft: 0,
    mouthSmileRight: 0,
    mouthFrownLeft: 0,
    mouthFrownRight: 0,
    mouthPucker: 0,
    mouthFunnel: 0,
    mouthPressLeft: 0,
    mouthPressRight: 0,
  };
}

export interface PerformanceSnapshot {
  emotion: AvatarEmotion;
  cue: string | null;
  cueWeight: number;
  phase: "onset" | "peak" | "hold" | "release" | "baseline";
  viseme: VisemeId;
  speechEnergy: number;
  isSpeaking: boolean;
  isListening: boolean;
  elapsedSpeechMs: number;
  gazeX: number;
  gazeY: number;
  headPitchDeg: number;
  headYawDeg: number;
  headRollDeg: number;
  recommendedClip: ExpressionClipKey;
  blendshapes: FacialBlendshapes;
}

// Coordinated anatomical emotion presets (never isolated fake single-muscle moves)
const EMOTION_BLENDS: Record<AvatarEmotion, Partial<FacialBlendshapes>> = {
  idle: {
    mouthSmileLeft: 0.08,
    mouthSmileRight: 0.08,
    eyeSquintLeft: 0.03,
    eyeSquintRight: 0.03,
  },
  listening: {
    browInnerUp: 0.14,
    browOuterUpLeft: 0.08,
    browOuterUpRight: 0.08,
    eyeWideLeft: 0.1,
    eyeWideRight: 0.1,
    mouthSmileLeft: 0.12,
    mouthSmileRight: 0.12,
    cheekSquintLeft: 0.06,
    cheekSquintRight: 0.06,
  },
  thinking: {
    browInnerUp: 0.22,
    browDownLeft: 0.12,
    browDownRight: 0.06,
    eyeSquintLeft: 0.1,
    eyeSquintRight: 0.06,
    mouthPressLeft: 0.18,
    mouthPressRight: 0.1,
    mouthPucker: 0.12,
  },
  speaking: {
    browInnerUp: 0.08,
    mouthSmileLeft: 0.14,
    mouthSmileRight: 0.14,
    cheekSquintLeft: 0.08,
    cheekSquintRight: 0.08,
  },
  laughing: {
    eyeSquintLeft: 0.72,
    eyeSquintRight: 0.72,
    cheekSquintLeft: 0.88,
    cheekSquintRight: 0.88,
    mouthSmileLeft: 0.92,
    mouthSmileRight: 0.92,
    browOuterUpLeft: 0.2,
    browOuterUpRight: 0.2,
    noseSneerLeft: 0.18,
    noseSneerRight: 0.18,
    jawOpen: 0.34,
  },
  surprised: {
    browInnerUp: 0.78,
    browOuterUpLeft: 0.72,
    browOuterUpRight: 0.72,
    eyeWideLeft: 0.82,
    eyeWideRight: 0.82,
    jawOpen: 0.32,
    mouthFunnel: 0.26,
  },
  playful: {
    browOuterUpLeft: 0.32,
    browDownRight: 0.18,
    cheekSquintLeft: 0.44,
    cheekSquintRight: 0.32,
    mouthSmileLeft: 0.62,
    mouthSmileRight: 0.42,
    eyeSquintLeft: 0.22,
    eyeSquintRight: 0.12,
  },
  comforting: {
    browInnerUp: 0.32,
    eyeSquintLeft: 0.16,
    eyeSquintRight: 0.16,
    cheekSquintLeft: 0.24,
    cheekSquintRight: 0.24,
    mouthSmileLeft: 0.34,
    mouthSmileRight: 0.34,
  },
  performing: {
    browInnerUp: 0.28,
    browOuterUpLeft: 0.16,
    browOuterUpRight: 0.16,
    eyeSquintLeft: 0.14,
    eyeSquintRight: 0.14,
    mouthSmileLeft: 0.1,
    mouthSmileRight: 0.1,
  },
  sleeping: {
    eyeBlinkLeft: 0.96,
    eyeBlinkRight: 0.96,
    mouthSmileLeft: 0.05,
    mouthSmileRight: 0.05,
  },
  mic_off: {
    mouthSmileLeft: 0.04,
    mouthSmileRight: 0.04,
  },
  irritated: {
    browDownLeft: 0.58,
    browDownRight: 0.58,
    eyeSquintLeft: 0.34,
    eyeSquintRight: 0.34,
    noseSneerLeft: 0.24,
    noseSneerRight: 0.24,
    mouthFrownLeft: 0.28,
    mouthFrownRight: 0.28,
    mouthPressLeft: 0.32,
    mouthPressRight: 0.32,
  },
  shy: {
    browInnerUp: 0.22,
    eyeSquintLeft: 0.28,
    eyeSquintRight: 0.28,
    cheekSquintLeft: 0.54,
    cheekSquintRight: 0.54,
    mouthSmileLeft: 0.48,
    mouthSmileRight: 0.4,
    mouthPressLeft: 0.22,
    mouthPressRight: 0.22,
  },
  sad: {
    browInnerUp: 0.64,
    browDownLeft: 0.12,
    browDownRight: 0.12,
    mouthFrownLeft: 0.56,
    mouthFrownRight: 0.56,
    eyeSquintLeft: 0.14,
    eyeSquintRight: 0.14,
  },
  curious: {
    browInnerUp: 0.26,
    browOuterUpRight: 0.48,
    eyeWideLeft: 0.26,
    eyeWideRight: 0.34,
    mouthSmileLeft: 0.14,
    mouthSmileRight: 0.18,
  },
};

// Hindi/Hinglish/English coarticulated viseme shapes mapped strictly to anatomical blendshapes
const VISEME_BLENDS: Record<VisemeId, Partial<FacialBlendshapes>> = {
  rest: {},
  A: { jawOpen: 0.68, mouthSmileLeft: 0.08, mouthSmileRight: 0.08 },
  E: { jawOpen: 0.34, mouthSmileLeft: 0.32, mouthSmileRight: 0.32 },
  I: { jawOpen: 0.18, mouthSmileLeft: 0.44, mouthSmileRight: 0.44 },
  O: { jawOpen: 0.46, mouthFunnel: 0.72, mouthPucker: 0.34 },
  U: { jawOpen: 0.22, mouthFunnel: 0.42, mouthPucker: 0.82 },
  MBP: { jawOpen: 0.02, mouthClose: 0.92, mouthPressLeft: 0.86, mouthPressRight: 0.86 },
  FV: { jawOpen: 0.12, mouthClose: 0.28, mouthPressLeft: 0.38, mouthPressRight: 0.38 },
  SShCh: { jawOpen: 0.14, mouthFunnel: 0.26, mouthSmileLeft: 0.16, mouthSmileRight: 0.16 },
  TDRL: { jawOpen: 0.28, mouthSmileLeft: 0.08, mouthSmileRight: 0.08 },
};

// Indian micro-expression cues (Section 8)
const INDIAN_MICRO_CUES: Array<{
  pattern: RegExp;
  cue: string;
  emotion: AvatarEmotion;
  tier: "micro" | "mini" | "mega";
  holdMs: number;
  headRoll: number;
  headPitch: number;
  gazeX: number;
  gazeY: number;
}> = [
  { pattern: /(haww+|hawww+|ek minute|aisa kaise)/i, cue: "Haww!", emotion: "surprised", tier: "mini", holdMs: 2200, headRoll: -2.2, headPitch: -1.8, gazeX: 0, gazeY: -0.1 },
  { pattern: /(hahaha|hehe|khilkhila|hass\s*rahi|lol)/i, cue: "Hahaha!", emotion: "laughing", tier: "mega", holdMs: 3200, headRoll: 3.1, headPitch: 1.5, gazeX: 0.08, gazeY: 0.06 },
  { pattern: /(hihihi|giggle)/i, cue: "Hihihi!", emotion: "laughing", tier: "mini", holdMs: 2400, headRoll: 2.5, headPitch: 1.0, gazeX: 0.18, gazeY: 0.1 },
  { pattern: /(aap bhi na|sharma|blush)/i, cue: "Aap bhi na!", emotion: "shy", tier: "mini", holdMs: 2800, headRoll: 3.4, headPitch: 1.8, gazeX: 0.32, gazeY: 0.24 },
  { pattern: /(bhak+|nautanki|badmash|hero mat)/i, cue: "Bhak!", emotion: "playful", tier: "mini", holdMs: 2400, headRoll: -2.8, headPitch: -0.8, gazeX: -0.14, gazeY: -0.04 },
  { pattern: /(hatt na|hat\s*na)/i, cue: "Hatt na!", emotion: "shy", tier: "mini", holdMs: 2400, headRoll: 3.0, headPitch: 1.4, gazeX: 0.28, gazeY: 0.18 },
  { pattern: /(uff+|uf+|ufff|hadd hoti)/i, cue: "Uff!", emotion: "irritated", tier: "mini", holdMs: 2200, headRoll: -1.8, headPitch: 1.6, gazeX: 0.1, gazeY: -0.12 },
  { pattern: /(ouch+|aaiye|darda)/i, cue: "Ouch!", emotion: "surprised", tier: "micro", holdMs: 1400, headRoll: -1.6, headPitch: 0.8, gazeX: 0, gazeY: 0 },
  { pattern: /(achha\?!|sach mein\?|sachi\?)/i, cue: "Achha?!", emotion: "curious", tier: "micro", holdMs: 2100, headRoll: 2.4, headPitch: -1.2, gazeX: -0.08, gazeY: -0.08 },
  { pattern: /(shukar hai|bach gaye|relief)/i, cue: "Shukar hai!", emotion: "comforting", tier: "mini", holdMs: 2300, headRoll: 1.2, headPitch: 1.5, gazeX: 0, gazeY: 0.08 },
  { pattern: /(ahh\.\.\.|aah\.\.\.)/i, cue: "Ahh...", emotion: "comforting", tier: "micro", holdMs: 1800, headRoll: 1.0, headPitch: 1.0, gazeX: 0, gazeY: 0.04 },
  { pattern: /(hmmm+|hmm\.\.\.|soch rahi)/i, cue: "Hmmm...", emotion: "thinking", tier: "micro", holdMs: 2200, headRoll: -1.8, headPitch: -1.0, gazeX: 0.32, gazeY: -0.26 },
  { pattern: /\btch\b/i, cue: "Tch!", emotion: "irritated", tier: "micro", holdMs: 1300, headRoll: -1.5, headPitch: 0.2, gazeX: -0.1, gazeY: 0 },
];

// Map Hindi/Hinglish/English characters to coarticulated visemes (Section 4)
function mapCharToViseme(ch: string): VisemeId | null {
  const c = ch.toLowerCase();
  if ("aाआअ".includes(c)) return "A";
  if ("eेैएऐ".includes(c)) return "E";
  if ("iिीइईy".includes(c)) return "I";
  if ("oोौओऔ".includes(c)) return "O";
  if ("uुूउऊw".includes(c)) return "U";
  if ("mbpमबपभ".includes(c)) return "MBP";
  if ("fvफव".includes(c)) return "FV";
  if ("szcjसशषचछजझ".includes(c)) return "SShCh";
  if ("tdnlrतथदधनटठडढरळल".includes(c)) return "TDRL";
  return null;
}

interface CueEnvelope {
  emotion: AvatarEmotion;
  cue: string;
  startMs: number;
  onsetMs: number;
  holdMs: number;
  releaseMs: number;
  intensity: number;
  headRoll: number;
  headPitch: number;
  gazeX: number;
  gazeY: number;
}

/**
 * Shared PRIYU V23.0 Performance Controller.
 * Connects conversational emotion, Indian micro-expression cues, actual Web Audio playback clock,
 * Hindi/Hinglish coarticulated viseme timelines, stochastic blinking, and real video-clip selection.
 * Zero fake painted overlays — drives genuine 3D blendshape geometry (SpatialCore3D) and real
 * crossfading portrait video clips (AvatarVideoLayer).
 */
export class PerformanceController {
  private current: FacialBlendshapes = createNeutralBlendshapes();
  private cueStack: CueEnvelope[] = [];
  private visemeTimeline: Array<{ viseme: VisemeId; startFrac: number; endFrac: number }> = [];
  private lastPlaybackId = -1;
  private freqBuf: Float32Array<ArrayBuffer> | null = null;
  private timeBuf: Float32Array<ArrayBuffer> | null = null;

  // Natural stochastic blinking (variable intervals, occasional partial/double blinks)
  private blinkActive = false;
  private blinkStartMs = 0;
  private blinkCloseMs = 78;
  private blinkOpenMs = 152;
  private blinkPeak = 1.0;
  private nextBlinkAtMs = performance.now() + 900 + Math.random() * 1100;
  private doubleBlinkPending = false;

  // Natural non-metronomic standby life moments (gentle smile, thoughtful glance, shy moment)
  private nextIdleMomentAtMs = performance.now() + 2600 + Math.random() * 2400;

  // Subtle natural eye gaze & head posture
  private targetGazeX = 0;
  private targetGazeY = 0;
  private gazeX = 0;
  private gazeY = 0;
  private nextSaccadeAtMs = performance.now() + 1800;

  private headPitch = 0;
  private headYaw = 0;
  private headRoll = 0;
  private smoothEnergy = 0;

  private activeViseme: VisemeId = "rest";
  private lastEmotion: AvatarEmotion = "idle";
  private lastCue: string | null = null;

  public setUtterance(text: string): void {
    const clean = text.trim();
    if (!clean) {
      this.clearUtterance();
      return;
    }

    // Build normalized coarticulated viseme sequence for Hindi/Hinglish speech pacing
    const tokens: VisemeId[] = [];
    for (const ch of clean.slice(0, 320)) {
      if (ch === " " || ch === "," || ch === "." || ch === "!" || ch === "?") {
        if (tokens[tokens.length - 1] !== "rest") tokens.push("rest");
      } else {
        const v = mapCharToViseme(ch);
        if (v && tokens[tokens.length - 1] !== v) tokens.push(v);
      }
    }

    const len = Math.max(1, tokens.length);
    this.visemeTimeline = tokens.map((viseme, i) => ({
      viseme,
      startFrac: i / len,
      endFrac: (i + 1) / len,
    }));

    // Schedule phrase-level Indian micro-expression cues dynamically (no fixed single mood!)
    const now = performance.now();
    const detected = INDIAN_MICRO_CUES.find((item) => item.pattern.test(clean));
    if (detected) {
      this.enqueueCue({
        emotion: detected.emotion,
        cue: detected.cue,
        startMs: now,
        onsetMs: detected.tier === "micro" ? 180 : 320,
        holdMs: detected.holdMs,
        releaseMs: 750,
        intensity: detected.tier === "mega" ? 1.0 : detected.tier === "mini" ? 0.85 : 0.7,
        headRoll: detected.headRoll,
        headPitch: detected.headPitch,
        gazeX: detected.gazeX,
        gazeY: detected.gazeY,
      });
    }
  }

  public clearUtterance(): void {
    this.visemeTimeline = [];
    this.activeViseme = "rest";
  }

  public triggerHint(hint: AvatarExpressionHint): void {
    const now = performance.now();
    const holdMs = hint.tier === "mega" ? 3100 : hint.tier === "mini" ? 2300 : 1600;
    this.enqueueCue({
      emotion: hint.emotion,
      cue: hint.cue || hint.emotion,
      startMs: now,
      onsetMs: 280,
      holdMs,
      releaseMs: 760,
      intensity: Math.max(0.2, Math.min(1, hint.intensity ?? 0.8)),
      headRoll:
        hint.emotion === "shy"
          ? 3.0
          : hint.emotion === "playful"
            ? 2.2
            : hint.emotion === "curious"
              ? 2.0
              : hint.emotion === "irritated"
                ? -1.8
                : 0.6,
      headPitch:
        hint.emotion === "surprised"
          ? -1.6
          : hint.emotion === "sad"
            ? 1.8
            : hint.emotion === "comforting"
              ? 1.0
              : 0,
      gazeX: hint.emotion === "shy" ? 0.3 : hint.emotion === "thinking" ? 0.28 : 0,
      gazeY: hint.emotion === "shy" ? 0.22 : hint.emotion === "thinking" ? -0.24 : 0,
    });
  }

  public interrupt(): void {
    this.clearUtterance();
    this.cueStack = [];
    this.smoothEnergy = 0;
  }

  private enqueueCue(env: CueEnvelope): void {
    // Keep only the latest 2 overlapping transitions for continuous blending
    this.cueStack = [...this.cueStack.slice(-1), env];
  }

  private evaluateCueEnvelope(nowMs: number): {
    cue: CueEnvelope | null;
    weight: number;
    phase: PerformanceSnapshot["phase"];
  } {
    this.cueStack = this.cueStack.filter(
      (c) => nowMs < c.startMs + c.onsetMs + c.holdMs + c.releaseMs
    );
    const active = this.cueStack[this.cueStack.length - 1] ?? null;
    if (!active) return { cue: null, weight: 0, phase: "baseline" };

    const t = nowMs - active.startMs;
    if (t < active.onsetMs) {
      const p = Math.max(0, t / active.onsetMs);
      // Smooth ease-out cubic onset
      return { cue: active, weight: (1 - Math.pow(1 - p, 3)) * active.intensity, phase: "onset" };
    }
    if (t < active.onsetMs + active.holdMs) {
      return { cue: active, weight: active.intensity, phase: t < active.onsetMs + active.holdMs * 0.35 ? "peak" : "hold" };
    }
    const r = Math.min(1, (t - active.onsetMs - active.holdMs) / active.releaseMs);
    // Smooth ease-in-out release back to baseline
    const eased = 1 - (r < 0.5 ? 2 * r * r : 1 - Math.pow(-2 * r + 2, 2) / 2);
    return { cue: active, weight: eased * active.intensity, phase: "release" };
  }

  private updateBlink(nowMs: number, enabled: boolean, sleeping: boolean, laughSquint: number): number {
    if (sleeping) return 0.96;
    if (!enabled) return 0;

    if (!this.blinkActive && nowMs >= this.nextBlinkAtMs) {
      this.blinkActive = true;
      this.blinkStartMs = nowMs;
      // Natural fast close (65–95ms), softer slower reopen (125–190ms)
      this.blinkCloseMs = 65 + Math.random() * 30;
      this.blinkOpenMs = 125 + Math.random() * 65;
      // Occasional natural partial blink (~18%)
      this.blinkPeak = Math.random() < 0.18 ? 0.52 + Math.random() * 0.22 : 0.94 + Math.random() * 0.06;
      this.doubleBlinkPending = !this.doubleBlinkPending && Math.random() < 0.16;
    }

    if (!this.blinkActive) return 0;

    const elapsed = nowMs - this.blinkStartMs;
    const total = this.blinkCloseMs + this.blinkOpenMs;
    if (elapsed >= total) {
      this.blinkActive = false;
      // Non-metronomic biological blink intervals (2.1s to 5.2s; slightly shorter during laugh/speech)
      this.nextBlinkAtMs = this.doubleBlinkPending
        ? nowMs + 130 + Math.random() * 80
        : nowMs + 2100 + Math.random() * 3100 * (laughSquint > 0.4 ? 0.65 : 1);
      return 0;
    }

    if (elapsed < this.blinkCloseMs) {
      const p = elapsed / this.blinkCloseMs;
      return this.blinkPeak * (p * p);
    }
    const q = (elapsed - this.blinkCloseMs) / this.blinkOpenMs;
    return this.blinkPeak * (1 - q) * (1 - q);
  }

  public sample(
    nowMs: number,
    dt: number,
    coreState: CoreRuntimeState,
    settings: AvatarSettingsConfig,
    reducedMotion: boolean
  ): PerformanceSnapshot {
    const clock = priyuAudio.getPlaybackClock();
    if (clock.playbackId !== this.lastPlaybackId) {
      this.lastPlaybackId = clock.playbackId;
    }

    const isSpeaking = clock.isPlaying || coreState === "speaking" || coreState === "singing";
    const isListening = !isSpeaking && coreState === "listening";
    const intensityScale = Math.max(0, Math.min(1.25, settings.expressionIntensity / 75));

    // Read real spectral voice energy from single Web Audio AnalyserNode
    let rawEnergy = 0;
    let spectralViseme: VisemeId | null = null;
    const analyser = clock.isPlaying ? priyuAudio.getAnalyser() : null;

    if (analyser && clock.isPlaying) {
      if (!this.freqBuf || this.freqBuf.length !== analyser.frequencyBinCount) {
        this.freqBuf = new Float32Array(new ArrayBuffer(analyser.frequencyBinCount * 4));
      }
      if (!this.timeBuf || this.timeBuf.length !== analyser.fftSize) {
        this.timeBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      }
      analyser.getFloatTimeDomainData(this.timeBuf);
      let sumSq = 0;
      for (let i = 0; i < this.timeBuf.length; i++) {
        sumSq += this.timeBuf[i] * this.timeBuf[i];
      }
      const rms = Math.sqrt(sumSq / this.timeBuf.length);
      rawEnergy = Math.min(1, Math.max(0, (rms - 0.01) * 5.6));

      if (settings.lipSyncEnabled && settings.lipSyncQuality !== "off") {
        analyser.getFloatFrequencyData(this.freqBuf);
        const hzPerBin = clock.sampleRate / analyser.fftSize;
        const avgBand = (loHz: number, hiHz: number) => {
          const lo = Math.max(0, Math.floor(loHz / hzPerBin));
          const hi = Math.min(this.freqBuf!.length - 1, Math.ceil(hiHz / hzPerBin));
          if (hi <= lo) return 0;
          let sum = 0;
          for (let i = lo; i <= hi; i++) {
            sum += Math.pow(10, Math.max(-90, this.freqBuf![i]) / 20);
          }
          return sum / (hi - lo + 1);
        };
        const low = avgBand(180, 620);
        const mid = avgBand(620, 1450);
        const highMid = avgBand(1450, 2900);
        const sib = avgBand(3200, 6800);

        if (rawEnergy < 0.045) spectralViseme = "rest";
        else if (sib > mid * 0.72) spectralViseme = "SShCh";
        else if (mid > low * 1.05 && mid > highMid * 0.9) spectralViseme = "A";
        else if (highMid > mid * 1.06) spectralViseme = rawEnergy > 0.42 ? "E" : "I";
        else if (low > mid * 1.15) spectralViseme = rawEnergy > 0.36 ? "O" : "U";
      }
    }

    this.smoothEnergy += (rawEnergy - this.smoothEnergy) * Math.min(1, dt * (rawEnergy > this.smoothEnergy ? 18 : 11));

    // Playback-clock-synchronized Hindi/Hinglish viseme lookup (with configurable syncOffsetMs!)
    const adjustedMs = Math.max(0, clock.elapsedMs + settings.syncOffsetMs);
    let activeViseme: VisemeId = "rest";

    if (clock.isPlaying && settings.lipSyncEnabled && settings.lipSyncQuality !== "off" && rawEnergy > 0.04) {
      if (this.visemeTimeline.length > 0 && clock.durationMs > 0) {
        const frac = Math.min(0.999, adjustedMs / clock.durationMs);
        const match = this.visemeTimeline.find((seg) => frac >= seg.startFrac && frac < seg.endFrac);
        activeViseme = match?.viseme || spectralViseme || "TDRL";
      } else {
        activeViseme = spectralViseme || "TDRL";
      }
    }
    this.activeViseme = activeViseme;

    // Gentle spontaneous living micro-expressions when calmly waiting in standby
    if (
      coreState === "standby" &&
      !clock.isPlaying &&
      settings.idleAnimationEnabled &&
      settings.emotionalAnimationEnabled &&
      !reducedMotion &&
      this.cueStack.length === 0 &&
      nowMs >= this.nextIdleMomentAtMs
    ) {
      const roll = Math.random();
      if (roll < 0.42) {
        this.enqueueCue({
          emotion: "playful",
          cue: "gentle_smile",
          startMs: nowMs,
          onsetMs: 650,
          holdMs: 1800 + Math.random() * 900,
          releaseMs: 950,
          intensity: 0.72 + Math.random() * 0.22,
          headRoll: 1.0,
          headPitch: 0,
          gazeX: 0,
          gazeY: 0,
        });
      } else if (roll < 0.74) {
        this.enqueueCue({
          emotion: "thinking",
          cue: "idle_glance",
          startMs: nowMs,
          onsetMs: 520,
          holdMs: 1600 + Math.random() * 800,
          releaseMs: 850,
          intensity: 0.85,
          headRoll: -1.1,
          headPitch: -0.6,
          gazeX: 0.26,
          gazeY: -0.18,
        });
      } else {
        this.enqueueCue({
          emotion: "shy",
          cue: "shy_glance",
          startMs: nowMs,
          onsetMs: 600,
          holdMs: 1700 + Math.random() * 800,
          releaseMs: 950,
          intensity: 0.82,
          headRoll: 1.5,
          headPitch: 0.8,
          gazeX: 0.22,
          gazeY: 0.14,
        });
      }
      this.nextIdleMomentAtMs = nowMs + 6500 + Math.random() * 5200;
    }

    // Resolve base state emotion + smoothly blended cue envelope
    const { cue, weight, phase } = this.evaluateCueEnvelope(nowMs);
    const baseEmotion: AvatarEmotion =
      coreState === "sleeping"
        ? "sleeping"
        : coreState === "mic_off"
          ? "mic_off"
          : coreState === "singing"
            ? "performing"
            : isSpeaking
              ? "speaking"
              : isListening
                ? "listening"
                : coreState === "processing" || coreState === "searching" || coreState === "tool"
                  ? "thinking"
                  : "idle";

    const activeEmotion: AvatarEmotion =
      settings.emotionalAnimationEnabled && cue && weight > 0.08 ? cue.emotion : baseEmotion;

    this.lastEmotion = activeEmotion;
    this.lastCue = cue && weight > 0.08 ? cue.cue : null;

    // Assemble target 25-channel blendshapes from base emotion + cue + viseme (strictly resting when listening!)
    const target = createNeutralBlendshapes();
    const applyPartial = (p: Partial<FacialBlendshapes>, scale: number) => {
      for (const k of Object.keys(p) as Array<keyof FacialBlendshapes>) {
        const val = p[k];
        if (typeof val === "number") {
          target[k] = Math.max(0, Math.min(1, target[k] + val * scale));
        }
      }
    };

    applyPartial(EMOTION_BLENDS[baseEmotion], intensityScale * (cue ? 1 - weight * 0.65 : 1));
    if (settings.emotionalAnimationEnabled && cue && weight > 0) {
      applyPartial(EMOTION_BLENDS[cue.emotion], intensityScale * weight);
    }

    // Apply speech visemes ONLY when actually speaking audio (strictly zero while listening!)
    if (clock.isPlaying && settings.lipSyncEnabled && settings.lipSyncQuality !== "off") {
      const visScale = Math.min(1, 0.35 + this.smoothEnergy * 0.9);
      applyPartial(VISEME_BLENDS[activeViseme], visScale);
    }

    // Natural blinking coupled smoothly with laugh squint
    const laughSquint = Math.max(target.eyeSquintLeft, target.eyeSquintRight);
    const blinkAmt = this.updateBlink(
      nowMs,
      settings.blinkingEnabled && !reducedMotion && settings.mode !== "static_portrait",
      coreState === "sleeping",
      laughSquint
    );
    target.eyeBlinkLeft = Math.max(target.eyeBlinkLeft, blinkAmt * (1 - laughSquint * 0.45));
    target.eyeBlinkRight = Math.max(target.eyeBlinkRight, blinkAmt * (1 - laughSquint * 0.45));

    // Smooth anatomical interpolation (crisp for blinks & visemes, gentle for brows/moods)
    for (const k of Object.keys(this.current) as Array<keyof FacialBlendshapes>) {
      const isBlink = k.startsWith("eyeBlink");
      const isLip =
        k === "jawOpen" ||
        k.startsWith("mouthClose") ||
        k.startsWith("mouthPress") ||
        k.startsWith("mouthPucker") ||
        k.startsWith("mouthFunnel");
      const rate = isBlink ? Math.min(1, dt * 34) : isLip ? Math.min(1, dt * 24) : Math.min(1, dt * 5.6);
      this.current[k] += (target[k] - this.current[k]) * rate;
    }

    // Subtle biological eye saccades
    if (settings.eyeMovementEnabled && !reducedMotion && nowMs >= this.nextSaccadeAtMs) {
      if (cue && weight > 0.25) {
        this.targetGazeX = cue.gazeX;
        this.targetGazeY = cue.gazeY;
      } else if (baseEmotion === "thinking") {
        this.targetGazeX = 0.28 * (Math.random() > 0.5 ? 1 : -1);
        this.targetGazeY = -0.22;
      } else {
        this.targetGazeX = (Math.random() - 0.5) * 0.16;
        this.targetGazeY = (Math.random() - 0.5) * 0.1;
      }
      this.nextSaccadeAtMs = nowMs + 1900 + Math.random() * 2900;
    }
    this.gazeX += (this.targetGazeX - this.gazeX) * Math.min(1, dt * 6);
    this.gazeY += (this.targetGazeY - this.gazeY) * Math.min(1, dt * 6);

    // Subtle natural head posture (never repetitive rocking!)
    const tSec = nowMs / 1000;
    const allowHead = settings.headMovementEnabled && !reducedMotion && settings.idleAnimationEnabled;
    const goalPitch = allowHead ? (cue ? cue.headPitch * weight : 0) + Math.sin(tSec * 1.15) * 0.45 : 0;
    const goalRoll = allowHead ? (cue ? cue.headRoll * weight : 0) + (isListening ? 1.1 : 0) : 0;
    const goalYaw = allowHead ? this.gazeX * 1.8 : 0;
    this.headPitch += (goalPitch - this.headPitch) * Math.min(1, dt * 3.2);
    this.headRoll += (goalRoll - this.headRoll) * Math.min(1, dt * 3.2);
    this.headYaw += (goalYaw - this.headYaw) * Math.min(1, dt * 3.2);

    const recommendedClip = mapEmotionToClip(activeEmotion);

    return {
      emotion: activeEmotion,
      cue: this.lastCue,
      cueWeight: settings.emotionalAnimationEnabled && cue ? weight : 0,
      phase,
      viseme: this.activeViseme,
      speechEnergy: this.smoothEnergy,
      isSpeaking,
      isListening,
      elapsedSpeechMs: adjustedMs,
      gazeX: this.gazeX,
      gazeY: this.gazeY,
      headPitchDeg: this.headPitch,
      headYawDeg: this.headYaw,
      headRollDeg: this.headRoll,
      recommendedClip,
      blendshapes: { ...this.current },
    };
  }

  public getLastState(): { emotion: AvatarEmotion; cue: string | null; viseme: VisemeId } {
    return { emotion: this.lastEmotion, cue: this.lastCue, viseme: this.activeViseme };
  }
}

export function mapEmotionToClip(emotion: AvatarEmotion): ExpressionClipKey {
  if (emotion === "laughing") return "laugh";
  if (emotion === "surprised") return "surprise";
  if (emotion === "shy") return "shy";
  if (emotion === "comforting") return "comfort";
  if (emotion === "playful") return "happy";
  if (emotion === "thinking") return "thinking";
  if (emotion === "listening") return "listening";
  return "idle";
}
