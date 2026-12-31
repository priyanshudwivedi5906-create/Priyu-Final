import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Check,
  Film,
  Info,
  Play,
  RotateCcw,
  Sparkles,
  Upload,
} from "lucide-react";
import { DEFAULT_AVATAR_SETTINGS } from "../constants/priyu";
import { avatarAssetsApi } from "../services/AvatarAssetManager";
import {
  PerformanceController,
  type PerformanceSnapshot,
} from "../services/PerformanceController";
import type {
  AvatarAssetsInfo,
  AvatarExpressionHint,
  AvatarFraming,
  AvatarMode,
  AvatarRenderQuality,
  AvatarSettingsConfig,
  AvatarVideoQuality,
  ExpressionClipKey,
  FacialBlendshapes,
  LipSyncQuality,
} from "../types/priyu";

interface AvatarSettingsProps {
  avatarSettings: AvatarSettingsConfig;
  reducedMotion: boolean;
  assets: AvatarAssetsInfo | null;
  onChangeAvatar: (patch: Partial<AvatarSettingsConfig>) => void;
  onChangeReducedMotion: (val: boolean) => void;
  onAssetsUpdated: (next: AvatarAssetsInfo) => void;
  onPreviewExpression: (hint: AvatarExpressionHint) => void;
}

const MODE_OPTIONS: Array<{ id: AvatarMode; label: string; desc: string }> = [
  {
    id: "living_portrait",
    label: "Living Portrait",
    desc: "10 pixel-locked photorealistic frames (blink, ah/ee/oo lip-sync, smile, laugh, surprise, shy, thinking, irritation) + optional video clip overrides",
  },
  {
    id: "holographic_core",
    label: "Holographic Core (3D Rig)",
    desc: "Real-time 3D faceplate driven by all 25 ARKit blendshapes & Hindi/Hinglish visemes",
  },
  {
    id: "static_portrait",
    label: "Static Portrait",
    desc: "Pure high-resolution still portrait with zero animation loops",
  },
];

const CLIP_SLOTS: Array<{ key: ExpressionClipKey; label: string }> = [
  { key: "idle", label: "Idle loop" },
  { key: "happy", label: "Happy / Playful" },
  { key: "laugh", label: "Laughter" },
  { key: "surprise", label: "Surprise (Haww!)" },
  { key: "listening", label: "Attentive listening" },
  { key: "thinking", label: "Thoughtful" },
  { key: "shy", label: "Shy (Aap bhi na!)" },
  { key: "comfort", label: "Comforting" },
];

const TEST_PERFORMANCES: Array<{ label: string; hint: AvatarExpressionHint; sampleText?: string }> = [
  { label: "Calm Hindi Greeting", hint: { emotion: "idle", tier: "micro", cue: "greeting", intensity: 0.55 }, sampleText: "Namaste! Main Priyu hoon." },
  { label: "Normal Hinglish", hint: { emotion: "speaking", tier: "micro", cue: "chat", intensity: 0.65 }, sampleText: "Accha ji, aaj kya plan hai?" },
  { label: "Haww! Sach mein?", hint: { emotion: "surprised", tier: "mini", cue: "Haww!", intensity: 0.9 }, sampleText: "Haww! Sach mein?" },
  { label: "Uff... aap bhi na!", hint: { emotion: "shy", tier: "mini", cue: "Aap bhi na!", intensity: 0.78 }, sampleText: "Uff... aap bhi na!" },
  { label: "Genuine Laughter", hint: { emotion: "laughing", tier: "mega", cue: "Hahaha!", intensity: 0.95 }, sampleText: "Hahaha! Ruko ruko!" },
  { label: "Gentle Sigh", hint: { emotion: "comforting", tier: "micro", cue: "Ahh...", intensity: 0.6 }, sampleText: "Ahh... chalo koi baat nahi." },
  { label: "Mock Irritation", hint: { emotion: "irritated", tier: "mini", cue: "Uff!", intensity: 0.74 }, sampleText: "Uff! Kitna tang karte ho!" },
  { label: "Serious / Calm", hint: { emotion: "performing", tier: "micro", cue: "serious", intensity: 0.55 }, sampleText: "Dhyan se sochna zaroori hai." },
  { label: "Silent Listening", hint: { emotion: "listening", tier: "micro", cue: "listening", intensity: 0.6 } },
];

