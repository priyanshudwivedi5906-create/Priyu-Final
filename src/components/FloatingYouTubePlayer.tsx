import { useEffect, useRef, useState } from "react";
import {
  ExternalLink,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { ActiveYouTubeState } from "../types/priyu";

interface FloatingYouTubePlayerProps {
  activeVideo: ActiveYouTubeState | null;
  onClose: () => void;
}

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const VALID_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

let ytApiPromise: Promise<any> | null = null;

function loadYouTubeIframeApi(): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser required."));
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      resolve(window.YT);
    };

    if (!existingScript) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error("Could not load YouTube IFrame Player API."));
      };
      document.head.appendChild(script);
    }

    window.setTimeout(() => {
      if (!window.YT?.Player) {
        ytApiPromise = null;
        reject(new Error("YouTube player script timed out."));
      }
    }, 10000);
  });

  return ytApiPromise;
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (VALID_VIDEO_ID_RE.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "youtu.be") {
      const candidate = url.pathname.replace(/^\//, "").split("/")[0];
      return VALID_VIDEO_ID_RE.test(candidate) ? candidate : null;
    }
    if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
      const v = url.searchParams.get("v");
      if (v && VALID_VIDEO_ID_RE.test(v)) return v;
      const parts = url.pathname.split("/").filter(Boolean);
      const embedIdx = parts.findIndex((p) => p === "embed" || p === "shorts" || p === "live");
      if (embedIdx >= 0 && parts[embedIdx + 1] && VALID_VIDEO_ID_RE.test(parts[embedIdx + 1])) {
        return parts[embedIdx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function FloatingYouTubePlayer({ activeVideo, onClose }: FloatingYouTubePlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<any>(null);
  const lastCmdSeqRef = useRef<number>(-1);
  const [minimized, setMinimized] = useState(false);
  const [ready, setReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(80);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const validId = activeVideo && VALID_VIDEO_ID_RE.test(activeVideo.videoId) ? activeVideo.videoId : null;
  const watchUrl = validId ? `https://www.youtube.com/watch?v=${validId}` : "https://www.youtube.com";

  // Mount/update official YouTube IFrame Player API
  useEffect(() => {
    if (!validId) return;
    let cancelled = false;
    setErrorMsg(null);
    setReady(false);
    setCurrentTime(0);
    setDuration(0);

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !containerRef.current) return;
        if (playerRef.current?.loadVideoById) {
          playerRef.current.loadVideoById(validId);
          setReady(true);
          return;
        }
        playerRef.current = new YT.Player(containerRef.current, {
          width: "100%",
          height: "100%",
          videoId: validId,
          playerVars: {
            autoplay: 1,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
          },
          events: {
            onReady: (ev: any) => {
              if (cancelled) return;
              setReady(true);
              try {
                ev.target.setVolume(volume);
                setDuration(Number(ev.target.getDuration?.() || 0));
                ev.target.playVideo?.();
              } catch {
                // Autoplay may be blocked by browser policy until user interacts
              }
            },
            onStateChange: (ev: any) => {
              if (cancelled) return;
              // 1 = playing, 2 = paused, 0 = ended
              setIsPlaying(ev.data === 1);
              try {
                const dur = Number(ev.target.getDuration?.() || 0);
                if (dur > 0) setDuration(dur);
              } catch {
                // ignore
              }
            },
            onError: (ev: any) => {
              if (cancelled) return;
              const code = Number(ev?.data);
              if (code === 101 || code === 150) {
                setErrorMsg("The video owner disabled embedded playback. Open it directly on YouTube.");
              } else if (code === 100) {
                setErrorMsg("This video was removed or is private.");
              } else {
                setErrorMsg("Could not play this video in the embedded player.");
              }
            },
          },
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : "Failed to initialize YouTube player.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [validId]);

  // Clean up player when popup closes
  useEffect(() => {
    if (!validId && playerRef.current) {
      try {
        playerRef.current.destroy?.();
      } catch {
        // ignore
      }
      playerRef.current = null;
    }
  }, [validId]);

  useEffect(() => {
    return () => {
      if (playerRef.current) {
        try {
          playerRef.current.destroy?.();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
    };
  }, []);

  // Poll real playback time while playing
  useEffect(() => {
    if (!ready || !isPlaying) return;
    const id = window.setInterval(() => {
      try {
        const t = Number(playerRef.current?.getCurrentTime?.() || 0);
        const d = Number(playerRef.current?.getDuration?.() || 0);
        setCurrentTime(t);
        if (d > 0) setDuration(d);
      } catch {
        // ignore
      }
    }, 800);
    return () => window.clearInterval(id);
  }, [ready, isPlaying]);

  // Execute voice/UI commands keyed by seq
  useEffect(() => {
    const cmd = activeVideo?.command;
    if (!cmd || cmd.seq === lastCmdSeqRef.current) return;
    lastCmdSeqRef.current = cmd.seq;
    const p = playerRef.current;
    if (!p) return;

    try {
      if (cmd.type === "pause") {
        p.pauseVideo?.();
      } else if (cmd.type === "resume" || cmd.type === "play") {
        p.playVideo?.();
      } else if (cmd.type === "seek" && typeof cmd.value === "number") {
        p.seekTo?.(Math.max(0, cmd.value), true);
        setCurrentTime(Math.max(0, cmd.value));
      } else if (cmd.type === "set_volume" && typeof cmd.value === "number") {
        const clamped = Math.max(0, Math.min(100, Math.round(cmd.value)));
        p.setVolume?.(clamped);
        setVolume(clamped);
        if (clamped > 0 && muted) {
          p.unMute?.();
          setMuted(false);
        }
      } else if (cmd.type === "mute") {
        p.mute?.();
        setMuted(true);
      } else if (cmd.type === "unmute") {
        p.unMute?.();
        setMuted(false);
      }
    } catch {
      // ignore player timing errors
    }
  }, [activeVideo?.command, muted]);

  if (!activeVideo || !validId) return null;

  const formatSec = (s: number) => {
    const total = Math.max(0, Math.floor(s));
    const m = Math.floor(total / 60);
    const r = total % 60;
    return `${m}:${String(r).padStart(2, "0")}`;
  };

  const togglePlay = () => {
    const p = playerRef.current;
    if (!p) return;
    if (isPlaying) p.pauseVideo?.();
    else p.playVideo?.();
  };

  const toggleMute = () => {
    const p = playerRef.current;
    if (!p) return;
    if (muted) {
      p.unMute?.();
      setMuted(false);
    } else {
      p.mute?.();
      setMuted(true);
    }
  };

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    const p = playerRef.current;
    if (p) {
      p.setVolume?.(val);
      if (val > 0 && muted) {
        p.unMute?.();
        setMuted(false);
      }
    }
  };

  const handleSeek = (val: number) => {
    setCurrentTime(val);
    playerRef.current?.seekTo?.(val, true);
  };

  const handleFullscreen = () => {
    const iframe = playerRef.current?.getIframe?.();
    if (iframe?.requestFullscreen) {
      iframe.requestFullscreen().catch(() => {});
    }
  };

  return (
    <aside
      aria-label="Floating YouTube Player"
      className={`fixed bottom-4 right-4 z-50 flex flex-col overflow-hidden rounded-xl border border-[var(--priyu-border)] bg-[var(--priyu-surface)] shadow-2xl transition-all ${
        minimized ? "w-72" : "w-[min(390px,calc(100vw-2rem))]"
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--priyu-border)] bg-[var(--priyu-surface-muted)] px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-semibold text-[var(--priyu-text)]">
            {activeVideo.title || "YouTube Video"}
          </div>
          {activeVideo.channelTitle && (
            <div className="truncate text-[10px] text-[var(--priyu-text-muted)]">
              {activeVideo.channelTitle}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1">
          <a
            href={watchUrl}
            target="_blank"
            rel="noreferrer"
            title="Open on YouTube"
            aria-label="Open on YouTube"
            className="rounded p-1 text-[var(--priyu-text-muted)] hover:text-[var(--priyu-accent)]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <button
            type="button"
            onClick={() => setMinimized((m) => !m)}
            aria-label={minimized ? "Expand player" : "Minimize player"}
            className="rounded p-1 text-[var(--priyu-text-muted)] hover:text-[var(--priyu-text)] cursor-pointer"
          >
            {minimized ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close YouTube player"
            className="rounded p-1 text-[var(--priyu-text-muted)] hover:text-amber-400 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Video Surface (kept mounted even when minimized so audio continues) */}
      <div className={`relative w-full bg-black ${minimized ? "h-0 overflow-hidden" : "aspect-video"}`}>
        <div ref={containerRef} className="h-full w-full" />
        {errorMsg && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/95 p-4 text-center text-xs text-amber-200">
            <p>{errorMsg}</p>
            <a
              href={watchUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/50 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-400/10"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Watch on YouTube
            </a>
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="space-y-2 px-3 py-2.5 text-xs">
        {!minimized && duration > 0 && (
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] text-[var(--priyu-text-muted)]">
              {formatSec(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.floor(duration)}
              value={Math.min(Math.floor(currentTime), Math.floor(duration))}
              onChange={(e) => handleSeek(Number(e.target.value))}
              aria-label="Seek video position"
              className="h-1 flex-1 accent-cyan-400"
            />
            <span className="font-mono text-[10px] text-[var(--priyu-text-muted)]">
              {formatSec(duration)}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              disabled={!ready}
              aria-label={isPlaying ? "Pause video" : "Play video"}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--priyu-border)] hover:border-[var(--priyu-accent)] disabled:opacity-40 cursor-pointer"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={toggleMute}
              disabled={!ready}
              aria-label={muted ? "Unmute video" : "Mute video"}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--priyu-border)] hover:border-[var(--priyu-accent)] disabled:opacity-40 cursor-pointer"
            >
              {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={muted ? 0 : volume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              aria-label="Video volume"
              className="h-1 w-20 accent-cyan-400"
            />
          </div>
          {!minimized && (
            <button
              type="button"
              onClick={handleFullscreen}
              disabled={!ready}
              className="rounded-md border border-[var(--priyu-border)] px-2 py-1 text-[10px] text-[var(--priyu-text-muted)] hover:border-[var(--priyu-accent)] hover:text-[var(--priyu-text)] disabled:opacity-40 cursor-pointer"
            >
              Fullscreen
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
