import { useState } from "react";
import {
  AudioLines,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Grid,
  MessageSquare,
  Mic,
  MicOff,
  Music,
  PlaySquare,
  Search,
  Send,
  Settings,
  Sparkles,
  Square,
  Subtitles,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import { STATE_LABELS } from "../constants/priyu";
import type {
  AppSettings,
  AvatarAssetsInfo,
  AvatarExpressionHint,
  ChatMessage,
  CoreRuntimeState,
  SavedVoiceConfig,
} from "../types/priyu";
import { LivingAvatar } from "./LivingAvatar";

interface HomeViewProps {
  coreState: CoreRuntimeState;
  audioLevelRef: React.MutableRefObject<number>;
  voiceConfig: SavedVoiceConfig;
  settings: AppSettings;
  avatarAssets: AvatarAssetsInfo | null;
  utteranceText: string;
  expressionHint: { hint: AvatarExpressionHint; seq: number } | null;
  isLiveConnected: boolean;
  isOwner: boolean;
  interimTranscript: string;
  latestCaption: string;
  messages: ChatMessage[];
  statusNotice: string | null;
  onSendMessage: (text: string) => void;
  onToggleLiveMic: () => void;
  onManualWake: () => void;
  onStopAll: () => void;
  onVolumeChange: (volume: number) => void;
  onToggleCaptions: () => void;
  onToggleWireframe: () => void;
  onOpenVoices: () => void;
  onOpenSearch: () => void;
  onOpenYouTube: () => void;
  onOpenStudio: () => void;
  onOpenDirectory: () => void;
  onOpenSettings: () => void;
}

export function HomeView({
  coreState,
  audioLevelRef,
  voiceConfig,
  settings,
  avatarAssets,
  utteranceText,
  expressionHint,
  isLiveConnected,
  isOwner,
  interimTranscript,
  latestCaption,
  messages,
  statusNotice,
  onSendMessage,
  onToggleLiveMic,
  onManualWake,
  onStopAll,
  onVolumeChange,
  onToggleCaptions,
  onToggleWireframe,
  onOpenVoices,
  onOpenSearch,
  onOpenYouTube,
  onOpenStudio,
  onOpenDirectory,
  onOpenSettings,
}: HomeViewProps) {
  const [input, setInput] = useState("");
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);

  const isHolographic = settings.avatar.mode === "holographic_core";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    onSendMessage(trimmed);
    setInput("");
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[var(--priyu-bg)]">
      {/* Centered Living Portrait (or optional 3D Holographic Core) */}
      <div className="absolute inset-0">
        <LivingAvatar
          coreState={coreState}
          audioLevelRef={audioLevelRef}
          avatarSettings={settings.avatar}
          assets={avatarAssets}
          wireframeEnabled={settings.wireframeEnabled}
          reducedMotion={settings.reducedMotion}
          isDark={settings.theme === "dark"}
          utteranceText={utteranceText}
          expressionHint={expressionHint}
        />
      </div>

      {/* Minimal Top-Left Unboxed State Readout (zero pills, zero pulsing dots) */}
      <div className="pointer-events-none absolute top-4 left-5 z-10 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--priyu-text-muted)]">
        <span className="font-medium text-[var(--priyu-text)]">
          {STATE_LABELS[coreState] || "Standby"}
        </span>
        <span aria-hidden="true">·</span>
        <span>{voiceConfig.voiceName}</span>
        <span aria-hidden="true">·</span>
        <span>{isOwner ? "Owner" : "Guest"}</span>
        {!voiceConfig.onboarded && (
          <>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onOpenVoices}
              className="pointer-events-auto underline underline-offset-2 text-[var(--priyu-accent)] hover:opacity-80 cursor-pointer"
            >
              Choose voice
            </button>
          </>
        )}
      </div>

      {/* Live Captions Banner (accessible text alternative to audio) */}
      {settings.captionsEnabled && (interimTranscript || latestCaption || statusNotice) && (
        <div
          role="status"
          aria-live="polite"
          className={`pointer-events-none absolute left-1/2 z-10 w-[min(740px,92vw)] -translate-x-1/2 text-center transition-all ${
            dockCollapsed ? "bottom-16" : "bottom-36 sm:bottom-28"
          }`}
        >
          <div className="inline-block max-w-full rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)]/95 px-4 py-2 text-sm leading-relaxed text-[var(--priyu-text)] shadow-xl">
            {statusNotice ? (
              <span className="text-amber-600 dark:text-amber-300">{statusNotice}</span>
            ) : interimTranscript ? (
              <span className="italic text-[var(--priyu-accent)]">{interimTranscript}</span>
            ) : (
              <span>{latestCaption}</span>
            )}
          </div>
        </div>
      )}

      {/* Slide-up Collapsible Conversation Transcript (never replaces portrait) */}
      {transcriptOpen && (
        <aside
          aria-label="Conversation transcript"
          className="absolute right-4 bottom-36 z-20 flex max-h-[56vh] w-[min(400px,92vw)] flex-col rounded-xl border border-[var(--priyu-border)] bg-[var(--priyu-surface)]/95 shadow-2xl sm:bottom-28"
        >
          <div className="flex items-center justify-between border-b border-[var(--priyu-border)] px-4 py-2.5">
            <h2 className="font-display text-base font-semibold tracking-wider">Transcript</h2>
            <button
              type="button"
              onClick={() => setTranscriptOpen(false)}
              className="text-xs text-[var(--priyu-text-muted)] hover:text-[var(--priyu-text)] cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto p-4 text-sm">
            {messages.length === 0 ? (
              <p className="text-xs text-[var(--priyu-text-muted)]">
                No messages yet. Speak via mic, click Wake, or type below.
              </p>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col gap-1 ${m.role === "user" ? "items-end" : "items-start"}`}
                >
                  <div className="text-[11px] text-[var(--priyu-text-muted)]">
                    {m.role === "user" ? "You" : m.role === "assistant" ? "Priyu" : "System"}
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono">
                      {new Date(m.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <div
                    className={`max-w-[90%] rounded-lg px-3 py-2 leading-relaxed ${
                      m.role === "user"
                        ? "bg-[var(--priyu-accent-soft)] text-[var(--priyu-text)]"
                        : "border border-[var(--priyu-border)] bg-[var(--priyu-surface-muted)] text-[var(--priyu-text)]"
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{m.text}</p>
                    {m.sources && m.sources.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2 border-t border-[var(--priyu-border)] pt-1.5">
                        {m.sources.slice(0, 3).map((s) => (
                          <a
                            key={s.url}
                            href={s.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-[var(--priyu-accent)] hover:underline"
                          >
                            <ExternalLink className="h-3 w-3 shrink-0" />
                            <span className="max-w-[160px] truncate">{s.title}</span>
                          </a>
                        ))}
                      </div>
                    )}
                    {m.audioError && (
                      <p className="mt-1 text-[11px] text-amber-400">
                        Audio unavailable: {m.audioError}
                      </p>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>
      )}

      {/* Compact Floating Bottom Control Dock */}
      <div className="absolute bottom-3.5 left-1/2 z-20 flex w-[min(1080px,95vw)] -translate-x-1/2 flex-col items-center">
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          aria-expanded={!dockCollapsed}
          aria-label={dockCollapsed ? "Show controls" : "Hide controls"}
          className="mb-1 inline-flex items-center gap-1.5 rounded-t-md border border-b-0 border-[var(--priyu-border)] bg-[var(--priyu-surface)]/95 px-3 py-0.5 text-[11px] font-medium text-[var(--priyu-text-muted)] hover:text-[var(--priyu-text)] cursor-pointer"
        >
          {dockCollapsed ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          {dockCollapsed ? "Show controls" : "Hide controls"}
        </button>

        {!dockCollapsed && (
          <div className="relative flex w-full flex-col gap-2 rounded-xl border border-[var(--priyu-border)] bg-[var(--priyu-surface)]/95 p-2 shadow-2xl lg:flex-row lg:items-center">
            {/* Primary voice buttons */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onToggleLiveMic}
                aria-label={isLiveConnected ? "Stop live microphone" : "Start live microphone"}
                title={isLiveConnected ? "Stop live microphone" : "Start Gemini Live voice session"}
                className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  isLiveConnected
                    ? "bg-[#8c286e] text-[#f3e9d9]"
                    : "border border-[var(--priyu-border)] bg-[var(--priyu-surface-muted)] text-[var(--priyu-text)] hover:border-[var(--priyu-accent)]"
                }`}
              >
                {isLiveConnected ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                <span>{isLiveConnected ? "Live On" : "Live Mic"}</span>
              </button>

              <button
                type="button"
                onClick={onManualWake}
                title="Wake PRIYU"
                aria-label="Wake PRIYU"
                className="inline-flex h-9 items-center justify-center gap-1 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface-muted)] px-2.5 text-xs font-medium text-[var(--priyu-text)] hover:border-[var(--priyu-accent)] cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--priyu-accent)]" />
                <span className="hidden sm:inline">Wake</span>
              </button>

              <button
                type="button"
                onClick={onStopAll}
                aria-label="Stop speaking or listening immediately"
                title="Stop immediately"
                className="inline-flex h-9 items-center justify-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 text-xs font-medium text-amber-500 hover:bg-amber-500/20 cursor-pointer whitespace-nowrap"
              >
                <Square className="h-3 w-3 fill-current" />
                <span className="hidden sm:inline">Stop</span>
              </button>

              {/* Volume popover */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setVolumeOpen((v) => !v)}
                  aria-label="Adjust output volume"
                  aria-expanded={volumeOpen}
                  title={`Volume: ${settings.outputVolume}%`}
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-md border cursor-pointer ${
                    volumeOpen
                      ? "border-[var(--priyu-accent)] text-[var(--priyu-accent)]"
                      : "border-[var(--priyu-border)] text-[var(--priyu-text-muted)] hover:text-[var(--priyu-text)]"
                  }`}
                >
                  {settings.outputVolume === 0 ? (
                    <VolumeX className="h-4 w-4" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
                {volumeOpen && (
                  <div className="absolute bottom-11 left-0 z-30 flex w-44 flex-col gap-1.5 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-3 shadow-xl">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[var(--priyu-text-muted)]">Volume</span>
                      <span className="font-mono text-[var(--priyu-text)]">{settings.outputVolume}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={settings.outputVolume}
                      onChange={(e) => onVolumeChange(Number(e.target.value))}
                      aria-label="Output volume slider"
                      className="w-full accent-[#d7b77a]"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Message Input */}
            <form onSubmit={handleSubmit} className="flex flex-1 items-center gap-1.5 min-w-0">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Talk to Priyu in Hindi, Hinglish, or English..."
                aria-label="Message Priyu"
                className="h-9 min-w-0 flex-1 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 text-sm text-[var(--priyu-text)] placeholder:text-[var(--priyu-text-muted)] focus:border-[var(--priyu-accent)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!input.trim() || coreState === "processing"}
                aria-label="Send message"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[var(--priyu-accent)] text-[#111c18] disabled:opacity-40 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>

            {/* Quick Feature Shortcuts */}
            <div className="flex items-center justify-between gap-1 overflow-x-auto shrink-0 lg:justify-end">
              <button
                type="button"
                onClick={onOpenVoices}
                title="Voice settings"
                aria-label="Open voice settings"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--priyu-border)] text-[var(--priyu-text-muted)] hover:border-[var(--priyu-accent)] hover:text-[var(--priyu-accent)] cursor-pointer"
              >
                <AudioLines className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onOpenSearch}
                title="Search & Weather"
                aria-label="Open search"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--priyu-border)] text-[var(--priyu-text-muted)] hover:border-[var(--priyu-accent)] hover:text-[var(--priyu-accent)] cursor-pointer"
              >
                <Search className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onOpenYouTube}
                title="YouTube Player"
                aria-label="Open YouTube search"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--priyu-border)] text-[var(--priyu-text-muted)] hover:border-[var(--priyu-accent)] hover:text-[var(--priyu-accent)] cursor-pointer"
              >
                <PlaySquare className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onOpenStudio}
                title="Performance Studio (Shayari & Music)"
                aria-label="Open performance studio"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--priyu-border)] text-[var(--priyu-text-muted)] hover:border-[var(--priyu-accent)] hover:text-[var(--priyu-accent)] cursor-pointer"
              >
                <Music className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onOpenDirectory}
                title="Astitva Family Directory"
                aria-label="Open Astitva Family directory"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--priyu-border)] text-[var(--priyu-text-muted)] hover:border-[var(--priyu-accent)] hover:text-[var(--priyu-accent)] cursor-pointer"
              >
                <Users className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                title="Avatar & Appearance Settings"
                aria-label="Open avatar settings"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--priyu-border)] text-[var(--priyu-text-muted)] hover:border-[var(--priyu-accent)] hover:text-[var(--priyu-accent)] cursor-pointer"
              >
                <Settings className="h-3.5 w-3.5" />
              </button>
              {isHolographic && (
                <button
                  type="button"
                  onClick={onToggleWireframe}
                  aria-pressed={settings.wireframeEnabled}
                  title="Toggle holographic wireframe"
                  aria-label="Toggle holographic wireframe"
                  className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border cursor-pointer ${
                    settings.wireframeEnabled
                      ? "border-[var(--priyu-accent)] text-[var(--priyu-accent)]"
                      : "border-[var(--priyu-border)] text-[var(--priyu-text-muted)]"
                  }`}
                >
                  <Grid className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={onToggleCaptions}
                aria-pressed={settings.captionsEnabled}
                title="Toggle live captions"
                aria-label="Toggle live captions"
                className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border cursor-pointer ${
                  settings.captionsEnabled
                    ? "border-[var(--priyu-accent)] text-[var(--priyu-accent)]"
                    : "border-[var(--priyu-border)] text-[var(--priyu-text-muted)]"
                }`}
              >
                <Subtitles className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setTranscriptOpen((v) => !v)}
                aria-pressed={transcriptOpen}
                title="Toggle conversation transcript"
                aria-label="Toggle conversation transcript"
                className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border cursor-pointer ${
                  transcriptOpen
                    ? "border-[var(--priyu-accent)] text-[var(--priyu-accent)]"
                    : "border-[var(--priyu-border)] text-[var(--priyu-text-muted)]"
                }`}
              >
                <MessageSquare className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
