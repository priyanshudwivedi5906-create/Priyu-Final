import { useEffect, useRef, useState } from "react";
import type { AvatarFraming, ExpressionClipKey } from "../types/priyu";

export const PRIYU_KEYFRAME_URLS = {
  blink: "/assets/priyu/frames/blink.jpg",
  smile: "/assets/priyu/frames/smile.jpg",
  laugh: "/assets/priyu/frames/laugh.jpg",
  surprise: "/assets/priyu/frames/surprise.jpg",
  shy: "/assets/priyu/frames/shy.jpg",
  thinking: "/assets/priyu/frames/thinking.jpg",
  irritated: "/assets/priyu/frames/irritated.jpg",
  speakAh: "/assets/priyu/frames/speak_ah.jpg",
  speakEe: "/assets/priyu/frames/speak_ee.jpg",
  speakOo: "/assets/priyu/frames/speak_oo.jpg",
} as const;

export type PriyuKeyframeName = keyof typeof PRIYU_KEYFRAME_URLS;

export type PriyuLayerRefs = Partial<Record<PriyuKeyframeName, HTMLImageElement | null>>;

interface AvatarVideoLayerProps {
  portraitUrl: string;
  isCustomPortrait: boolean;
  idleVideoUrl: string | null;
  clips?: Partial<Record<ExpressionClipKey, string>>;
  activeClipKey: ExpressionClipKey;
  animationEnabled: boolean;
  reducedMotion: boolean;
  batterySaver: boolean;
  framing: AvatarFraming;
  brightness: number; // 55..120
  layerRefs: React.MutableRefObject<PriyuLayerRefs>;
  onVideoShowingChange?: (showing: boolean) => void;
}

export function getFramingTransform(framing: AvatarFraming): string {
  if (framing === "close_up") return "scale(1.16) translate3d(0, 6.5%, 0)";
  if (framing === "shoulders") return "scale(1.0) translate3d(0, 0, 0)";
  return "scale(1.04) translate3d(0, 1.8%, 0)";
}

// Twin feathered eye-socket mask for real photographed closed eyelids (leaves bindi/nose/mouth untouched)
const EYE_BLINK_MASK: React.CSSProperties = {
  WebkitMaskImage:
    "radial-gradient(ellipse 10.5% 4.5% at 42.6% 34.3%, #000 54%, transparent 100%), radial-gradient(ellipse 10.5% 4.5% at 58.1% 34.1%, #000 54%, transparent 100%)",
  maskImage:
    "radial-gradient(ellipse 10.5% 4.5% at 42.6% 34.3%, #000 54%, transparent 100%), radial-gradient(ellipse 10.5% 4.5% at 58.1% 34.1%, #000 54%, transparent 100%)",
  WebkitMaskComposite: "source-over",
  maskComposite: "add",
};

// Feathered lower-face mouth/jaw/nasolabial mask for real photographed coarticulated lip-sync
const MOUTH_REGION_MASK: React.CSSProperties = {
  WebkitMaskImage: "radial-gradient(ellipse 18.5% 10.8% at 50.6% 46.2%, #000 52%, transparent 100%)",
  maskImage: "radial-gradient(ellipse 18.5% 10.8% at 50.6% 46.2%, #000 52%, transparent 100%)",
};

const EMOTION_LAYERS: Array<{ name: PriyuKeyframeName; alt: string }> = [
  { name: "smile", alt: "" },
  { name: "laugh", alt: "" },
  { name: "surprise", alt: "" },
  { name: "shy", alt: "" },
  { name: "thinking", alt: "" },
  { name: "irritated", alt: "" },
];

const LIP_LAYERS: Array<{ name: PriyuKeyframeName }> = [
  { name: "speakAh" },
  { name: "speakEe" },
  { name: "speakOo" },
];

/**
 * PRIYU V23.1 Photorealistic Multi-Layer Avatar Compositor.
 * - Zero painted overlays, zero black ellipses, zero CSS lip stretching, zero artificial eyelid bars.
 * - Layers 10 pixel-locked 896×1200 real photographic frames generated directly from the authorized
 *   reference portrait: full-face emotions (smile/laugh/surprise/shy/thinking/irritated),
 *   coarticulated lip-sync frames (ah/ee/oo), and real closed-eyelid blink frame with soft feathered masks.
 * - Automatically prefers uploaded/generated MP4/WebM expression videos whenever available.
 */
