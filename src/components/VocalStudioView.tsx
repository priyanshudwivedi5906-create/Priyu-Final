import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Undo2,
} from "lucide-react";
import {
  DEFAULT_PREFERENCES,
  VOICE_PREVIEW_SAMPLES,
  VOICE_PROFILES,
} from "../constants/priyu";
import { api } from "../services/api";
import { priyuAudio } from "../services/audioEngine";
import type {
  ExpressivePreferences,
  PriyuLanguage,
  SavedVoiceConfig,
  VoiceRecord,
} from "../types/priyu";

interface VocalStudioViewProps {
  voiceConfig: SavedVoiceConfig;
  previousVoiceConfig: SavedVoiceConfig | null;
  onSaveAndRefresh: (next: SavedVoiceConfig) => Promise<void>;
  onRestorePrevious: () => Promise<void>;
  onAudioStateChange: (playing: boolean) => void;
}

export function VocalStudioView({
  voiceConfig,
  previousVoiceConfig,
  onSaveAndRefresh,
  onRestorePrevious,
  onAudioStateChange,
}: VocalStudioViewProps) {
  const [voices, setVoices] = useState<VoiceRecord[]>([]);
  const [sourceNote, setSourceNote] = useState<string>("");
  const [loadingVoices, setLoadingVoices] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeProfileFilter, setActiveProfileFilter] = useState<string>("ALL");
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>(voiceConfig.voiceId);
  const [compareVoiceId, setCompareVoiceId] = useState<string>("");
  const [selectedModel, setSelectedModel] = useState<"gemini-3.8-flash-tts" | "gemini-3.8-flash-lite-tts">(
    voiceConfig.model
  );
  const [selectedSampleId, setSelectedSampleId] = useState<string>(VOICE_PREVIEW_SAMPLES[0].id);
  const [prefs, setPrefs] = useState<ExpressivePreferences>(voiceConfig.preferences);

  const [playingSlot, setPlayingSlot] = useState<string | null>(null);
  const [generatingSlot, setGeneratingSlot] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingVoices(true);
    api
      .listVoices()
      .then((res) => {
        if (cancelled) return;
        setVoices(res.voices);
        setSourceNote(res.notice);
        if (!compareVoiceId && res.voices.length > 1) {
          const other = res.voices.find((v) => v.id !== selectedVoiceId);
          if (other) setCompareVoiceId(other.id);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load voices.");
      })
      .finally(() => {
        if (!cancelled) setLoadingVoices(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredVoices = useMemo(() => {
    if (activeProfileFilter === "ALL" || activeProfileFilter === "G") return voices;
    return voices.filter((v) => v.profileKey === activeProfileFilter);
  }, [voices, activeProfileFilter]);

  const activeSample =
    VOICE_PREVIEW_SAMPLES.find((s) => s.id === selectedSampleId) ?? VOICE_PREVIEW_SAMPLES[0];

  const selectedVoice = voices.find((v) => v.id === selectedVoiceId) ?? null;
  const compareVoice = voices.find((v) => v.id === compareVoiceId) ?? null;

  const stopPreview = () => {
    priyuAudio.stop();
    setPlayingSlot(null);
    onAudioStateChange(false);
  };

  const playPreview = async (voiceId: string, slotKey: string) => {
    setError(null);
    stopPreview();
    setGeneratingSlot(slotKey);
    try {
      const res = await api.previewVoice({
        voiceId,
        text: activeSample.text,
        model: selectedModel,
        styleOverride: activeSample.styleHint,
        preferences: prefs,
      });
      setGeneratingSlot(null);
      setPlayingSlot(slotKey);
      onAudioStateChange(true);
      await priyuAudio.playWavBase64(res.audioBase64, res.mimeType);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Voice preview failed.");
    } finally {
      setGeneratingSlot(null);
      setPlayingSlot(null);
      onAudioStateChange(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveMessage(null);
    setError(null);
    try {
      const v = voices.find((x) => x.id === selectedVoiceId);
      const next: SavedVoiceConfig = {
        provider: "Google Gemini TTS (v1beta)",
        model: selectedModel,
        voiceId: selectedVoiceId,
        voiceName: v?.display_name || selectedVoiceId,
        profileKey: v?.profileKey || "G",
        language: prefs.language,
        preferences: prefs,
        outputVolume: voiceConfig.outputVolume,
        savedAt: new Date().toISOString(),
        version: (voiceConfig.version || 0) + 1,
        onboarded: true,
      };
      await onSaveAndRefresh(next);
      setSaveMessage(`Saved ${next.voiceName} and refreshed the voice session.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save and apply voice.");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setPrefs(DEFAULT_PREFERENCES);
    setSelectedModel("gemini-3.8-flash-tts");
    setSaveMessage("Reset expressive controls to default values. Click Save & Refresh to apply.");
  };

  const updatePref = <K extends keyof ExpressivePreferences>(
    key: K,
    value: ExpressivePreferences[K]
  ) => {
    setPrefs((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      <div className="space-y-2 border-b border-[var(--priyu-border)] pb-6">
        <p className="text-xs font-medium tracking-wide text-[var(--priyu-accent)]">
          Priyu — Vocal Identity Studio
        </p>
        <h1 className="font-display text-3xl font-bold tracking-tight">
          Choose Priyu&apos;s permanent voice
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[var(--priyu-text-muted)]">
          {!voiceConfig.onboarded
            ? "“Accha Boss! Pehle meri awaaz decide kar lete hain. Jo aapko sabse achhi lagegi, wahi meri default awaaz hogi. Ek-ek karke sun lena.”"
            : "Every preview below is generated live through the same Gemini TTS provider used in conversation. No robotic browser fallback."}
        </p>
        {sourceNote && (
          <p className="text-xs text-[var(--priyu-text-muted)]">{sourceNote}</p>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          {error}
        </div>
      )}

      {saveMessage && (
        <div role="status" className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-4 py-3 text-sm text-cyan-200">
          {saveMessage}
        </div>
      )}

      {/* Sample selector + A/B Comparison */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-display text-lg font-semibold">1. Comparison Sample & A/B Deck</h2>
          <div className="flex items-center gap-2">
            <label htmlFor="tts-model-select" className="text-xs text-[var(--priyu-text-muted)]">
              Provider model
            </label>
            <select
              id="tts-model-select"
              value={selectedModel}
              onChange={(e) =>
                setSelectedModel(e.target.value as "gemini-3.8-flash-tts" | "gemini-3.8-flash-lite-tts")
              }
              className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-2.5 py-1.5 text-xs text-[var(--priyu-text)]"
            >
              <option value="gemini-3.8-flash-tts">gemini-3.8-flash-tts (Expressive)</option>
              <option value="gemini-3.8-flash-lite-tts">gemini-3.8-flash-lite-tts (Fast)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {VOICE_PREVIEW_SAMPLES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSelectedSampleId(s.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                s.id === selectedSampleId
                  ? "bg-[var(--priyu-accent)] text-slate-950"
                  : "border border-[var(--priyu-border)] bg-[var(--priyu-surface)] text-[var(--priyu-text-muted)] hover:text-[var(--priyu-text)]"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-4">
          <p className="text-xs text-[var(--priyu-text-muted)]">Identical audition line ({activeSample.label})</p>
          <p className="mt-1.5 text-base font-medium leading-relaxed">“{activeSample.text}”</p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {/* Slot A */}
            <div className="flex items-center justify-between gap-3 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3">
              <div className="min-w-0">
                <div className="text-xs text-[var(--priyu-text-muted)]">Voice A (Selected)</div>
                <div className="truncate font-semibold">{selectedVoice?.display_name || selectedVoiceId}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {playingSlot === "A" ? (
                  <button
                    type="button"
                    onClick={stopPreview}
                    className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={generatingSlot !== null}
                    onClick={() => playPreview(selectedVoiceId, "A")}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[var(--priyu-accent)] px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-50 cursor-pointer"
                  >
                    {generatingSlot === "A" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current" />
                    )}
                    Play A
                  </button>
                )}
              </div>
            </div>

            {/* Slot B */}
            <div className="flex items-center justify-between gap-3 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3">
              <div className="min-w-0 flex-1">
                <label htmlFor="compare-voice-b" className="block text-xs text-[var(--priyu-text-muted)]">
                  Voice B (Compare)
                </label>
                <select
                  id="compare-voice-b"
                  value={compareVoiceId}
                  onChange={(e) => setCompareVoiceId(e.target.value)}
                  className="mt-0.5 w-full bg-transparent text-sm font-semibold text-[var(--priyu-text)] focus:outline-none"
                >
                  {voices.map((v) => (
                    <option key={v.id} value={v.id} className="bg-slate-900 text-slate-100">
                      {v.display_name} ({v.gender})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {playingSlot === "B" ? (
                  <button
                    type="button"
                    onClick={stopPreview}
                    className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!compareVoice || generatingSlot !== null}
                    onClick={() => compareVoice && playPreview(compareVoice.id, "B")}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--priyu-text)] hover:border-[var(--priyu-accent)] disabled:opacity-50 cursor-pointer"
                  >
                    {generatingSlot === "B" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current" />
                    )}
                    Play B
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Profile browser */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold">2. Available Provider Voices</h2>
          <div className="flex flex-wrap gap-1.5">
            {["ALL", "A", "B", "C", "D", "E", "F", "G"].map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveProfileFilter(key)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  activeProfileFilter === key
                    ? "bg-[var(--priyu-accent)] text-slate-950"
                    : "border border-[var(--priyu-border)] text-[var(--priyu-text-muted)] hover:text-[var(--priyu-text)]"
                }`}
              >
                {key === "ALL" ? "All Voices" : `Profile ${key}`}
              </button>
            ))}
          </div>
        </div>

        {activeProfileFilter !== "ALL" && VOICE_PROFILES[activeProfileFilter] && (
          <div className="text-sm text-[var(--priyu-text-muted)]">
            <span className="font-semibold text-[var(--priyu-text)]">
              {VOICE_PROFILES[activeProfileFilter].title}
            </span>
            <span aria-hidden="true"> — </span>
            {VOICE_PROFILES[activeProfileFilter].subtitle}
          </div>
        )}

        {loadingVoices ? (
          <div className="flex items-center gap-2 py-8 text-sm text-[var(--priyu-text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Fetching available provider voices...
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filteredVoices.map((voice) => {
              const isSelected = voice.id === selectedVoiceId;
              const isSaved = voice.id === voiceConfig.voiceId && voiceConfig.onboarded;
              const isPlayingCard = playingSlot === voice.id;
              return (
                <div
                  key={voice.id}
                  className={`flex flex-col justify-between gap-3 rounded-lg border p-4 transition-colors ${
                    isSelected
                      ? "border-[var(--priyu-accent)] bg-[var(--priyu-accent-soft)]"
                      : "border-[var(--priyu-border)] bg-[var(--priyu-surface)]"
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-[var(--priyu-text)]">{voice.display_name}</h3>
                      <span className="text-[11px] text-[var(--priyu-text-muted)]">
                        {isSaved ? "Active" : `Profile ${voice.profileKey}`}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--priyu-text-muted)]">
                      {voice.gender} · {voice.pitch} · {voice.language_code}
                    </p>
                    {voice.description && (
                      <p className="pt-1 text-xs leading-relaxed text-[var(--priyu-text-muted)]">
                        {voice.description}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 pt-2">
                    <button
                      type="button"
                      disabled={generatingSlot !== null && !isPlayingCard}
                      onClick={() => (isPlayingCard ? stopPreview() : playPreview(voice.id, voice.id))}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] disabled:opacity-50 cursor-pointer"
                    >
                      {generatingSlot === voice.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : isPlayingCard ? (
                        <Square className="h-3 w-3 fill-current" />
                      ) : (
                        <Play className="h-3 w-3 fill-current" />
                      )}
                      {isPlayingCard ? "Stop" : "Preview"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedVoiceId(voice.id)}
                      className={`inline-flex items-center justify-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                        isSelected
                          ? "bg-[var(--priyu-accent)] text-slate-950"
                          : "border border-[var(--priyu-border)] text-[var(--priyu-text)] hover:border-[var(--priyu-accent)]"
                      }`}
                    >
                      {isSelected && <Check className="h-3.5 w-3.5" />}
                      {isSelected ? "Selected" : "Select"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Customization — clearly distinguishing natural-language expressive directions */}
      <section className="space-y-4 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-5">
        <div>
          <h2 className="font-display text-lg font-semibold">3. Expressive Delivery Directions</h2>
          <p className="mt-1 text-xs text-[var(--priyu-text-muted)]">
            These preferences shape Priyu&apos;s natural-language speech_metadata style directives and conversational personality prompt (Gemini TTS controls prosody via style instructions rather than raw DSP pitch knobs).
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1.5">
            <label htmlFor="pref-lang" className="text-xs font-medium">
              Preferred language
            </label>
            <select
              id="pref-lang"
              value={prefs.language}
              onChange={(e) => updatePref("language", e.target.value as PriyuLanguage)}
              className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-2 text-sm"
            >
              <option value="hinglish">Natural Hinglish</option>
              <option value="hindi">Everyday Hindi</option>
              <option value="indian-english">Indian English</option>
            </select>
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor="pref-pitch-style" className="text-xs font-medium">
              Vocal texture &amp; character instruction
            </label>
            <input
              id="pref-pitch-style"
              type="text"
              value={prefs.pitchStyle}
              onChange={(e) => updatePref("pitchStyle", e.target.value)}
              className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-2 text-sm"
            />
          </div>

          {(
            [
              ["playfulness", "Playfulness"],
              ["cuteness", "Cuteness (adult friendly)"],
              ["softness", "Softness"],
              ["warmth", "Warmth"],
              ["huskiness", "Huskiness"],
              ["expressiveIntensity", "Expressive intensity"],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <label htmlFor={`slider-${key}`} className="font-medium">
                  {label}
                </label>
                <span className="font-mono text-[var(--priyu-text-muted)]">{prefs[key]}</span>
              </div>
              <input
                id={`slider-${key}`}
                type="range"
                min={0}
                max={100}
                value={prefs[key]}
                onChange={(e) => updatePref(key, Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </div>
          ))}

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <label htmlFor="slider-speed" className="font-medium">
                Pacing direction
              </label>
              <span className="font-mono text-[var(--priyu-text-muted)]">
                {prefs.speakingSpeed.toFixed(2)}x
              </span>
            </div>
            <input
              id="slider-speed"
              type="range"
              min={0.75}
              max={1.35}
              step={0.05}
              value={prefs.speakingSpeed}
              onChange={(e) => updatePref("speakingSpeed", Number(e.target.value))}
              className="w-full accent-cyan-400"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--priyu-border)] pt-4">
          <button
            type="button"
            disabled={saving || !selectedVoiceId}
            onClick={handleSave}
            className="inline-flex items-center gap-2 rounded-md bg-[var(--priyu-accent)] px-4 py-2 text-xs font-semibold text-slate-950 disabled:opacity-50 cursor-pointer"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Save &amp; Refresh Session
          </button>

          {previousVoiceConfig && (
            <button
              type="button"
              onClick={onRestorePrevious}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3.5 py-2 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Restore {previousVoiceConfig.voiceName}
            </button>
          )}

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3.5 py-2 text-xs font-medium text-[var(--priyu-text-muted)] hover:text-[var(--priyu-text)] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Defaults
          </button>
        </div>
      </section>
    </div>
  );
}
