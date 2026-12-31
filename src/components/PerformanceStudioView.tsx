import { useRef, useState } from "react";
import {
  Download,
  Feather,
  Loader2,
  Music,
  Pause,
  Play,
  RotateCcw,
  Square,
} from "lucide-react";
import { MAIN_SAMAY_HOON_SAMPLE } from "../constants/priyu";
import { api } from "../services/api";
import { priyuAudio } from "../services/audioEngine";
import type { MusicTrack, SavedVoiceConfig } from "../types/priyu";

interface PerformanceStudioViewProps {
  voiceConfig: SavedVoiceConfig;
  initialMusicPrompt?: string;
  onAudioStateChange: (playing: boolean, singing?: boolean) => void;
}

export function PerformanceStudioView({
  voiceConfig,
  initialMusicPrompt = "",
  onAudioStateChange,
}: PerformanceStudioViewProps) {
  const [tab, setTab] = useState<"music" | "recite">("music");

  // Lyria 4 music state
  const [musicPrompt, setMusicPrompt] = useState(
    initialMusicPrompt || "Soft soulful acoustic Hindi melody about evening rain and quiet city lights"
  );
  const [musicStyle, setMusicStyle] = useState<
    "hindi_song" | "humming" | "romantic" | "sad" | "devotional" | "ghazal" | "classical" | "acoustic" | "cinematic"
  >("hindi_song");
  const [vocals, setVocals] = useState<"female_solo" | "unaccompanied_vocal" | "instrumental">("female_solo");
  const [durationHint, setDurationHint] = useState("60-90 seconds");
  const [generatingMusic, setGeneratingMusic] = useState(false);
  const [musicError, setMusicError] = useState<string | null>(null);
  const [track, setTrack] = useState<MusicTrack | null>(null);
  const [editPrompt, setEditPrompt] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [trackPlaying, setTrackPlaying] = useState(false);
  const [trackTime, setTrackTime] = useState(0);
  const [trackDuration, setTrackDuration] = useState(0);
  const [trackVolume, setTrackVolume] = useState(0.9);

  // Recitation state (Shayari / Ghazal / Sanskrit / Dramatic / Main Samay Hoon)
  const [reciteKind, setReciteKind] = useState<
    "shayari" | "ghazal" | "sanskrit" | "dramatic" | "main_samay_hoon"
  >("shayari");
  const [reciteInput, setReciteInput] = useState(
    "कुछ बातें अधूरी होकर भी मुकम्मल होती हैं, और कुछ ख़ामोशियाँ शब्दों से ज़्यादा बोल जाती हैं।"
  );
  const [composeNew, setComposeNew] = useState(false);
  const [reciting, setReciting] = useState(false);
  const [reciteError, setReciteError] = useState<string | null>(null);
  const [reciteOutput, setReciteOutput] = useState<{ text: string; voiceUsed: string } | null>(null);

  const handleGenerateMusic = async (usePrevious = false) => {
    const promptToUse = usePrevious ? editPrompt.trim() : musicPrompt.trim();
    if (!promptToUse) return;
    setGeneratingMusic(true);
    setMusicError(null);
    try {
      const res = await api.generateMusic({
        prompt: promptToUse,
        style: musicStyle,
        durationHint,
        vocals,
        previousInteractionId: usePrevious && track?.interactionId ? track.interactionId : undefined,
      });
      setTrack(res);
      setEditPrompt("");
    } catch (err: any) {
      setMusicError(err instanceof Error ? err.message : "Music generation failed.");
    } finally {
      setGeneratingMusic(false);
    }
  };

  const togglePlayTrack = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      priyuAudio.stop();
      el.volume = trackVolume;
      el.play().catch(() => {});
      setTrackPlaying(true);
      onAudioStateChange(true, true);
    } else {
      el.pause();
      setTrackPlaying(false);
      onAudioStateChange(false, false);
    }
  };

  const stopTrack = () => {
    const el = audioRef.current;
    if (!el) return;
    el.pause();
    el.currentTime = 0;
    setTrackPlaying(false);
    setTrackTime(0);
    onAudioStateChange(false, false);
  };

  const handleRecite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reciteInput.trim()) return;
    setReciting(true);
    setReciteError(null);
    try {
      const res = await api.recite({
        kind: reciteKind,
        topicOrText: reciteInput.trim(),
        composeNew,
        voiceId: voiceConfig.voiceId,
      });
      setReciteOutput({ text: res.text, voiceUsed: res.voiceUsed });
      onAudioStateChange(true, false);
      await priyuAudio.playWavBase64(res.audioBase64, res.mimeType);
    } catch (err) {
      setReciteError(err instanceof Error ? err.message : "Recitation failed.");
    } finally {
      setReciting(false);
      onAudioStateChange(false, false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
      <div className="border-b border-[var(--priyu-border)] pb-5">
        <h1 className="font-display text-3xl font-bold tracking-tight">Performance Studio</h1>
        <p className="mt-1 text-sm text-[var(--priyu-text-muted)]">
          Original melodic singing via Lyria 4 (never fake TTS singing) plus expressive shayari, ghazal, Sanskrit shloka, and cinematic narration.
        </p>
      </div>

      <div className="flex items-center gap-1 rounded-lg bg-[var(--priyu-surface-muted)] p-1 w-fit">
        <button
          type="button"
          onClick={() => setTab("music")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
            tab === "music"
              ? "bg-[var(--priyu-surface)] text-[var(--priyu-text)] shadow-sm"
              : "text-[var(--priyu-text-muted)]"
          }`}
        >
          <Music className="h-3.5 w-3.5" />
          Original Singing (Lyria 4)
        </button>
        <button
          type="button"
          onClick={() => setTab("recite")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
            tab === "recite"
              ? "bg-[var(--priyu-surface)] text-[var(--priyu-text)] shadow-sm"
              : "text-[var(--priyu-text-muted)]"
          }`}
        >
          <Feather className="h-3.5 w-3.5" />
          Shayari &amp; Narration
        </button>
      </div>

      {tab === "music" && (
        <div className="space-y-6">
          <div className="space-y-4 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="music-style" className="text-xs font-medium">
                  Musical style
                </label>
                <select
                  id="music-style"
                  value={musicStyle}
                  onChange={(e) => setMusicStyle(e.target.value as any)}
                  className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-2 text-sm"
                >
                  <option value="hindi_song">Original Hindi song</option>
                  <option value="humming">Gentle humming</option>
                  <option value="romantic">Romantic melody</option>
                  <option value="sad">Soulful sad song</option>
                  <option value="devotional">Devotional</option>
                  <option value="ghazal">Ghazal-inspired</option>
                  <option value="classical">Classical-inspired</option>
                  <option value="acoustic">Acoustic arrangement</option>
                  <option value="cinematic">Cinematic score</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="music-vocals" className="text-xs font-medium">
                  Vocal mode
                </label>
                <select
                  id="music-vocals"
                  value={vocals}
                  onChange={(e) => setVocals(e.target.value as any)}
                  className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-2 text-sm"
                >
                  <option value="female_solo">Lead vocal + arrangement</option>
                  <option value="unaccompanied_vocal">Unaccompanied vocal</option>
                  <option value="instrumental">Instrumental only</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="music-duration" className="text-xs font-medium">
                  Target duration
                </label>
                <select
                  id="music-duration"
                  value={durationHint}
                  onChange={(e) => setDurationHint(e.target.value)}
                  className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-2 text-sm"
                >
                  <option value="45-60 seconds">45–60 sec</option>
                  <option value="60-90 seconds">60–90 sec</option>
                  <option value="2 minutes">~2 min</option>
                  <option value="3 minutes">~3 min</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="music-prompt" className="text-xs font-medium">
                Original composition direction
              </label>
              <textarea
                id="music-prompt"
                rows={3}
                value={musicPrompt}
                onChange={(e) => setMusicPrompt(e.target.value)}
                className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3 text-sm focus:border-[var(--priyu-accent)] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[var(--priyu-text-muted)]">
                Lyria 4 requires a billing-enabled paid Gemini API key in Settings &gt; Secrets. Separate from speaking TTS voice.
              </p>
              <button
                type="button"
                disabled={generatingMusic || !musicPrompt.trim()}
                onClick={() => handleGenerateMusic(false)}
                className="inline-flex items-center gap-2 rounded-md bg-[var(--priyu-accent)] px-4 py-2 text-xs font-semibold text-slate-950 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {generatingMusic ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Music className="h-3.5 w-3.5" />}
                Compose Performance
              </button>
            </div>
          </div>

          {musicError && (
            <div role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-300">
              {musicError}
            </div>
          )}

          {track && (
            <div className="space-y-4 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-5">
              <audio
                ref={audioRef}
                src={track.audioUrl}
                onTimeUpdate={(e) => setTrackTime(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => setTrackDuration(e.currentTarget.duration || 0)}
                onEnded={() => {
                  setTrackPlaying(false);
                  onAudioStateChange(false, false);
                }}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-semibold">Generated Track · {track.modelUsed}</h2>
                  <p className="text-xs text-[var(--priyu-text-muted)]">
                    {(track.bytes / (1024 * 1024)).toFixed(2)} MB · {track.mimeType}
                  </p>
                </div>
                <a
                  href={track.audioUrl}
                  download={`priyu-performance-${track.id.slice(0, 6)}.mp3`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={togglePlayTrack}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-[var(--priyu-accent)] text-slate-950 cursor-pointer"
                  aria-label={trackPlaying ? "Pause" : "Play"}
                >
                  {trackPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
                </button>
                <button
                  type="button"
                  onClick={stopTrack}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--priyu-border)] cursor-pointer"
                  aria-label="Stop"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (audioRef.current) {
                      audioRef.current.currentTime = 0;
                      audioRef.current.play().catch(() => {});
                      setTrackPlaying(true);
                    }
                  }}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--priyu-border)] cursor-pointer"
                  aria-label="Replay"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, trackDuration)}
                  step={0.1}
                  value={trackTime}
                  onChange={(e) => {
                    const t = Number(e.target.value);
                    if (audioRef.current) audioRef.current.currentTime = t;
                    setTrackTime(t);
                  }}
                  aria-label="Seek position"
                  className="min-w-[140px] flex-1 accent-cyan-400"
                />
                <span className="font-mono text-xs text-[var(--priyu-text-muted)]">
                  {Math.floor(trackTime)}s / {Math.floor(trackDuration)}s
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={trackVolume}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setTrackVolume(v);
                    if (audioRef.current) audioRef.current.volume = v;
                  }}
                  aria-label="Track volume"
                  className="w-20 accent-cyan-400"
                />
              </div>

              {track.lyrics && (
                <div className="border-t border-[var(--priyu-border)] pt-3">
                  <h3 className="text-xs font-semibold text-[var(--priyu-text-muted)]">Lyrics / Notes</h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{track.lyrics}</p>
                </div>
              )}

              {track.interactionId && (
                <div className="flex gap-2 border-t border-[var(--priyu-border)] pt-3">
                  <input
                    type="text"
                    value={editPrompt}
                    onChange={(e) => setEditPrompt(e.target.value)}
                    placeholder="Refine track (e.g. extend outro by 20s, softer flute bridge)..."
                    className="h-9 flex-1 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 text-xs"
                  />
                  <button
                    type="button"
                    disabled={generatingMusic || !editPrompt.trim()}
                    onClick={() => handleGenerateMusic(true)}
                    className="rounded-md border border-[var(--priyu-accent)] px-3 py-1.5 text-xs font-medium text-[var(--priyu-accent)] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    Apply Edit
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === "recite" && (
        <form
          onSubmit={handleRecite}
          className="space-y-4 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-5"
        >
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["shayari", "Shayari"],
                ["ghazal", "Ghazal"],
                ["sanskrit", "Sanskrit Shloka"],
                ["dramatic", "Dramatic Scene"],
                ["main_samay_hoon", "Main Samay Hoon"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setReciteKind(k);
                  if (k === "main_samay_hoon") {
                    setComposeNew(false);
                    setReciteInput(MAIN_SAMAY_HOON_SAMPLE);
                  }
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  reciteKind === k
                    ? "bg-[var(--priyu-accent)] text-slate-950"
                    : "border border-[var(--priyu-border)] text-[var(--priyu-text-muted)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[var(--priyu-text-muted)] cursor-pointer">
            <input
              type="checkbox"
              checked={composeNew}
              onChange={(e) => setComposeNew(e.target.checked)}
              className="accent-cyan-400"
            />
            Compose original lines from the topic below
          </label>

          <textarea
            rows={4}
            value={reciteInput}
            onChange={(e) => setReciteInput(e.target.value)}
            placeholder={
              composeNew
                ? "Enter a theme (e.g. dosti, baarish, yaadein, patience)..."
                : "Enter exact shayari, shloka, or narration lines..."
            }
            className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3 text-sm leading-relaxed focus:border-[var(--priyu-accent)] focus:outline-none"
          />

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={reciting || !reciteInput.trim()}
              className="inline-flex items-center gap-2 rounded-md bg-[var(--priyu-accent)] px-4 py-2 text-xs font-semibold text-slate-950 disabled:opacity-50 cursor-pointer"
            >
              {reciting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-current" />}
              Recite Now
            </button>
            <button
              type="button"
              onClick={() => {
                priyuAudio.stop();
                onAudioStateChange(false, false);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3.5 py-2 text-xs font-medium cursor-pointer"
            >
              <Square className="h-3 w-3 fill-current" />
              Stop
            </button>
          </div>

          {reciteError && (
            <div role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-300">
              {reciteError}
            </div>
          )}

          {reciteOutput && (
            <div className="border-t border-[var(--priyu-border)] pt-3">
              <p className="text-xs text-[var(--priyu-text-muted)]">
                Performed using voice: {reciteOutput.voiceUsed} (ordinary voice automatically resumes after performance)
              </p>
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed">{reciteOutput.text}</p>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