export function AvatarVideoLayer({
  portraitUrl,
  isCustomPortrait,
  idleVideoUrl,
  clips,
  activeClipKey,
  animationEnabled,
  reducedMotion,
  batterySaver,
  framing,
  brightness,
  layerRefs,
  onVideoShowingChange,
}: AvatarVideoLayerProps) {
  const activeVideoRef = useRef<HTMLVideoElement | null>(null);
  const [failedUrls, setFailedUrls] = useState<Set<string>>(() => new Set());
  const [readyUrl, setReadyUrl] = useState<string | null>(null);

  const allowVideo = animationEnabled && !reducedMotion && !batterySaver;
  const allowKeyframes = !isCustomPortrait && animationEnabled && !reducedMotion;

  // Preload all identity-locked expression frames once so first blink & first word have zero flash
  useEffect(() => {
    if (!allowKeyframes) return;
    for (const url of Object.values(PRIYU_KEYFRAME_URLS)) {
      const img = new Image();
      img.decoding = "async";
      img.src = url;
    }
  }, [allowKeyframes]);

  // Choose exact matching expression clip if available, otherwise gracefully fall back to idle loop
  const preferredUrl =
    clips?.[activeClipKey] ||
    (activeClipKey !== "idle" ? clips?.idle : null) ||
    idleVideoUrl ||
    null;

  const activeUrl =
    allowVideo && preferredUrl && !failedUrls.has(preferredUrl) ? preferredUrl : null;

  useEffect(() => {
    setFailedUrls(new Set());
    setReadyUrl(null);
  }, [idleVideoUrl, clips]);

  const showingVideo = Boolean(activeUrl && readyUrl === activeUrl);

  useEffect(() => {
    onVideoShowingChange?.(showingVideo);
  }, [showingVideo, onVideoShowingChange]);

  // Pause video cleanly when tab is hidden to conserve GPU and battery
  useEffect(() => {
    if (!activeUrl) return;
    const onVis = () => {
      const vid = activeVideoRef.current;
      if (!vid) return;
      if (document.hidden) vid.pause();
      else vid.play().catch(() => {});
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [activeUrl]);

  const filterStyle = `brightness(${Math.max(55, Math.min(125, brightness)) / 100}) contrast(1.02)`;
  const frameTransform = getFramingTransform(framing);

  return (
    <div
      className="relative h-full w-full overflow-hidden select-none"
      style={{
        transform: frameTransform,
        transformOrigin: "50% 38%",
        transition: "transform 420ms cubic-bezier(0.22, 1, 0.36, 1)",
      }}
    >
      {/* z-0: Authorized high-resolution portrait remains untouched underneath for instant first paint */}
      <img
        src={portraitUrl}
        alt="PRIYU virtual avatar portrait"
        draggable={false}
        style={{
          objectPosition: "50% 50%",
          filter: filterStyle,
        }}
        className={`h-full w-full object-cover transition-opacity duration-500 ${
          showingVideo ? "opacity-0" : "opacity-100"
        }`}
      />

      {/* z-10..z-30: Real pixel-locked photographic frames (hidden gracefully when a real video plays or custom portrait is used) */}
      {allowKeyframes && !showingVideo && (
        <>
          {/* z-10: Coherent full-face emotions (eyes, brows, cheeks, jaw, lips move naturally together) */}
          {EMOTION_LAYERS.map(({ name }) => (
            <img
              key={name}
              ref={(el) => {
                layerRefs.current[name] = el;
              }}
              src={PRIYU_KEYFRAME_URLS[name]}
              alt=""
              aria-hidden="true"
              draggable={false}
              decoding="async"
              style={{
                objectPosition: "50% 50%",
                filter: filterStyle,
                opacity: 0,
              }}
              className="pointer-events-none absolute inset-0 z-10 h-full w-full object-cover will-change-[opacity]"
            />
          ))}

          {/* z-20: Real photographic coarticulated lip-sync frames blended softly over mouth/jaw */}
          {LIP_LAYERS.map(({ name }) => (
            <img
              key={name}
              ref={(el) => {
                layerRefs.current[name] = el;
              }}
              src={PRIYU_KEYFRAME_URLS[name]}
              alt=""
              aria-hidden="true"
              draggable={false}
              decoding="async"
              style={{
                ...MOUTH_REGION_MASK,
                objectPosition: "50% 50%",
                filter: filterStyle,
                opacity: 0,
              }}
              className="pointer-events-none absolute inset-0 z-20 h-full w-full object-cover will-change-[opacity]"
            />
          ))}

          {/* z-30: Real photographed closed eyelids blended over eye sockets (works even while smiling/speaking!) */}
          <img
            ref={(el) => {
              layerRefs.current.blink = el;
            }}
            src={PRIYU_KEYFRAME_URLS.blink}
            alt=""
            aria-hidden="true"
            draggable={false}
            decoding="async"
            style={{
              ...EYE_BLINK_MASK,
              objectPosition: "50% 50%",
              filter: filterStyle,
              opacity: 0,
            }}
            className="pointer-events-none absolute inset-0 z-30 h-full w-full object-cover will-change-[opacity]"
          />
        </>
      )}

      {/* z-40: Genuine looping uploaded/generated MP4/WebM clip (overrides keyframes seamlessly when present) */}
      {activeUrl && (
        <video
          key={activeUrl}
          ref={activeVideoRef}
          src={activeUrl}
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          poster={portraitUrl}
          onCanPlay={(e) => {
            setReadyUrl(activeUrl);
            e.currentTarget.play().catch(() => {
              setFailedUrls((prev) => new Set(prev).add(activeUrl));
            });
          }}
          onError={() => {
            setFailedUrls((prev) => new Set(prev).add(activeUrl));
            setReadyUrl((curr) => (curr === activeUrl ? null : curr));
          }}
          style={{
            objectPosition: "50% 50%",
            filter: filterStyle,
          }}
          className={`absolute inset-0 z-40 h-full w-full object-cover transition-opacity duration-700 ${
            showingVideo ? "opacity-100" : "opacity-0"
          }`}
        />
      )}
    </div>
  );
}
