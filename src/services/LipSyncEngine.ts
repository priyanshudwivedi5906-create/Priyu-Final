import { priyuAudio } from "./audioEngine";
import type { VisemeId } from "../types/priyu";

export interface VisemeFrame {
  viseme: VisemeId;
  energy: number;       // 0..1 RMS speaking loudness
  openness: number;     // 0..1 jaw/mouth vertical aperture
  width: number;        // 0.72..1.25 horizontal lip stretch (I/E wide, O/U rounded)
  roundness: number;    // 0..1 puckering (O/U)
  lipPress: number;     // 0..1 bilabial press (M/B/P)
  teethHint: number;    // 0..1 subtle upper teeth visibility (E/I/S/F/V)
  generationId: number;
  active: boolean;
}

const VISEME_TARGETS: Record<
  VisemeId,
  { open: number; width: number; round: number; press: number; teeth: number }
> = {
  rest:  { open: 0.0,  width: 1.0,  round: 0.0,  press: 0.0,  teeth: 0.0 },
  A:     { open: 0.92, width: 1.02, round: 0.12, press: 0.0,  teeth: 0.42 },
  E:     { open: 0.52, width: 1.18, round: 0.0,  press: 0.0,  teeth: 0.55 },
  I:     { open: 0.28, width: 1.24, round: 0.0,  press: 0.0,  teeth: 0.62 },
  O:     { open: 0.68, width: 0.78, round: 0.85, press: 0.0,  teeth: 0.12 },
  U:     { open: 0.32, width: 0.68, round: 0.96, press: 0.0,  teeth: 0.05 },
  MBP:   { open: 0.04, width: 0.94, round: 0.08, press: 0.88, teeth: 0.0 },
  FV:    { open: 0.18, width: 1.04, round: 0.05, press: 0.45, teeth: 0.52 },
  SShCh: { open: 0.22, width: 1.12, round: 0.18, press: 0.0,  teeth: 0.68 },
  TDRL:  { open: 0.4,  width: 1.05, round: 0.06, press: 0.0,  teeth: 0.44 },
};

