import { useCallback, useEffect, useRef, useState } from "react";
import { FloatingYouTubePlayer } from "./components/FloatingYouTubePlayer";
import { HomeView } from "./components/HomeView";
import { PerformanceStudioView } from "./components/PerformanceStudioView";
import { SearchView, type SearchSubTab } from "./components/SearchView";
import { SettingsView } from "./components/SettingsView";
import { TopBar } from "./components/TopBar";
import { VocalStudioView } from "./components/VocalStudioView";
import {
  DEFAULT_APP_SETTINGS,
  WAKE_ACKNOWLEDGEMENTS,
  WAKE_ACKNOWLEDGEMENTS_OWNER,
} from "./constants/priyu";
import { api, getOwnerToken, setOwnerToken } from "./services/api";
import { avatarAssetsApi } from "./services/AvatarAssetManager";
import { inferAvatarExpressionFromText } from "./services/ExpressionController";
import { priyuAudio } from "./services/audioEngine";
import {
  clearConversationHistoryStorage,
  clearSearchHistoryStorage,
  loadAppSettings,
  loadConversationHistory,
  loadPreviousVoiceConfig,
  loadSearchHistory,
  loadSpeakerName,
  loadVoiceConfig,
  saveAppSettings,
  saveConversationHistory,
  savePreviousVoiceSnapshot,
  saveSearchHistory,
  saveSpeakerName,
  saveVoiceConfig,
} from "./services/storage";
import { playWakeSignature } from "./services/wakeSound";
import { createWakeListener, detectStopCommand } from "./services/wakeWord";
import type {
  ActiveYouTubeState,
  AppSettings,
  AppView,
  AuthStatus,
  AvatarAssetsInfo,
  AvatarExpressionHint,
  ChatMessage,
  CoreRuntimeState,
  RecognizedIdentity,
  SavedVoiceConfig,
  SearchHistoryEntry,
  SettingsTab,
  WeatherReport,
  YouTubeVideoItem,
} from "./types/priyu";

