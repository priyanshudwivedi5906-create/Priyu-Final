import type {
  AvatarEmotion,
  AvatarExpressionHint,
  CoreRuntimeState,
  ExpressionTier,
} from "../types/priyu";

export interface ExpressionFrame {
  emotion: AvatarEmotion;
  tier: ExpressionTier;
  blink: number;          // 0 (open) .. 1 (closed)
  browLift: number;       // -0.45 (furrow) .. +1 (surprised lift)
  smile: number;          // -0.35 (sad/pout) .. +1 (warm/joyful laugh)
  eyeWiden: number;       // -0.3 (narrow/laugh squint) .. +1 (surprised)
  cheekRaise: number;     // 0 .. 1 (smiling/laughing cheeks)
  gazeX: number;          // -1 .. 1 subtle eye micro-saccade
  gazeY: number;          // -1 .. 1
  headTiltDeg: number;    // -2.2 .. +2.2 gentle head expression tilt
  breathOffsetY: number;  // normalized gentle breathing drift
  breezePhase: number;
}

/** Detect natural Indian expressive cues from Priyu's reply text */
export function inferAvatarExpressionFromText(text: string): AvatarExpressionHint {
  const t = text.toLowerCase();
  if (/(hehehe|hahaha|haha|<laugh>|giggle|khilkhila|hass\s*rahi|lol)/.test(t)) {
    return { emotion: "laughing", tier: "mega", cue: "laugh", intensity: 0.9 };
  }
  if (/(haww+|hawww+|ek minute|aisa kaise|sachiii|arey\s*waah|oh\s*my|kya baat)/.test(t)) {
    return { emotion: "surprised", tier: "mini", cue: "haww", intensity: 0.85 };
  }
  if (/(uff+|uf+|ufff|uff\s*oh|kitna tang|hadd hoti|mat karo na)/.test(t)) {
    return { emotion: "irritated", tier: "mini", cue: "uff", intensity: 0.7 };
  }
  if (/(aap bhi na|sharma|blush|fluster|chhup|nazar mat lagao)/.test(t)) {
    return { emotion: "shy", tier: "mini", cue: "aap_bhi_na", intensity: 0.72 };
  }
  if (/(bhak+|nautanki|shaitan|badmash|hero mat|shararat|tease)/.test(t)) {
    return { emotion: "playful", tier: "mini", cue: "bhak", intensity: 0.76 };
  }
  if (/(hmm\?|acha\?|sach mein\?|phir kya hua|kyun\?|batao na)/.test(t)) {
    return { emotion: "curious", tier: "micro", cue: "hmm", intensity: 0.55 };
  }
  if (/(koi baat nahi|aaram se|main hoon na|chinta mat|saath hoon|comfort|pyaar se)/.test(t)) {
    return { emotion: "comforting", tier: "mini", cue: "comfort", intensity: 0.65 };
  }
  if (/(aansu|dukhi|udaas|dushman|sad|dard|khamoshi|alvida|cry)/.test(t)) {
    return { emotion: "sad", tier: "mega", cue: "sad", intensity: 0.68 };
  }
  if (/(samay hoon|श्लोक|shloka|shayari|ghazal|kavita)/.test(t)) {
    return { emotion: "performing", tier: "mega", cue: "recite", intensity: 0.72 };
  }
  return { emotion: "idle", tier: "micro", intensity: 0.35 };
}

const EMOTION_PROFILES: Record<
  AvatarEmotion,
  { brow: number; smile: number; widen: number; cheek: number; tilt: number }
> = {
  idle:       { brow: 0.0,   smile: 0.14, widen: 0.0,   cheek: 0.08, tilt: 0.0 },
  listening:  { brow: 0.18,  smile: 0.22, widen: 0.12,  cheek: 0.14, tilt: 0.85 },
  thinking:   { brow: 0.12,  smile: 0.02, widen: -0.06, cheek: 0.0,  tilt: -0.9 },
  speaking:   { brow: 0.14,  smile: 0.24, widen: 0.06,  cheek: 0.15, tilt: 0.35 },
  laughing:   { brow: 0.32,  smile: 0.92, widen: -0.26, cheek: 0.85, tilt: 1.4 },
  surprised:  { brow: 0.88,  smile: 0.18, widen: 0.82,  cheek: 0.18, tilt: -0.6 },
  playful:    { brow: 0.36,  smile: 0.62, widen: 0.15,  cheek: 0.52, tilt: 1.35 },
  comforting: { brow: -0.06, smile: 0.38, widen: -0.08, cheek: 0.28, tilt: 0.7 },
  performing: { brow: 0.22,  smile: 0.12, widen: 0.14,  cheek: 0.1,  tilt: -0.4 },
  sleeping:   { brow: -0.08, smile: 0.06, widen: -0.65, cheek: 0.0,  tilt: 0.6 },
  mic_off:    { brow: 0.0,   smile: 0.08, widen: 0.0,   cheek: 0.0,  tilt: 0.0 },
  irritated:  { brow: -0.42, smile: -0.18, widen: -0.12, cheek: 0.0, tilt: -1.1 },
  shy:        { brow: 0.14,  smile: 0.56, widen: -0.16, cheek: 0.6,  tilt: 1.65 },
  sad:        { brow: -0.28, smile: -0.32, widen: -0.18, cheek: 0.0, tilt: -1.2 },
  curious:    { brow: 0.45,  smile: 0.18, widen: 0.22,  cheek: 0.1,  tilt: 1.2 },
};

