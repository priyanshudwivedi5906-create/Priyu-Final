import { useCallback, useEffect, useRef, useState } from "react";
import { PerformanceController, type PerformanceSnapshot } from "../services/PerformanceController";
import { priyuAudio } from "../services/audioEngine";
import type {
  AvatarAssetsInfo,
  AvatarExpressionHint,
  AvatarSettingsConfig,
  CoreRuntimeState,
  ExpressionClipKey,
} from "../types/priyu";
import { AvatarVideoLayer, type PriyuLayerRefs } from "./AvatarVideoLayer";
import { SpatialCore3D } from "./SpatialCore3D";

interface LivingAvatarProps {
  coreState: CoreRuntimeState;
  audioLevelRef: React.MutableRefObject<number>;
  avatarSettings: AvatarSettingsConfig;
  assets: AvatarAssetsInfo | null;
  wireframeEnabled: boolean;
  reducedMotion: boolean;
  isDark: boolean;
  utteranceText?: string;
  expressionHint?: { hint: AvatarExpressionHint; seq: number } | null;
  onPerformanceSample?: (snapshot: PerformanceSnapshot) => void;
  compact?: boolean;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function setLayerOpacity(el: HTMLImageElement | null | undefined, val: number): void {
  if (!el) return;
  const clamped = clamp01(val);
  el.style.opacity = clamped < 0.008 ? "0" : clamped.toFixed(3);
}

/**
 * PRIYU V23.1 Authentic Living Avatar Stage.
 * Zero painted mouth ellipses, zero artificial eyelid bars, zero CSS lip stretching.
 * - Living Portrait mode: drives 10 real pixel-locked photorealistic keyframes (natural blink,
 *   coarticulated ah/ee/oo lip-sync, smile, laugh, surprise, shy, thinking, playful irritation)
 *   + gentle organic breathing & pointer-responsive presence + optional real MP4/WebM clip overrides.
 * - Holographic Core mode: drives the real 3D armored faceplate directly from all 25 ARKit blendshapes.
 * - Static Portrait mode: crisp untouched still portrait with zero animation overhead.
 */
export function LivingAvatar({
  coreState,
  audioLevelRef,
  avatarSettings,
  assets,
  wireframeEnabled,
  reducedMotion,
  isDark,
  utteranceText,
  expressionHint,
  onPerformanceSample,
  compact = false,
}: LivingAvatarProps) {
  const perfRef = useRef<PerformanceController | null>(null);
  if (!perfRef.current) perfRef.current = new PerformanceController();

  const snapshotRef = useRef<PerformanceSnapshot | null>(null);
  const frameRingRef = useRef<HTMLDivElement | null>(null);
  const motionRef = useRef<HTMLDivElement | null>(null);
  const layerRefs = useRef<PriyuLayerRefs>({});
  const pointerRef = useRef<{ x: number; y: number; smoothX: number; smoothY: number }>({
    x: 0,
    y: 0,
    smoothX: 0,
    smoothY: 0,
  });
  const emotionWeightsRef = useRef({
    smile: 0,
    laugh: 0,
    surprise: 0,
    shy: 0,
    thinking: 0,
    irritated: 0,
  });
  const videoShowingRef = useRef(false);

  const [activeClipKey, setActiveClipKey] = useState<ExpressionClipKey>("idle");

  const handleVideoShowingChange = useCallback((showing: boolean) => {
    videoShowingRef.current = showing;
  }, []);

  const stateRef = useRef({ coreState, avatarSettings, reducedMotion, onPerformanceSample });
  useEffect(() => {
    stateRef.current = { coreState, avatarSettings, reducedMotion, onPerformanceSample };
  }, [coreState, avatarSettings, reducedMotion, onPerformanceSample]);

  useEffect(() => {
    if (utteranceText && utteranceText.trim()) {
      perfRef.current?.setUtterance(utteranceText);
    } else {
      perfRef.current?.interrupt();
    }
  }, [utteranceText]);

  useEffect(() => {
    if (expressionHint) {
      perfRef.current?.triggerHint(expressionHint.hint);
    }
  }, [expressionHint]);

  // Subtle pointer-follow presence (very restrained, never jerky)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      pointerRef.current.x = (e.clientX / w - 0.5) * 2;
      pointerRef.current.y = (e.clientY / h - 0.5) * 2;
    };
    const onLeave = () => {
      pointerRef.current.x = 0;
      pointerRef.current.y = 0;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  // Unified 60fps performance loop synced to real Web Audio playback clock
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let lastUpdate = 0;
    let lastClip: ExpressionClipKey = "idle";
    let lastSamplePush = 0;

    const tick = (nowTs: number) => {
      rafId = requestAnimationFrame(tick);
      if (document.hidden) return;

      const {
        coreState: cs,
        avatarSettings: cfg,
        reducedMotion: rm,
        onPerformanceSample: onSample,
      } = stateRef.current;
      const isPlaying = priyuAudio.getIsPlaying();
      const minDelta =
        cfg.renderQuality === "saver" || cfg.batterySaver
          ? 50
          : cfg.renderQuality === "balanced"
            ? 24
            : 16;

      if (nowTs - lastUpdate < minDelta) return;
      const dt = Math.min(0.08, Math.max(0.008, (nowTs - lastTs) / 1000));
      lastTs = nowTs;
      lastUpdate = nowTs;

      const snap = perfRef.current!.sample(nowTs, dt, cs, cfg, rm);
      snapshotRef.current = snap;

      if (isPlaying) {
        audioLevelRef.current = snap.speechEnergy;
      }

      // Crossfade to matching real video clip ONLY when clip key changes
      if (snap.recommendedClip !== lastClip) {
        lastClip = snap.recommendedClip;
        setActiveClipKey(snap.recommendedClip);
      }

      // Drive real pixel-locked photorealistic keyframes at 60fps (zero React re-renders!)
      if (cfg.mode === "living_portrait" && !videoShowingRef.current) {
        const layers = layerRefs.current;
        const bs = snap.blendshapes;
        const emoScale = cfg.emotionalAnimationEnabled
          ? Math.max(0.25, Math.min(1.15, cfg.expressionIntensity / 75))
          : 0;
        const cueW = snap.cueWeight;

        // Determine smooth full-face emotional targets
        const target = {
          smile: 0,
          laugh: 0,
          surprise: 0,
          shy: 0,
          thinking: 0,
          irritated: 0,
        };

        if (cfg.emotionalAnimationEnabled) {
          if (snap.emotion === "laughing") {
            target.laugh = Math.max(0.75, cueW) * emoScale;
          } else if (snap.emotion === "surprised") {
            target.surprise = Math.max(0.78, cueW) * emoScale;
          } else if (snap.emotion === "shy") {
            target.shy = Math.max(0.78, cueW) * emoScale;
          } else if (snap.emotion === "irritated") {
            target.irritated = Math.max(0.76, cueW) * emoScale;
          } else if (snap.emotion === "thinking" || snap.emotion === "curious") {
            target.thinking = Math.max(0.72, cueW) * emoScale;
          } else if (snap.emotion === "playful" || snap.emotion === "comforting") {
            target.smile = Math.max(0.68, cueW) * emoScale;
          } else if (snap.emotion === "listening") {
            target.smile = 0.24 * emoScale;
          } else if (snap.emotion === "speaking" || snap.emotion === "performing") {
            target.smile = 0.16 * emoScale;
          }
        }

        // Smooth organic crossfade rates so emotions blossom & settle naturally
        const ew = emotionWeightsRef.current;
        const emoDamp = Math.min(1, dt * 6.5);
        ew.smile += (target.smile - ew.smile) * emoDamp;
        ew.laugh += (target.laugh - ew.laugh) * emoDamp;
        ew.surprise += (target.surprise - ew.surprise) * emoDamp;
        ew.shy += (target.shy - ew.shy) * emoDamp;
        ew.thinking += (target.thinking - ew.thinking) * emoDamp;
        ew.irritated += (target.irritated - ew.irritated) * emoDamp;

        setLayerOpacity(layers.smile, ew.smile);
        setLayerOpacity(layers.laugh, ew.laugh);
        setLayerOpacity(layers.surprise, ew.surprise);
        setLayerOpacity(layers.shy, ew.shy);
        setLayerOpacity(layers.thinking, ew.thinking);
        setLayerOpacity(layers.irritated, ew.irritated);

        // Drive genuine photographed coarticulated lip-sync frames from real Web Audio playback clock
        let ahAmt = 0;
        let eeAmt = 0;
        let ooAmt = 0;
        if (
          isPlaying &&
          cfg.lipSyncEnabled &&
          cfg.lipSyncQuality !== "off" &&
          snap.speechEnergy > 0.035 &&
          ew.laugh < 0.65
        ) {
          const closedFactor = clamp01(1 - bs.mouthClose * 0.92);
          const round = Math.max(bs.mouthPucker, bs.mouthFunnel);
          const smileSpread = (bs.mouthSmileLeft + bs.mouthSmileRight) * 0.5;
          const openJaw = bs.jawOpen;

          if (snap.viseme === "O" || snap.viseme === "U" || round > 0.4) {
            ooAmt = clamp01(Math.max(round, openJaw * 0.72) * (0.55 + snap.speechEnergy * 0.55)) * closedFactor;
            ahAmt = clamp01(openJaw * 0.25) * closedFactor;
          } else if (snap.viseme === "E" || snap.viseme === "I" || snap.viseme === "SShCh") {
            eeAmt = clamp01(Math.max(smileSpread * 0.9, openJaw * 0.9, 0.35) * (0.5 + snap.speechEnergy * 0.6)) * closedFactor;
            ahAmt = clamp01(openJaw * 0.3) * closedFactor;
          } else if (snap.viseme === "MBP") {
            // Resting closed lips on M / B / P bilabial closure
            ahAmt = 0;
            eeAmt = 0;
            ooAmt = 0;
          } else {
            // Open vowels (A), alveolar consonants (T/D/R/L), F/V
            ahAmt = clamp01(Math.max(openJaw, snap.speechEnergy * 0.85) * 1.1) * closedFactor;
            eeAmt = clamp01(smileSpread * 0.35) * closedFactor;
          }
        }

        setLayerOpacity(layers.speakAh, ahAmt);
        setLayerOpacity(layers.speakEe, eeAmt);
        setLayerOpacity(layers.speakOo, ooAmt);

        // Drive genuine photographed closed eyelids (crisp natural blink, zero painted bars!)
        const rawBlink = Math.max(bs.eyeBlinkLeft, bs.eyeBlinkRight);
        const blinkAmt = cfg.blinkingEnabled && !rm ? rawBlink * (1 - ew.laugh * 0.65) : 0;
        setLayerOpacity(layers.blink, blinkAmt);
      }

      // Subtle, tasteful ambient rim glow on the FRAME BORDER only
      if (frameRingRef.current && cfg.mode === "living_portrait") {
        if (snap.isSpeaking && snap.speechEnergy > 0.03) {
          const glow = Math.min(0.48, 0.14 + snap.speechEnergy * 0.36);
          frameRingRef.current.style.boxShadow = `0 24px 80px rgba(0,0,0,0.55), 0 0 ${Math.round(
            28 + snap.speechEnergy * 34
          )}px rgba(215,183,122,${glow.toFixed(3)})`;
        } else if (snap.isListening) {
          frameRingRef.current.style.boxShadow =
            "0 24px 80px rgba(0,0,0,0.5), 0 0 36px rgba(140,40,110,0.28)";
        } else {
          frameRingRef.current.style.boxShadow = "0 24px 80px rgba(0,0,0,0.48)";
        }
      }

      // Organic subtle breathing + gentle head poise + pointer parallax (completely natural, zero distortion)
      if (motionRef.current && cfg.mode === "living_portrait") {
        const allowLife =
          cfg.idleAnimationEnabled &&
          cfg.animationEnabled &&
          !rm &&
          !cfg.batterySaver &&
          !videoShowingRef.current;
        if (allowLife) {
          const ptr = pointerRef.current;
          const pDamp = Math.min(1, dt * 3.5);
          ptr.smoothX += (ptr.x - ptr.smoothX) * pDamp;
          ptr.smoothY += (ptr.y - ptr.smoothY) * pDamp;

          const t = nowTs / 1000;
          // Smooth human chest breathing (~13 breaths/min)
          const breath = Math.sin(t * 1.32) * 0.5 + Math.sin(t * 0.61) * 0.18;
          const breathY = -breath * 3.2;
          const breathScale = 1.008 + breath * 0.0065;

          const headOn = cfg.headMovementEnabled;
          const swayX = headOn ? Math.sin(t * 0.53) * 1.6 + ptr.smoothX * -4.5 : 0;
          const swayY = headOn ? ptr.smoothY * -2.8 : 0;
          const tiltDeg = headOn
            ? Math.max(-1.4, Math.min(1.4, snap.headRollDeg * 0.3 + Math.sin(t * 0.43) * 0.35 + ptr.smoothX * 0.35))
            : 0;

          motionRef.current.style.transform = `translate3d(${swayX.toFixed(2)}px, ${(
            breathY + swayY
          ).toFixed(2)}px, 0) scale(${breathScale.toFixed(4)}) rotate(${tiltDeg.toFixed(2)}deg)`;
        } else {
          motionRef.current.style.transform = "translate3d(0, 0, 0)";
        }
      }

      // Optional throttled telemetry push for Settings blendshape preview (max ~10Hz)
      if (onSample && nowTs - lastSamplePush > 100) {
        lastSamplePush = nowTs;
        onSample(snap);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [audioLevelRef]);

  // Real 3D rigged faceplate mode driven by all 25 ARKit-compatible blendshapes
  if (avatarSettings.mode === "holographic_core") {
    return (
      <div className="relative h-full w-full">
        <SpatialCore3D
          coreState={coreState}
          audioLevelRef={audioLevelRef}
          performanceRef={snapshotRef}
          wireframeEnabled={wireframeEnabled}
          reducedMotion={reducedMotion}
          isDark={isDark}
        />
      </div>
    );
  }

  const portraitUrl = assets?.portraitUrl || "/assets/priyu/priyu-portrait.jpg";
  const isSpeaking = coreState === "speaking" || coreState === "singing";
  const isListening = coreState === "listening";

  return (
    <div
      className={`relative flex h-full w-full items-center justify-center overflow-hidden ${
        compact ? "p-2" : "px-3 pt-3 pb-24 sm:px-6 sm:pt-4 sm:pb-24"
      }`}
    >
      {/* Ambient cinematic deep forest green vignette backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: isDark
            ? "radial-gradient(ellipse 68% 72% at 50% 42%, rgba(24, 61, 45, 0.78) 0%, rgba(17, 28, 24, 0.96) 66%, #0c1411 100%)"
            : "radial-gradient(ellipse 70% 72% at 50% 42%, rgba(24, 61, 45, 0.16) 0%, rgba(246, 241, 232, 0.94) 68%, #ede4d5 100%)",
        }}
      />

      {/* Centered Portrait Frame — real pixel-locked photographic expressions, blinking & lip-sync */}
      <div
        ref={frameRingRef}
        className={`relative aspect-[3/4] h-full max-h-[820px] max-w-full overflow-hidden rounded-2xl border transition-colors duration-500 ${
          isSpeaking
            ? "border-[var(--priyu-gold)]/70"
            : isListening
              ? "border-[#8c286e]/65"
              : "border-[var(--priyu-border)]"
        }`}
        style={{ boxShadow: "0 24px 80px rgba(0,0,0,0.48)" }}
      >
        <div
          ref={motionRef}
          className="relative h-full w-full will-change-transform"
          style={{ transformOrigin: "50% 62%" }}
        >
          <AvatarVideoLayer
            portraitUrl={portraitUrl}
            isCustomPortrait={Boolean(assets?.isCustomPortrait)}
            idleVideoUrl={assets?.videoUrl || null}
            clips={assets?.clips}
            activeClipKey={activeClipKey}
            animationEnabled={
              avatarSettings.mode === "living_portrait" && avatarSettings.animationEnabled
            }
            reducedMotion={reducedMotion}
            batterySaver={avatarSettings.batterySaver || avatarSettings.renderQuality === "saver"}
            framing={avatarSettings.framing}
            brightness={avatarSettings.backgroundBrightness}
            layerRefs={layerRefs}
            onVideoShowingChange={handleVideoShowingChange}
          />
        </div>

        {/* Soft bottom cinematic vignette */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-50"
          style={{
            background:
              "linear-gradient(180deg, rgba(17,28,24,0.12) 0%, rgba(17,28,24,0) 20%, rgba(17,28,24,0) 76%, rgba(17,28,24,0.52) 100%)",
          }}
        />

        {!compact && (
          <div className="pointer-events-none absolute right-3.5 bottom-3 z-50 text-[10px] tracking-[0.14em] uppercase text-[#f3e9d9]/65">
            Virtual Avatar
          </div>
        )}
      </div>
    </div>
  );
}