const TRACKED_CHANNELS: Array<{ key: keyof FacialBlendshapes; label: string }> = [
  { key: "eyeBlinkLeft", label: "eyeBlinkLeft" },
  { key: "eyeBlinkRight", label: "eyeBlinkRight" },
  { key: "eyeSquintLeft", label: "eyeSquint" },
  { key: "eyeWideLeft", label: "eyeWide" },
  { key: "browInnerUp", label: "browInnerUp" },
  { key: "browDownLeft", label: "browDown" },
  { key: "browOuterUpLeft", label: "browOuterUp" },
  { key: "cheekSquintLeft", label: "cheekSquint" },
  { key: "jawOpen", label: "jawOpen" },
  { key: "mouthClose", label: "mouthClose" },
  { key: "mouthSmileLeft", label: "mouthSmile" },
  { key: "mouthFrownLeft", label: "mouthFrown" },
  { key: "mouthPucker", label: "mouthPucker" },
  { key: "mouthFunnel", label: "mouthFunnel" },
  { key: "mouthPressLeft", label: "mouthPress" },
];

export function AvatarSettings({
  avatarSettings,
  reducedMotion,
  assets,
  onChangeAvatar,
  onChangeReducedMotion,
  onAssetsUpdated,
  onPreviewExpression,
}: AvatarSettingsProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmPaidVideo, setConfirmPaidVideo] = useState(false);
  const [selectedClipKey, setSelectedClipKey] = useState<ExpressionClipKey>("idle");
  const [videoDuration, setVideoDuration] = useState<"8s" | "10s">("8s");
  const [previewSnap, setPreviewSnap] = useState<PerformanceSnapshot | null>(null);

  // Local diagnostic PerformanceController so users can verify all 25 blendshape transitions right here
  const previewCtrlRef = useRef<PerformanceController | null>(null);
  if (!previewCtrlRef.current) previewCtrlRef.current = new PerformanceController();

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastPush = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - lastPush < 90) return;
      const dt = Math.min(0.08, Math.max(0.01, (now - last) / 1000));
      last = now;
      lastPush = now;
      const snap = previewCtrlRef.current!.sample(now, dt, "standby", avatarSettings, reducedMotion);
      setPreviewSnap(snap);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [avatarSettings, reducedMotion]);

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      setError("Portrait image must be under 6 MB (PNG, JPEG, or WebP).");
      return;
    }
    setBusy("image");
    setError(null);
    setNotice(null);
    try {
      const updated = await avatarAssetsApi.uploadImage(file);
      onAssetsUpdated(updated);
      setNotice("Reference portrait uploaded and applied.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Portrait upload failed.");
    } finally {
      setBusy(null);
    }
  };

  const handleUploadVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      setError("Video clip must be under 25 MB (MP4 or WebM).");
      return;
    }
    setBusy("video");
    setError(null);
    setNotice(null);
    try {
      const updated = await avatarAssetsApi.uploadVideo(file, selectedClipKey);
      onAssetsUpdated(updated);
      setNotice(`Uploaded real "${selectedClipKey}" expression clip.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Video upload failed.");
    } finally {
      setBusy(null);
    }
  };

  const handleGenerateClip = async () => {
    if (!confirmPaidVideo) {
      setError("Check the confirmation box acknowledging paid Gemini API billing before generating video.");
      return;
    }
    setBusy("generate");
    setError(null);
    setNotice(`Generating "${selectedClipKey}" video clip with gemini-omni-1.2-flash (1–3 minutes)...`);
    try {
      const updated = await avatarAssetsApi.generateIdleVideo({
        resolution: avatarSettings.videoQuality,
        duration: videoDuration,
        clipKey: selectedClipKey,
        confirmedPaidGeneration: true,
      });
      onAssetsUpdated(updated);
      setNotice(`Generated "${selectedClipKey}" clip via ${updated.modelUsed} and activated automatically.`);
    } catch (err: any) {
      if (err?.requiresPaidKey) {
        setError(
          "Video generation requires a paid Gemini API key with billing enabled for gemini-omni-1.2-flash. You can still upload your own MP4/WebM clips below, or use the clean photorealistic portrait / 3D blendshape rig right now."
        );
      } else {
        setError(err instanceof Error ? err.message : "Video clip generation failed.");
      }
      setNotice(null);
    } finally {
      setBusy(null);
    }
  };

  const handleResetAll = async () => {
    setBusy("reset");
    setError(null);
    setNotice(null);
    try {
      const updated = await avatarAssetsApi.resetAssets();
      onAssetsUpdated(updated);
      onChangeAvatar(DEFAULT_AVATAR_SETTINGS);
      onChangeReducedMotion(false);
      setNotice("Restored default portrait and all V23.0 avatar settings.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not restore default assets.");
    } finally {
      setBusy(null);
    }
  };

  const runPreviewTest = (item: (typeof TEST_PERFORMANCES)[number]) => {
    if (item.sampleText) previewCtrlRef.current?.setUtterance(item.sampleText);
    previewCtrlRef.current?.triggerHint(item.hint);
    onPreviewExpression(item.hint);
    setNotice(`Triggered "${item.label}" — live blendshape envelope running below and active on Portrait / 3D Rig.`);
  };

  return (
    <div className="space-y-6 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--priyu-border)] pb-4">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-wide text-[var(--priyu-text)]">
            Avatar Performance Studio
          </h2>
          <p className="mt-1 text-xs text-[var(--priyu-text-muted)]">
            Zero painted mouth ellipses or fake eyelid overlays. Drives 10 real pixel-locked photorealistic
            expression, blinking, and lip-sync frames, plus optional MP4/WebM clips and the 25-channel 3D rig.
          </p>
        </div>
        <button
          type="button"
          onClick={handleResetAll}
          disabled={busy !== null}
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs text-[var(--priyu-text-muted)] hover:border-amber-500/50 hover:text-amber-400 cursor-pointer disabled:opacity-50"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Restore Default
        </button>
      </div>

      {/* Honest Engine Evaluation Notice */}
      <div className="flex gap-2.5 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3.5 text-xs leading-relaxed text-[var(--priyu-text-muted)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--priyu-accent)]" />
        <div>
          <strong className="text-[var(--priyu-text)]">Honest capability status:</strong>{" "}
          Dedicated neural talking-head video servers (such as NVIDIA Audio2Face-2D/3D or LivePortrait) are not
          hosted inside this environment. Instead of fake painted overlays, <strong>Living Portrait</strong>{" "}
          now composites 10 real, identity-locked photorealistic photographs (closed-eye blink,{" "}
          <em>ah/ee/oo</em> lip shapes, smile, laugh, surprise, shy, thinking, and playful irritation) with
          soft feathered blending, organic breathing, and optional MP4/WebM clip overrides.{" "}
          <strong>Holographic Core (3D Rig)</strong> drives real 3D geometry from all 25 ARKit blendshapes.
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-md border border-[var(--priyu-accent)]/40 bg-[var(--priyu-accent-soft)] p-3 text-xs text-[var(--priyu-text)]">
          {notice}
        </div>
      )}

      {/* Mode Selector */}
      <div className="space-y-2.5">
        <div className="text-xs font-medium uppercase tracking-wider text-[var(--priyu-text-muted)]">
          Appearance Mode
        </div>
        <div className="grid gap-2.5 sm:grid-cols-3">
          {MODE_OPTIONS.map((opt) => {
            const active = avatarSettings.mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeAvatar({ mode: opt.id })}
                className={`rounded-lg border p-3.5 text-left transition-colors cursor-pointer ${
                  active
                    ? "border-[var(--priyu-accent)] bg-[var(--priyu-accent-soft)]"
                    : "border-[var(--priyu-border)] bg-[var(--priyu-bg)] hover:border-[var(--priyu-accent)]/60"
                }`}
              >
                <div className="text-sm font-semibold text-[var(--priyu-text)]">{opt.label}</div>
                <div className="mt-1 text-xs leading-relaxed text-[var(--priyu-text-muted)]">
                  {opt.desc}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Real Functional Controls Grid */}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <label htmlFor="expr-intensity" className="font-medium">
              Facial expression intensity
            </label>
            <span className="font-mono">{avatarSettings.expressionIntensity}%</span>
          </div>
          <input
            id="expr-intensity"
            type="range"
            min={0}
            max={100}
            value={avatarSettings.expressionIntensity}
            onChange={(e) => onChangeAvatar({ expressionIntensity: Number(e.target.value) })}
            className="w-full accent-[#d7b77a]"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <label htmlFor="bg-brightness" className="font-medium">
              Portrait brightness
            </label>
            <span className="font-mono">{avatarSettings.backgroundBrightness}%</span>
          </div>
          <input
            id="bg-brightness"
            type="range"
            min={55}
            max={120}
            value={avatarSettings.backgroundBrightness}
            onChange={(e) => onChangeAvatar({ backgroundBrightness: Number(e.target.value) })}
            className="w-full accent-[#d7b77a]"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <label htmlFor="sync-offset" className="font-medium">
              Audio-to-visual sync offset
            </label>
            <span className="font-mono">
              {avatarSettings.syncOffsetMs > 0 ? "+" : ""}
              {avatarSettings.syncOffsetMs}ms
            </span>
          </div>
          <input
            id="sync-offset"
            type="range"
            min={-250}
            max={250}
            step={10}
            value={avatarSettings.syncOffsetMs}
            onChange={(e) => onChangeAvatar({ syncOffsetMs: Number(e.target.value) })}
            className="w-full accent-[#d7b77a]"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="avatar-framing" className="text-xs font-medium">
            Portrait framing
          </label>
          <select
            id="avatar-framing"
            value={avatarSettings.framing}
            onChange={(e) => onChangeAvatar({ framing: e.target.value as AvatarFraming })}
            className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-2 text-sm"
          >
            <option value="close_up">Close-up face</option>
            <option value="balanced">Balanced portrait</option>
            <option value="shoulders">Full shoulders &amp; saree</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="lipsync-quality" className="text-xs font-medium">
            Lip-sync quality
          </label>
          <select
            id="lipsync-quality"
            value={avatarSettings.lipSyncQuality}
            onChange={(e) =>
              onChangeAvatar({
                lipSyncQuality: e.target.value as LipSyncQuality,
                lipSyncEnabled: e.target.value !== "off",
              })
            }
            className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-2 text-sm"
          >
            <option value="auto">Auto (Playback Clock + Spectral)</option>
            <option value="high">High (60fps coarticulated)</option>
            <option value="balanced">Balanced (30fps)</option>
            <option value="off">Off</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="render-quality" className="text-xs font-medium">
            Rendering quality
          </label>
          <select
            id="render-quality"
            value={avatarSettings.renderQuality}
            onChange={(e) =>
              onChangeAvatar({
                renderQuality: e.target.value as AvatarRenderQuality,
                batterySaver: e.target.value === "saver",
              })
            }
            className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-2 text-sm"
          >
            <option value="ultra">Ultra (60fps)</option>
            <option value="high">High (Adaptive)</option>
            <option value="balanced">Balanced (30fps)</option>
            <option value="saver">Battery Saver (Low FPS, pause videos)</option>
          </select>
        </div>
      </div>

      {/* Real Functional Toggles */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 border-t border-[var(--priyu-border)] pt-4">
        <label className="flex items-center gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={avatarSettings.blinkingEnabled}
            onChange={(e) => onChangeAvatar({ blinkingEnabled: e.target.checked })}
            className="accent-[#d7b77a]"
          />
          Natural blinking (3D rig &amp; idle)
        </label>
        <label className="flex items-center gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={avatarSettings.eyeMovementEnabled}
            onChange={(e) => onChangeAvatar({ eyeMovementEnabled: e.target.checked })}
            className="accent-[#d7b77a]"
          />
          Subtle eye movement &amp; gaze
        </label>
        <label className="flex items-center gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={avatarSettings.headMovementEnabled}
            onChange={(e) => onChangeAvatar({ headMovementEnabled: e.target.checked })}
            className="accent-[#d7b77a]"
          />
          Restrained head posture
        </label>
        <label className="flex items-center gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={avatarSettings.emotionalAnimationEnabled}
            onChange={(e) => onChangeAvatar({ emotionalAnimationEnabled: e.target.checked })}
            className="accent-[#d7b77a]"
          />
          Emotional facial animation
        </label>
        <label className="flex items-center gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={avatarSettings.idleAnimationEnabled}
            onChange={(e) => onChangeAvatar({ idleAnimationEnabled: e.target.checked })}
            className="accent-[#d7b77a]"
          />
          Idle video &amp; breathing motion
        </label>
        <label className="flex items-center gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={reducedMotion}
            onChange={(e) => onChangeReducedMotion(e.target.checked)}
            className="accent-[#d7b77a]"
          />
          Reduced motion accessibility
        </label>
      </div>

      {/* Expression Validation Suite & Live Blendshape Channel Monitor */}
      <div className="space-y-3 border-t border-[var(--priyu-border)] pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--priyu-text)]">
              Expression Performance Preview &amp; Validation
            </h3>
            <p className="text-xs text-[var(--priyu-text-muted)]">
              Trigger real onset → peak → hold → release envelopes across coordinated Action Units.
            </p>
          </div>
          {previewSnap && (
            <span className="font-mono text-xs text-[var(--priyu-accent)]">
              {previewSnap.emotion} · {previewSnap.phase} · viseme:{previewSnap.viseme}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {TEST_PERFORMANCES.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => runPreviewTest(item)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-1.5 text-xs hover:border-[var(--priyu-accent)] cursor-pointer"
            >
              <Play className="h-3 w-3 text-[var(--priyu-accent)]" />
              {item.label}
            </button>
          ))}
        </div>

        {previewSnap && (
          <div className="grid gap-x-4 gap-y-1.5 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3 sm:grid-cols-3">
            {TRACKED_CHANNELS.map(({ key, label }) => {
              const val = Math.max(0, Math.min(1, previewSnap.blendshapes[key] || 0));
              return (
                <div key={key} className="flex items-center gap-2 text-[11px]">
                  <span className="w-24 shrink-0 truncate font-mono text-[var(--priyu-text-muted)]">
                    {label}
                  </span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--priyu-surface-muted)]">
                    <div
                      className="h-full bg-[var(--priyu-accent)] transition-[width] duration-75"
                      style={{ width: `${Math.round(val * 100)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Reference Image & Real Expression Video Clips */}
      <div className="grid gap-4 border-t border-[var(--priyu-border)] pt-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Camera className="h-4 w-4 text-[var(--priyu-accent)]" />
            Authorized Reference Portrait
          </div>
          <p className="text-xs text-[var(--priyu-text-muted)]">
            Active: {assets?.isCustomPortrait ? "Custom uploaded photo" : "Default virtual portrait"}.
            Upload PNG, JPEG, or WebP (max 6 MB).
          </p>
          <label className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-3 py-2 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            {busy === "image" ? "Uploading..." : "Upload Portrait Photo"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={busy !== null}
              onChange={handleUploadImage}
              className="sr-only"
            />
          </label>
        </div>

        <div className="space-y-3 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Film className="h-4 w-4 text-[var(--priyu-accent)]" />
            Real Expression Video Clip Library
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={selectedClipKey}
              onChange={(e) => setSelectedClipKey(e.target.value as ExpressionClipKey)}
              aria-label="Expression video clip slot"
              className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-2.5 py-1.5 text-xs"
            >
              {CLIP_SLOTS.map((slot) => (
                <option key={slot.key} value={slot.key}>
                  {slot.label} {assets?.clips?.[slot.key] ? "✓" : ""}
                </option>
              ))}
            </select>
            <select
              value={avatarSettings.videoQuality}
              onChange={(e) => onChangeAvatar({ videoQuality: e.target.value as AvatarVideoQuality })}
              aria-label="Video quality"
              className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-2.5 py-1.5 text-xs"
            >
              <option value="720p">720p</option>
              <option value="1080p">1080p</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px] text-[var(--priyu-text-muted)]">
            {CLIP_SLOTS.map((s) => (
              <span
                key={s.key}
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 ${
                  assets?.clips?.[s.key]
                    ? "border-[var(--priyu-accent)]/50 text-[var(--priyu-accent)]"
                    : "border-[var(--priyu-border)] opacity-65"
                }`}
              >
                {assets?.clips?.[s.key] && <Check className="h-2.5 w-2.5" />}
                {s.key}
              </span>
            ))}
          </div>
          <label className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-3 py-2 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            {busy === "video" ? "Uploading..." : `Upload "${selectedClipKey}" MP4/WebM`}
            <input
              type="file"
              accept="video/mp4,video/webm"
              disabled={busy !== null}
              onChange={handleUploadVideo}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {/* Opt-In Paid Gemini Omni Video Clip Generation */}
      <div className="space-y-3 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles className="h-4 w-4 text-[var(--priyu-accent)]" />
            Generate &ldquo;{selectedClipKey}&rdquo; Clip ({assets?.omniModel || "gemini-omni-1.2-flash"})
          </div>
          <select
            value={videoDuration}
            onChange={(e) => setVideoDuration(e.target.value as "8s" | "10s")}
            aria-label="Clip duration"
            className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-2.5 py-1 text-xs"
          >
            <option value="8s">8s loop</option>
            <option value="10s">10s loop</option>
          </select>
        </div>
        <p className="text-xs leading-relaxed text-[var(--priyu-text-muted)]">
          Optional real video generation for genuine eyelid blinks, breathing, and natural facial expressions
          using your exact reference portrait. Requires a paid Gemini API key with billing enabled and runs
          only when you explicitly confirm below.
        </p>
        <label className="flex items-center gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={confirmPaidVideo}
            onChange={(e) => setConfirmPaidVideo(e.target.checked)}
            className="accent-[#d7b77a]"
          />
          I confirm this may incur paid Gemini API video generation charges on my configured key.
        </label>
        <button
          type="button"
          disabled={busy !== null || !confirmPaidVideo}
          onClick={handleGenerateClip}
          className="inline-flex items-center gap-1.5 rounded-md bg-[var(--priyu-accent)] px-4 py-2 text-xs font-semibold text-[#111c18] hover:opacity-90 disabled:opacity-45 cursor-pointer"
        >
          <Sparkles className="h-3.5 w-3.5" />
          {busy === "generate"
            ? `Generating ${selectedClipKey} clip...`
            : `Generate ${avatarSettings.videoQuality} "${selectedClipKey}" Loop`}
        </button>
      </div>
    </div>
  );
}