/**
 * Coordinates natural micro/mini/mega expressions, stochastic blinking, eye micro-saccades,
 * gentle breathing, and smooth transitions between runtime states.
 */
export class ExpressionController {
  private cueHint: AvatarExpressionHint | null = null;
  private cueExpiresAt = 0;

  private blinkProgress = 0;
  private isBlinking = false;
  private blinkPhase = 0;
  private nextBlinkAt = 2400;
  private doubleBlinkQueued = false;

  private nextSaccadeAt = 1800;
  private targetGazeX = 0;
  private targetGazeY = 0;
  private gazeX = 0;
  private gazeY = 0;

  private brow = 0;
  private smile = 0.14;
  private widen = 0;
  private cheek = 0.08;
  private tilt = 0;

  public triggerExpression(hint: AvatarExpressionHint, durationMs = 3600): void {
    this.cueHint = hint;
    this.cueExpiresAt = performance.now() + durationMs;
  }

  public clearExpression(): void {
    this.cueHint = null;
    this.cueExpiresAt = 0;
  }

  public update(
    nowMs: number,
    dt: number,
    coreState: CoreRuntimeState,
    isSpeakingAudio: boolean,
    intensity0to100: number,
    animate: boolean
  ): ExpressionFrame {
    const scale = Math.max(0, Math.min(1.2, intensity0to100 / 80));

    // Resolve active contextual emotion (explicit cue overrides generic state temporarily)
    let activeEmotion: AvatarEmotion = "idle";
    let tier: ExpressionTier = "micro";

    if (this.cueHint && nowMs < this.cueExpiresAt) {
      activeEmotion = this.cueHint.emotion;
      tier = this.cueHint.tier;
    } else if (coreState === "singing") {
      activeEmotion = "performing";
      tier = "mega";
    } else if (isSpeakingAudio || coreState === "speaking") {
      activeEmotion = "speaking";
      tier = "micro";
    } else if (coreState === "listening") {
      activeEmotion = "listening";
      tier = "micro";
    } else if (coreState === "processing" || coreState === "searching" || coreState === "tool") {
      activeEmotion = "thinking";
      tier = "micro";
    } else if (coreState === "mic_off") {
      activeEmotion = "mic_off";
      tier = "micro";
    } else if (coreState === "sleeping") {
      activeEmotion = "sleeping";
      tier = "micro";
    }

    const p = EMOTION_PROFILES[activeEmotion];
    const k = Math.min(1, dt * 4.2);
    this.brow += (p.brow * scale - this.brow) * k;
    this.smile += (p.smile * scale - this.smile) * k;
    this.widen += (p.widen * scale - this.widen) * k;
    this.cheek += (p.cheek * scale - this.cheek) * k;
    this.tilt += (p.tilt * scale - this.tilt) * Math.min(1, dt * 2.8);

    // Natural stochastic blinking (calm eyes closed when sleeping)
    if (!animate) {
      this.blinkProgress = activeEmotion === "sleeping" ? 0.92 : 0;
    } else if (activeEmotion === "sleeping") {
      this.blinkProgress += (0.94 - this.blinkProgress) * Math.min(1, dt * 5);
    } else {
      if (!this.isBlinking && nowMs >= this.nextBlinkAt) {
        this.isBlinking = true;
        this.blinkPhase = 0;
        this.doubleBlinkQueued = Math.random() < 0.16;
      }
      if (this.isBlinking) {
        // Natural crisp 210ms blink (faster close, slightly softer open)
        this.blinkPhase += dt / 0.21;
        if (this.blinkPhase >= 1) {
          this.isBlinking = false;
          this.blinkProgress = 0;
          this.nextBlinkAt = this.doubleBlinkQueued
            ? nowMs + 180
            : nowMs + 3100 + Math.random() * 2900;
          this.doubleBlinkQueued = false;
        } else {
          this.blinkProgress = Math.sin(this.blinkPhase * Math.PI);
        }
      } else {
        this.blinkProgress *= Math.max(0, 1 - dt * 18);
      }
    }

    // Subtle natural eye micro-saccades
    if (animate && nowMs >= this.nextSaccadeAt) {
      if (activeEmotion === "thinking") {
        this.targetGazeX = 0.45 * (Math.random() > 0.5 ? 1 : -1);
        this.targetGazeY = -0.35;
      } else if (activeEmotion === "shy") {
        this.targetGazeX = 0.35;
        this.targetGazeY = 0.22;
      } else {
        this.targetGazeX = (Math.random() - 0.5) * 0.28;
        this.targetGazeY = (Math.random() - 0.5) * 0.18;
      }
      this.nextSaccadeAt = nowMs + 1900 + Math.random() * 2800;
    }
    this.gazeX += (this.targetGazeX - this.gazeX) * Math.min(1, dt * 6);
    this.gazeY += (this.targetGazeY - this.gazeY) * Math.min(1, dt * 6);

    const tSec = nowMs / 1000;
    const breathOffsetY = animate ? Math.sin(tSec * 1.45) * 0.0045 : 0;

    return {
      emotion: activeEmotion,
      tier,
      blink: Math.max(0, Math.min(1, this.blinkProgress)),
      browLift: this.brow,
      smile: this.smile,
      eyeWiden: this.widen,
      cheekRaise: this.cheek,
      gazeX: this.gazeX,
      gazeY: this.gazeY,
      headTiltDeg: animate ? this.tilt + Math.sin(tSec * 0.65) * 0.22 : 0,
      breathOffsetY,
      breezePhase: tSec * 1.1,
    };
  }
}