export default function App() {
  const [activeView, setActiveView] = useState<AppView>("home");
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("wake");
  const [settings, setSettings] = useState<AppSettings>(() => loadAppSettings());
  const [voiceConfig, setVoiceConfig] = useState<SavedVoiceConfig>(() => loadVoiceConfig());
  const [previousVoiceConfig, setPreviousVoiceConfig] = useState<SavedVoiceConfig | null>(() =>
    loadPreviousVoiceConfig()
  );
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadConversationHistory());
  const [searchHistory, setSearchHistory] = useState<SearchHistoryEntry[]>(() => loadSearchHistory());
  const [speakerName, setSpeakerName] = useState<string>(() => loadSpeakerName());
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [coreState, setCoreState] = useState<CoreRuntimeState>("standby");
  const [isLiveConnected, setIsLiveConnected] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [latestCaption, setLatestCaption] = useState("");
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [musicSeedPrompt, setMusicSeedPrompt] = useState("");
  const [locationLabel, setLocationLabel] = useState<string | null>(null);
  const [isReadingSearch, setIsReadingSearch] = useState(false);
  const [recognizedIdentity, setRecognizedIdentity] = useState<RecognizedIdentity>(null);
  const [activeYouTube, setActiveYouTube] = useState<ActiveYouTubeState | null>(null);
  const [searchSubTab, setSearchSubTab] = useState<SearchSubTab>("web");
  const [youtubeSeed, setYoutubeSeed] = useState<{
    query: string;
    configured: boolean;
    videos: YouTubeVideoItem[];
    youtubeSearchUrl: string;
    error?: string;
    seq: number;
  } | null>(null);
  const [weatherSeed, setWeatherSeed] = useState<{ report: WeatherReport; seq: number } | null>(null);
  const [avatarAssets, setAvatarAssets] = useState<AvatarAssetsInfo | null>(null);
  const [utteranceText, setUtteranceText] = useState("");
  const [expressionHint, setExpressionHint] = useState<{ hint: AvatarExpressionHint; seq: number } | null>(null);

  // Audio level ref read directly by the avatar / 3D Core animation loop (zero React re-renders!)
  const audioLevelRef = useRef<number>(0);
  const exprSeqRef = useRef<number>(0);
  const ytCmdSeqRef = useRef<number>(0);
  const liveWsRef = useRef<WebSocket | null>(null);
  const wakeControllerRef = useRef<ReturnType<typeof createWakeListener>>(null);
  const voiceConfigRef = useRef(voiceConfig);
  const settingsRef = useRef(settings);
  const messagesRef = useRef(messages);

  useEffect(() => {
    voiceConfigRef.current = voiceConfig;
  }, [voiceConfig]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Apply theme, contrast, reduced motion, and text-size classes cleanly on <html>
  useEffect(() => {
    const html = document.documentElement;
    html.classList.toggle("dark", settings.theme === "dark");
    html.classList.toggle("high-contrast", settings.highContrast);
    html.classList.toggle("reduced-motion", settings.reducedMotion);
    html.style.fontSize =
      settings.textSize === "xlarge" ? "18px" : settings.textSize === "large" ? "16.5px" : "16px";
    saveAppSettings(settings);
  }, [settings]);

  // Sync audio output volume and sink device
  useEffect(() => {
    priyuAudio.setVolume(settings.outputVolume);
    priyuAudio.setSinkDevice(settings.selectedOutputId);
  }, [settings.outputVolume, settings.selectedOutputId]);

  // Bind audio engine callbacks
  useEffect(() => {
    priyuAudio.setCallbacks(
      (level) => {
        audioLevelRef.current = level;
      },
      (playing) => {
        if (playing) {
          setCoreState((prev) => (prev === "singing" ? "singing" : "speaking"));
        } else {
          setCoreState((prev) => (prev === "speaking" || prev === "singing" ? (liveWsRef.current ? "listening" : "standby") : prev));
        }
      }
    );
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const status = await api.authStatus();
      setAuthStatus(status);
    } catch {
      // Keep previous status if network transient
    }
  }, []);

  useEffect(() => {
    refreshAuth();
    avatarAssetsApi
      .getAssets()
      .then(setAvatarAssets)
      .catch(() => {});
  }, [refreshAuth]);

  const triggerExpression = useCallback((hint: AvatarExpressionHint) => {
    exprSeqRef.current += 1;
    setExpressionHint({ hint, seq: exprSeqRef.current });
  }, []);

  const appendMessage = useCallback(
    (msg: ChatMessage) => {
      setMessages((prev) => {
        const next = [...prev, msg].slice(-60);
        if (settingsRef.current.saveConversationHistory) {
          saveConversationHistory(next);
        }
        return next;
      });
    },
    []
  );

  const showNotice = useCallback((text: string | null, timeoutMs = 4500) => {
    setStatusNotice(text);
    if (text && timeoutMs > 0) {
      window.setTimeout(() => {
        setStatusNotice((curr) => (curr === text ? null : curr));
      }, timeoutMs);
    }
  }, []);

  const stopLiveMic = useCallback(() => {
    priyuAudio.stopMicCapture();
    if (liveWsRef.current) {
      try {
        liveWsRef.current.close();
      } catch {
        // ignore
      }
      liveWsRef.current = null;
    }
    setIsLiveConnected(false);
    setInterimTranscript("");
  }, []);

  const sendYouTubeCommand = useCallback(
    (type: NonNullable<ActiveYouTubeState["command"]>["type"], value?: number) => {
      ytCmdSeqRef.current += 1;
      const seq = ytCmdSeqRef.current;
      setActiveYouTube((prev) => (prev ? { ...prev, command: { type, value, seq } } : prev));
    },
    []
  );

  const openYouTubeVideo = useCallback(
    (video: { videoId: string; title: string; channelTitle?: string }) => {
      if (!/^[a-zA-Z0-9_-]{11}$/.test(video.videoId)) return;
      ytCmdSeqRef.current += 1;
      setActiveYouTube({
        videoId: video.videoId,
        title: video.title,
        channelTitle: video.channelTitle,
        command: { type: "play", seq: ytCmdSeqRef.current },
      });
    },
    []
  );

  const stopAll = useCallback(
    (disableMic = true) => {
      priyuAudio.stop();
      setIsReadingSearch(false);
      setUtteranceText("");
      audioLevelRef.current = 0;
      sendYouTubeCommand("pause");
      if (disableMic) {
        stopLiveMic();
        setCoreState("standby");
      } else {
        setCoreState(liveWsRef.current ? "listening" : "standby");
      }
    },
    [sendYouTubeCommand, stopLiveMic]
  );

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  // Real Save & Refresh Session flow (PRIYU V12.0)
  const handleSaveAndRefreshVoice = useCallback(
    async (next: SavedVoiceConfig) => {
      const prevSnapshot = voiceConfigRef.current;
      // 1-2. Save previous & persist new config
      if (prevSnapshot.voiceId !== next.voiceId || prevSnapshot.model !== next.model) {
        savePreviousVoiceSnapshot(prevSnapshot);
        setPreviousVoiceConfig(prevSnapshot);
      }
      saveVoiceConfig(next);
      setVoiceConfig(next);

      // 3-5. Stop obsolete streams & clear audio buffers
      priyuAudio.stop();
      audioLevelRef.current = 0;
      const wasLive = Boolean(liveWsRef.current);
      if (wasLive) {
        stopLiveMic();
      }

      // 6-9. Verify new config by generating live audio demo line
      try {
        setCoreState("processing");
        const demo = await api.previewVoice({
          voiceId: next.voiceId,
          model: next.model,
          text: "Ho gaya Boss! Ab suno, kaisi lag rahi hoon?",
          styleOverride: "warm happy playful natural Indian tone",
          preferences: next.preferences,
        });
        const demoText = "Ho gaya Boss! Ab suno, kaisi lag rahi hoon?";
        setLatestCaption(demoText);
        setUtteranceText(demoText);
        triggerExpression({ emotion: "playful", tier: "mini", cue: "voice_refresh", intensity: 0.78 });
        setCoreState("speaking");
        await priyuAudio.playWavBase64(demo.audioBase64, demo.mimeType);
      } catch (err) {
        // Restore previous working config on failure
        saveVoiceConfig(prevSnapshot);
        setVoiceConfig(prevSnapshot);
        setCoreState("error");
        showNotice(`Voice refresh failed — restored ${prevSnapshot.voiceName}.`);
        throw err;
      } finally {
        setCoreState("standby");
      }
    },
    [showNotice, stopLiveMic, triggerExpression]
  );

  const handleRestorePreviousVoice = useCallback(async () => {
    if (!previousVoiceConfig) return;
    await handleSaveAndRefreshVoice({
      ...previousVoiceConfig,
      savedAt: new Date().toISOString(),
    });
  }, [handleSaveAndRefreshVoice, previousVoiceConfig]);

  // Execute validated tool actions returned by Priyu conversation engine
  const executeClientActions = useCallback(
    async (actions: Array<{ name: string; args: Record<string, unknown> }>) => {
      for (const act of actions) {
        if (act.name === "update_app_settings") {
          const a = act.args;
          const appPatch: Partial<AppSettings> = {};
          if (typeof a.outputVolume === "number") appPatch.outputVolume = Math.max(0, Math.min(100, a.outputVolume));
          if (a.theme === "dark" || a.theme === "light") appPatch.theme = a.theme;
          if (typeof a.captionsEnabled === "boolean") appPatch.captionsEnabled = a.captionsEnabled;
          if (typeof a.reducedMotion === "boolean") appPatch.reducedMotion = a.reducedMotion;
          if (typeof a.highContrast === "boolean") appPatch.highContrast = a.highContrast;
          if (typeof a.wakeSoundMuted === "boolean") appPatch.wakeSoundMuted = a.wakeSoundMuted;
          if (typeof a.wakeSoundEnabled === "boolean") appPatch.wakeSoundEnabled = a.wakeSoundEnabled;
          if (typeof a.timezone === "string" && a.timezone.trim()) appPatch.timezone = a.timezone.trim();
          if (typeof a.defaultLocation === "string" && a.defaultLocation.trim()) {
            appPatch.defaultLocation = a.defaultLocation.trim();
            setLocationLabel(a.defaultLocation.trim());
          }
          if (Object.keys(appPatch).length > 0) updateSettings(appPatch);

          const prefPatch: Partial<SavedVoiceConfig["preferences"]> = {};
          if (a.language === "hinglish" || a.language === "hindi" || a.language === "indian-english") {
            prefPatch.language = a.language;
          }
          if (typeof a.playfulness === "number") prefPatch.playfulness = Math.max(0, Math.min(100, a.playfulness));
          if (typeof a.cuteness === "number") prefPatch.cuteness = Math.max(0, Math.min(100, a.cuteness));
          if (typeof a.softness === "number") prefPatch.softness = Math.max(0, Math.min(100, a.softness));
          if (typeof a.warmth === "number") prefPatch.warmth = Math.max(0, Math.min(100, a.warmth));
          if (typeof a.huskiness === "number") prefPatch.huskiness = Math.max(0, Math.min(100, a.huskiness));
          if (typeof a.expressiveIntensity === "number") {
            prefPatch.expressiveIntensity = Math.max(0, Math.min(100, a.expressiveIntensity));
          }
          if (typeof a.speakingSpeed === "number") {
            prefPatch.speakingSpeed = Math.max(0.75, Math.min(1.35, a.speakingSpeed));
          }
          if (Object.keys(prefPatch).length > 0) {
            const updated: SavedVoiceConfig = {
              ...voiceConfigRef.current,
              language: prefPatch.language ?? voiceConfigRef.current.language,
              preferences: { ...voiceConfigRef.current.preferences, ...prefPatch },
            };
            saveVoiceConfig(updated);
            setVoiceConfig(updated);
          }
        } else if (act.name === "navigate_panel") {
          const p = String(act.args.panel || "");
          if (p === "home" || p === "voices" || p === "search" || p === "studio" || p === "settings") {
            if (p === "settings" && typeof act.args.settingsTab === "string") {
              setSettingsTab(act.args.settingsTab as SettingsTab);
            }
            setActiveView(p);
          }
        } else if (act.name === "open_external_url") {
          const url = String(act.args.url || "");
          if (url.startsWith("https://") || url.startsWith("http://")) {
            appendMessage({
              id: crypto.randomUUID(),
              role: "system",
              text: `Link ready: ${String(act.args.label || url)}`,
              sources: [{ url, title: String(act.args.label || url) }],
              timestamp: new Date().toISOString(),
            });
          }
        } else if (act.name === "set_preferred_location") {
          const loc = String(act.args.location || "").trim();
          if (loc) {
            updateSettings({ defaultLocation: loc });
            setLocationLabel(loc);
            showNotice(`Default city set to ${loc}.`, 3500);
          }
        } else if (act.name === "get_weather") {
          const report = act.args.report as WeatherReport | undefined;
          if (report?.location) {
            ytCmdSeqRef.current += 1;
            setWeatherSeed({ report, seq: ytCmdSeqRef.current });
            setSearchSubTab("weather");
          }
        } else if (act.name === "search_youtube") {
          const q = String(act.args.query || "").trim();
          const configured = Boolean(act.args.configured);
          const videos = Array.isArray(act.args.videos) ? (act.args.videos as YouTubeVideoItem[]) : [];
          const youtubeSearchUrl = String(
            act.args.youtubeSearchUrl || `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
          );
          ytCmdSeqRef.current += 1;
          setYoutubeSeed({
            query: q,
            configured,
            videos,
            youtubeSearchUrl,
            error: typeof act.args.error === "string" ? act.args.error : undefined,
            seq: ytCmdSeqRef.current,
          });
          setSearchSubTab("youtube");
          setActiveView("search");
        } else if (act.name === "control_youtube_player") {
          const action = String(act.args.action || "");
          if (action === "play" && typeof act.args.videoId === "string") {
            openYouTubeVideo({
              videoId: act.args.videoId,
              title: String(act.args.title || "YouTube Video"),
            });
          } else if (action === "close") {
            setActiveYouTube(null);
          } else if (
            action === "pause" ||
            action === "resume" ||
            action === "seek" ||
            action === "set_volume" ||
            action === "mute" ||
            action === "unmute"
          ) {
            const val = typeof act.args.value === "number" ? act.args.value : undefined;
            sendYouTubeCommand(action, val);
          }
        } else if (act.name === "open_music_studio") {
          setMusicSeedPrompt(String(act.args.prompt || ""));
          setActiveView("studio");
        } else if (act.name === "voice_session_action") {
          const kind = String(act.args.action || "");
          if (kind === "stop_speaking") stopAll(false);
          else if (kind === "stop_listening") {
            stopAll(true);
            setCoreState("mic_off");
          } else if (kind === "restore_previous") {
            await handleRestorePreviousVoice().catch(() => {});
          } else if (kind === "save_and_refresh") {
            await handleSaveAndRefreshVoice(voiceConfigRef.current).catch(() => {});
          } else if (kind === "reset_settings") {
            setSettings(DEFAULT_APP_SETTINGS);
          } else if (kind === "clear_history") {
            clearConversationHistoryStorage();
            setMessages([]);
            setLatestCaption("");
          }
        }
      }
    },
    [
      appendMessage,
      handleRestorePreviousVoice,
      handleSaveAndRefreshVoice,
      openYouTubeVideo,
      sendYouTubeCommand,
      showNotice,
      stopAll,
      updateSettings,
    ]
  );

  // Send text message to autonomous PRIYU V12.0 backend
  const handleSendMessage = useCallback(
    async (text: string) => {
      const stop = detectStopCommand(text);
      if (stop) {
        stopAll(stop === "stop_listening");
        if (stop === "stop_listening") setCoreState("mic_off");
        setLatestCaption(stop === "stop_listening" ? "Microphone released." : "Stopped.");
        return;
      }

      // Avoid storing raw verification codes in client state or localStorage transcript
      const trimmed = text.trim();
      const looksLikeCode =
        !authStatus?.authenticated &&
        (/^\d{4,8}$/.test(trimmed) ||
          /(?:secret\s*code|verification\s*code|passcode|access\s*code|pin|code)\s*(?:is|hai|:|=)?\s*[a-zA-Z0-9!@#$%^&*._-]{3,64}\b/i.test(
            trimmed
          ));
      const userMsgId = crypto.randomUUID();
      const userMsg: ChatMessage = {
        id: userMsgId,
        role: "user",
        text: looksLikeCode ? "•••• (verification code submitted)" : text,
        timestamp: new Date().toISOString(),
      };
      appendMessage(userMsg);
      setCoreState("processing");
      setLatestCaption("");

      try {
        const historyPayload = messagesRef.current
          .filter((m) => m.role === "user" || m.role === "assistant")
          .slice(-14)
          .map((m) => ({ role: m.role as "user" | "assistant", text: m.text }));

        const res = await api.chat({
          message: text,
          history: historyPayload,
          speakerName: speakerName || null,
          voiceId: voiceConfigRef.current.voiceId,
          voiceName: voiceConfigRef.current.voiceName,
          ttsModel: voiceConfigRef.current.model,
          preferences: voiceConfigRef.current.preferences,
          withSpeech: settingsRef.current.autoSpeakReplies,
          locationLabel: locationLabel || settingsRef.current.defaultLocation || null,
          timezone: settingsRef.current.timezone || "Asia/Kolkata",
          recognizedIdentity,
        });

        if (res.maskedUserText) {
          setMessages((prev) => {
            const next = prev.map((m) => (m.id === userMsgId ? { ...m, text: res.maskedUserText! } : m));
            if (settingsRef.current.saveConversationHistory) {
              saveConversationHistory(next);
            }
            return next;
          });
        }

        if (res.recognizedIdentity !== undefined) {
          setRecognizedIdentity(res.recognizedIdentity);
        }

        if (res.issuedSession?.token) {
          setOwnerToken(res.issuedSession.token);
          await refreshAuth();
          showNotice(
            res.issuedSession.role === "owner"
              ? "Owner session verified."
              : `Trusted session verified for ${res.issuedSession.displayName}.`,
            4000
          );
        }

        appendMessage({
          id: crypto.randomUUID(),
          role: "assistant",
          text: res.reply,
          sources: res.sources,
          actionsExecuted: res.actions.map((a) => a.name),
          voiceUsed: res.speech?.voiceUsed,
          audioError: res.speechError,
          timestamp: res.timestamp,
        });
        setLatestCaption(res.reply);
        setUtteranceText(res.reply);
        triggerExpression(res.expression || inferAvatarExpressionFromText(res.reply));

        if (res.actions.length > 0) {
          setCoreState("tool");
          await executeClientActions(res.actions);
        }

        if (res.speech?.audioBase64) {
          setCoreState("speaking");
          await priyuAudio.playWavBase64(res.speech.audioBase64, res.speech.mimeType);
        } else if (res.speechError) {
          showNotice(`Voice audio notice: ${res.speechError}`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Conversation request failed.";
        setCoreState("error");
        showNotice(msg, 6000);
        appendMessage({
          id: crypto.randomUUID(),
          role: "system",
          text: msg,
          timestamp: new Date().toISOString(),
        });
      } finally {
        setCoreState((prev) => (prev === "error" || prev === "mic_off" ? prev : liveWsRef.current ? "listening" : "standby"));
      }
    },
    [
      appendMessage,
      authStatus?.authenticated,
      executeClientActions,
      locationLabel,
      recognizedIdentity,
      refreshAuth,
      showNotice,
      speakerName,
      stopAll,
      triggerExpression,
    ]
  );

  // Start / Stop real bidirectional Gemini Live session (/api/live WebSocket)
  const toggleLiveMic = useCallback(async () => {
    if (liveWsRef.current) {
      stopLiveMic();
      setCoreState("standby");
      return;
    }

    priyuAudio.stop();
    setCoreState("listening");
    setStatusNotice(null);

    try {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const params = new URLSearchParams({
        voice: voiceConfigRef.current.voiceId,
        lang: voiceConfigRef.current.language,
      });
      const token = getOwnerToken();
      if (token) params.set("token", token);

      const ws = new WebSocket(`${protocol}//${window.location.host}/api/live?${params.toString()}`);
      liveWsRef.current = ws;

      ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            type: string;
            data?: string;
            text?: string;
            message?: string;
          };
          if (msg.type === "ready") {
            setIsLiveConnected(true);
            setCoreState("listening");
            showNotice("Live voice connected.", 2500);
          } else if (msg.type === "audio" && msg.data) {
            setCoreState("speaking");
            await priyuAudio.enqueuePcm24k(msg.data);
          } else if (msg.type === "inputTranscript" && msg.text) {
            const stop = detectStopCommand(msg.text);
            if (stop) {
              stopAll(stop === "stop_listening");
              return;
            }
            setInterimTranscript(msg.text);
          } else if (msg.type === "outputTranscript" && msg.text) {
            setInterimTranscript("");
            setUtteranceText(msg.text);
            const inferred = inferAvatarExpressionFromText(msg.text);
            if (inferred.emotion !== "idle") triggerExpression(inferred);
            setLatestCaption((prev) => (prev.length > 260 ? msg.text! : `${prev} ${msg.text}`.trim()));
          } else if (msg.type === "interrupted") {
            priyuAudio.stop();
            setUtteranceText("");
            setCoreState("listening");
          } else if (msg.type === "turnComplete") {
            setInterimTranscript("");
          } else if (msg.type === "error") {
            showNotice(msg.message || "Live stream error.", 6000);
            stopLiveMic();
            setCoreState("error");
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onerror = () => {
        showNotice("Could not connect to Gemini Live WebSocket.", 5000);
        stopLiveMic();
        setCoreState("error");
      };

      ws.onclose = () => {
        if (liveWsRef.current === ws) {
          stopLiveMic();
          setCoreState((prev) => (prev === "error" ? "error" : "standby"));
        }
      };

      await priyuAudio.startMicCapture({
        deviceId: settingsRef.current.selectedMicId || undefined,
        onPcmChunk: (base64Pcm16k) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "audio", audio: base64Pcm16k }));
          }
        },
        onMicLevel: (level) => {
          if (!priyuAudio.getIsPlaying()) {
            audioLevelRef.current = level;
          }
        },
      });
    } catch (err) {
      stopLiveMic();
      setCoreState("mic_off");
      showNotice(
        `Microphone unavailable: ${err instanceof Error ? err.message : "Permission denied"}`,
        6000
      );
    }
  }, [showNotice, stopAll, stopLiveMic, triggerExpression]);

  // Manual wake cue (plays original glass-transient signature & starts fresh greeting if idle)
  const handleManualWake = useCallback(async () => {
    await playWakeSignature({
      preset: settingsRef.current.wakeSoundPreset,
      volume: settingsRef.current.wakeSoundVolume,
      muted: settingsRef.current.wakeSoundMuted,
      enabled: settingsRef.current.wakeSoundEnabled,
      customAudioDataUrl: settingsRef.current.customWakeAudioDataUrl,
    });
    const ackList = authStatus?.authenticated ? WAKE_ACKNOWLEDGEMENTS_OWNER : WAKE_ACKNOWLEDGEMENTS;
    const ack = ackList[Math.floor(Math.random() * ackList.length)];
    setLatestCaption(ack);
    setCoreState("listening");
    if (!liveWsRef.current) {
      await toggleLiveMic();
    }
  }, [authStatus?.authenticated, toggleLiveMic]);

  // Local Wake-Word listener lifecycle (explicit opt-in via Settings)
  useEffect(() => {
    wakeControllerRef.current?.stop();
    wakeControllerRef.current = null;
    if (!settings.wakeWordEnabled) return;

    const controller = createWakeListener({
      language: voiceConfig.language,
      allowShortWakeWords: settings.allowShortWakeWords,
      isPriyuSpeaking: () => priyuAudio.getIsPlaying(),
      onWake: async (remainder) => {
        await playWakeSignature({
          preset: settingsRef.current.wakeSoundPreset,
          volume: settingsRef.current.wakeSoundVolume,
          muted: settingsRef.current.wakeSoundMuted,
          enabled: settingsRef.current.wakeSoundEnabled,
          customAudioDataUrl: settingsRef.current.customWakeAudioDataUrl,
        });
        if (remainder) {
          handleSendMessage(remainder);
        } else {
          const ackList = authStatus?.authenticated ? WAKE_ACKNOWLEDGEMENTS_OWNER : WAKE_ACKNOWLEDGEMENTS;
          const ack = ackList[Math.floor(Math.random() * ackList.length)];
          setLatestCaption(ack);
          if (!liveWsRef.current) {
            toggleLiveMic();
          }
        }
      },
      onStopCommand: (kind) => {
        stopAll(kind === "stop_listening");
        if (kind === "stop_listening") setCoreState("mic_off");
      },
      onInterim: (text) => setInterimTranscript(text),
      onError: (msg) => {
        showNotice(msg, 5000);
        updateSettings({ wakeWordEnabled: false });
      },
    });
    controller?.start();
    wakeControllerRef.current = controller;

    return () => {
      controller?.stop();
    };
  }, [
    authStatus?.authenticated,
    handleSendMessage,
    settings.allowShortWakeWords,
    settings.wakeWordEnabled,
    showNotice,
    stopAll,
    toggleLiveMic,
    updateSettings,
    voiceConfig.language,
  ]);

  // Read search result aloud in selected Gemini voice
  const handleReadSearchAloud = useCallback(
    async (text: string) => {
      setIsReadingSearch(true);
      try {
        const res = await api.previewVoice({
          voiceId: voiceConfig.voiceId,
          model: voiceConfig.model,
          text: text.slice(0, 900),
          styleOverride: "clear calm natural Hinglish summary reading",
          preferences: voiceConfig.preferences,
        });
        setUtteranceText(text.slice(0, 900));
        await priyuAudio.playWavBase64(res.audioBase64, res.mimeType);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : "Could not read search aloud.");
      } finally {
        setIsReadingSearch(false);
      }
    },
    [showNotice, voiceConfig]
  );

  const handleTopPrimaryAction = () => {
    if (
      coreState === "speaking" ||
      coreState === "singing" ||
      coreState === "listening" ||
      isLiveConnected
    ) {
      stopAll(true);
    } else {
      setActiveView("home");
      toggleLiveMic();
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--priyu-bg)] text-[var(--priyu-text)]">
      <TopBar
        activeView={activeView}
        onNavigate={setActiveView}
        coreState={coreState}
        isLiveConnected={isLiveConnected}
        onPrimaryAction={handleTopPrimaryAction}
        isHolographic={settings.avatar.mode === "holographic_core"}
      />

      <main className={`flex-1 min-h-0 ${activeView === "home" ? "overflow-hidden" : "overflow-y-auto"}`}>
        {activeView === "home" && (
          <HomeView
            coreState={coreState}
            audioLevelRef={audioLevelRef}
            voiceConfig={voiceConfig}
            settings={settings}
            avatarAssets={avatarAssets}
            utteranceText={utteranceText}
            expressionHint={expressionHint}
            isLiveConnected={isLiveConnected}
            isOwner={Boolean(authStatus?.authenticated)}
            interimTranscript={interimTranscript}
            latestCaption={latestCaption}
            messages={messages}
            statusNotice={statusNotice}
            onSendMessage={handleSendMessage}
            onToggleLiveMic={toggleLiveMic}
            onManualWake={handleManualWake}
            onStopAll={() => stopAll(true)}
            onVolumeChange={(vol) => updateSettings({ outputVolume: vol })}
            onToggleCaptions={() => updateSettings({ captionsEnabled: !settings.captionsEnabled })}
            onToggleWireframe={() => updateSettings({ wireframeEnabled: !settings.wireframeEnabled })}
            onOpenVoices={() => setActiveView("voices")}
            onOpenSearch={() => {
              setSearchSubTab("web");
              setActiveView("search");
            }}
            onOpenYouTube={() => {
              setSearchSubTab("youtube");
              setActiveView("search");
            }}
            onOpenStudio={() => setActiveView("studio")}
            onOpenDirectory={() => {
              setSettingsTab("directory");
              setActiveView("settings");
            }}
            onOpenSettings={() => {
              setSettingsTab("appearance");
              setActiveView("settings");
            }}
          />
        )}

        {activeView === "voices" && (
          <VocalStudioView
            voiceConfig={voiceConfig}
            previousVoiceConfig={previousVoiceConfig}
            onSaveAndRefresh={handleSaveAndRefreshVoice}
            onRestorePrevious={handleRestorePreviousVoice}
            onAudioStateChange={(playing) =>
              setCoreState(playing ? "speaking" : liveWsRef.current ? "listening" : "standby")
            }
          />
        )}

        {activeView === "search" && (
          <SearchView
            searchHistory={searchHistory}
            onRecordSearch={(entry) => {
              setSearchHistory((prev) => {
                const next = [entry, ...prev].slice(0, 30);
                if (settings.saveSearchHistory) saveSearchHistory(next);
                return next;
              });
            }}
            onReadAloud={handleReadSearchAloud}
            onStopReading={() => stopAll(false)}
            isReading={isReadingSearch}
            onLocationContextChange={setLocationLabel}
            defaultLocation={settings.defaultLocation}
            timezone={settings.timezone}
            onSetDefaultLocation={(loc) => {
              updateSettings({ defaultLocation: loc });
              setLocationLabel(loc);
              showNotice(`Default city saved: ${loc}`, 3000);
            }}
            onPlayYouTube={openYouTubeVideo}
            initialSubTab={searchSubTab}
            youtubeSeed={youtubeSeed}
            weatherSeed={weatherSeed}
          />
        )}

        {activeView === "studio" && (
          <PerformanceStudioView
            voiceConfig={voiceConfig}
            initialMusicPrompt={musicSeedPrompt}
            onAudioStateChange={(playing, singing) =>
              setCoreState(playing ? (singing ? "singing" : "speaking") : liveWsRef.current ? "listening" : "standby")
            }
          />
        )}

        {activeView === "settings" && (
          <SettingsView
            initialTab={settingsTab}
            settings={settings}
            voiceConfig={voiceConfig}
            speakerName={speakerName}
            authStatus={authStatus}
            avatarAssets={avatarAssets}
            onUpdateSettings={updateSettings}
            onAssetsUpdated={setAvatarAssets}
            onPreviewExpression={triggerExpression}
            onSpeakerNameChange={(name) => {
              setSpeakerName(name);
              saveSpeakerName(name);
            }}
            onClearConversationHistory={() => {
              clearConversationHistoryStorage();
              setMessages([]);
              setLatestCaption("");
              showNotice("Conversation history deleted.");
            }}
            onClearSearchHistory={() => {
              clearSearchHistoryStorage();
              setSearchHistory([]);
              showNotice("Search history deleted.");
            }}
            onAuthChanged={refreshAuth}
            onOpenVoices={() => setActiveView("voices")}
          />
        )}
      </main>

      <FloatingYouTubePlayer
        activeVideo={activeYouTube}
        onClose={() => setActiveYouTube(null)}
      />
    </div>
  );
}