// Lightweight Hindi/Hinglish/English grapheme-to-viseme sequence hint for richer articulation
function charToViseme(ch: string): VisemeId | null {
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

/**
 * Real-time audio-driven approximate viseme lip-sync engine.
 * Reads directly from PriyuAudioEngine's live Web Audio AnalyserNode (single stream, zero mic leak).
 * Immediately returns to rest when playback stops or is interrupted.
 */
export class LipSyncEngine {
  private freqBuf: Float32Array<ArrayBuffer> | null = null;
  private timeBuf: Float32Array<ArrayBuffer> | null = null;
  private smoothOpen = 0;
  private smoothWidth = 1;
  private smoothRound = 0;
  private smoothPress = 0;
  private smoothTeeth = 0;
  private smoothEnergy = 0;
  private lastGenerationId = -1;
  private visemeCueSeq: VisemeId[] = [];
  private cueStartMs = 0;
  private estimatedDurationMs = 2400;
  private currentViseme: VisemeId = "rest";
  private lastHoldMs = 0;

  public setUtteranceHint(text: string): void {
    const seq: VisemeId[] = [];
    for (const ch of text.slice(0, 240)) {
      const v = charToViseme(ch);
      if (v && seq[seq.length - 1] !== v) seq.push(v);
    }
    this.visemeCueSeq = seq;
    this.cueStartMs = performance.now();
    // Estimate ~13.5 chars/sec for natural Hindi/Hinglish speech pacing
    this.estimatedDurationMs = Math.max(900, Math.min(28000, text.length * 74));
  }

  public clearUtterance(): void {
    this.visemeCueSeq = [];
    this.currentViseme = "rest";
  }

  public sample(nowMs: number, dt: number, enabled = true): VisemeFrame {
    const genId = priyuAudio.getPlaybackId();
    const analyser = enabled ? priyuAudio.getAnalyser() : null;

    if (genId !== this.lastGenerationId) {
      this.lastGenerationId = genId;
      this.cueStartMs = nowMs;
    }

    if (!analyser || !priyuAudio.getIsPlaying()) {
      // Immediately relax mouth smoothly to natural closed resting lips
      const k = Math.min(1, dt * 14);
      this.smoothEnergy += (0 - this.smoothEnergy) * k;
      this.smoothOpen += (0 - this.smoothOpen) * k;
      this.smoothWidth += (1 - this.smoothWidth) * k;
      this.smoothRound += (0 - this.smoothRound) * k;
      this.smoothPress += (0 - this.smoothPress) * k;
      this.smoothTeeth += (0 - this.smoothTeeth) * k;
      if (this.smoothOpen < 0.015) this.smoothOpen = 0;
      this.currentViseme = "rest";
      return {
        viseme: "rest",
        energy: this.smoothEnergy,
        openness: this.smoothOpen,
        width: this.smoothWidth,
        roundness: this.smoothRound,
        lipPress: this.smoothPress,
        teethHint: this.smoothTeeth,
        generationId: genId,
        active: false,
      };
    }

    const binCount = analyser.frequencyBinCount;
    if (!this.freqBuf || this.freqBuf.length !== binCount) {
      this.freqBuf = new Float32Array(new ArrayBuffer(binCount * 4));
    }
    if (!this.timeBuf || this.timeBuf.length !== analyser.fftSize) {
      this.timeBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
    }

    analyser.getFloatTimeDomainData(this.timeBuf);
    analyser.getFloatFrequencyData(this.freqBuf);

    // 1. Time-domain RMS loudness
    let sumSq = 0;
    let zcr = 0;
    for (let i = 0; i < this.timeBuf.length; i++) {
      const s = this.timeBuf[i];
      sumSq += s * s;
      if (i > 0 && (s >= 0) !== (this.timeBuf[i - 1] >= 0)) zcr++;
    }
    const rms = Math.sqrt(sumSq / this.timeBuf.length);
    const normEnergy = Math.min(1, Math.max(0, (rms - 0.012) * 5.8));
    const zcrRatio = zcr / this.timeBuf.length;

    // 2. Real spectral band energies (formant-approximated F1/F2/sibilance regions)
    const sr = priyuAudio.getSampleRate();
    const hzPerBin = sr / analyser.fftSize;
    const bandEnergy = (loHz: number, hiHz: number) => {
      const lo = Math.max(0, Math.floor(loHz / hzPerBin));
      const hi = Math.min(binCount - 1, Math.ceil(hiHz / hzPerBin));
      if (hi <= lo) return 0;
      let acc = 0;
      for (let i = lo; i <= hi; i++) {
        // Convert dBFS (-100..0) into linear amplitude
        const lin = Math.pow(10, Math.max(-90, this.freqBuf![i]) / 20);
        acc += lin;
      }
      return acc / (hi - lo + 1);
    };

    const lowBand = bandEnergy(180, 620);     // U, O, M/B/P nasal/fundamental
    const midBand = bandEnergy(620, 1450);    // A vowel F1/F2 peak
    const highMid = bandEnergy(1450, 2900);   // E, I F2 bright peak
    const sibilant = bandEnergy(3200, 6800);  // S, SH, CH, F, T fricatives

    // 3. Classify viseme frame using live audio spectrum + light phonetic cue pacing
    let detected: VisemeId = "rest";
    if (normEnergy < 0.055) {
      detected = normEnergy > 0.025 && lowBand > midBand * 1.2 ? "MBP" : "rest";
    } else if (sibilant > midBand * 0.72 || zcrRatio > 0.24) {
      detected = sibilant > highMid * 1.05 ? "SShCh" : "FV";
    } else if (midBand > lowBand * 1.05 && midBand > highMid * 0.9) {
      detected = "A";
    } else if (highMid > midBand * 1.08 && highMid > lowBand) {
      detected = normEnergy > 0.45 ? "E" : "I";
    } else if (lowBand > midBand * 1.15) {
      detected = normEnergy > 0.36 ? "O" : "U";
    } else {
      // Blend with phonetic sequence hint when audio is transitioning between consonants
      if (this.visemeCueSeq.length > 0) {
        const progress = Math.min(0.999, (nowMs - this.cueStartMs) / this.estimatedDurationMs);
        detected = this.visemeCueSeq[Math.floor(progress * this.visemeCueSeq.length)] || "TDRL";
      } else {
        detected = "TDRL";
      }
    }

    // Light minimum hold (42ms) prevents erratic buzzing between adjacent frames
    if (detected !== this.currentViseme && nowMs - this.lastHoldMs > 42) {
      this.currentViseme = detected;
      this.lastHoldMs = nowMs;
    }

    const t = VISEME_TARGETS[this.currentViseme];
    const ampScale = this.currentViseme === "rest" ? 0 : Math.min(1, 0.28 + normEnergy * 0.95);
    const targetOpen = t.open * ampScale;
    const targetWidth = 1 + (t.width - 1) * ampScale;
    const targetRound = t.round * ampScale;
    const targetPress = t.press * Math.min(1, 0.5 + normEnergy);
    const targetTeeth = t.teeth * ampScale;

    const attack = Math.min(1, dt * 18);
    const release = Math.min(1, dt * 11);
    const kOpen = targetOpen > this.smoothOpen ? attack : release;

    this.smoothEnergy += (normEnergy - this.smoothEnergy) * Math.min(1, dt * 16);
    this.smoothOpen += (targetOpen - this.smoothOpen) * kOpen;
    this.smoothWidth += (targetWidth - this.smoothWidth) * Math.min(1, dt * 14);
    this.smoothRound += (targetRound - this.smoothRound) * Math.min(1, dt * 14);
    this.smoothPress += (targetPress - this.smoothPress) * Math.min(1, dt * 16);
    this.smoothTeeth += (targetTeeth - this.smoothTeeth) * Math.min(1, dt * 14);

    return {
      viseme: this.currentViseme,
      energy: this.smoothEnergy,
      openness: this.smoothOpen,
      width: this.smoothWidth,
      roundness: this.smoothRound,
      lipPress: this.smoothPress,
      teethHint: this.smoothTeeth,
      generationId: genId,
      active: true,
    };
  }
}
