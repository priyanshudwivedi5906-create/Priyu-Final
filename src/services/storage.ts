import { DEFAULT_APP_SETTINGS, DEFAULT_VOICE_CONFIG } from "../constants/priyu";
import type {
  AppSettings,
  ChatMessage,
  SavedVoiceConfig,
  SearchHistoryEntry,
} from "../types/priyu";

const KEYS = {
  voice: "priyu_v9_voice_config",
  prevVoice: "priyu_v9_previous_voice",
  settings: "priyu_v9_settings",
  history: "priyu_v9_conversation_history",
  searchHistory: "priyu_v9_search_history",
  speakerName: "priyu_v9_speaker_name",
};

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite<T>(key: string, value: T): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadVoiceConfig(): SavedVoiceConfig {
  const stored = safeRead<Partial<SavedVoiceConfig>>(KEYS.voice, {});
  return {
    ...DEFAULT_VOICE_CONFIG,
    ...stored,
    preferences: {
      ...DEFAULT_VOICE_CONFIG.preferences,
      ...(stored.preferences ?? {}),
    },
  };
}

export function saveVoiceConfig(config: SavedVoiceConfig): boolean {
  const current = loadVoiceConfig();
  if (current.onboarded && current.voiceId !== config.voiceId) {
    safeWrite(KEYS.prevVoice, current);
  }
  return safeWrite(KEYS.voice, {
    ...config,
    savedAt: new Date().toISOString(),
    version: (current.version || 0) + 1,
  });
}

export function savePreviousVoiceSnapshot(config: SavedVoiceConfig): void {
  safeWrite(KEYS.prevVoice, config);
}

export function loadPreviousVoiceConfig(): SavedVoiceConfig | null {
  try {
    const raw = window.localStorage.getItem(KEYS.prevVoice);
    if (!raw) return null;
    return JSON.parse(raw) as SavedVoiceConfig;
  } catch {
    return null;
  }
}

export function loadAppSettings(): AppSettings {
  const stored = safeRead<Partial<AppSettings>>(KEYS.settings, {});
  const storedAvatar = (stored.avatar ?? {}) as Partial<AppSettings["avatar"]>;
  return {
    ...DEFAULT_APP_SETTINGS,
    ...stored,
    avatar: {
      ...DEFAULT_APP_SETTINGS.avatar,
      ...storedAvatar,
      landmarks: {
        ...DEFAULT_APP_SETTINGS.avatar.landmarks,
        ...(storedAvatar.landmarks ?? {}),
      },
    },
  };
}

export function saveAppSettings(settings: AppSettings): boolean {
  return safeWrite(KEYS.settings, settings);
}

export function loadConversationHistory(): ChatMessage[] {
  return safeRead<ChatMessage[]>(KEYS.history, []).slice(-60);
}

export function saveConversationHistory(messages: ChatMessage[]): void {
  safeWrite(KEYS.history, messages.slice(-60));
}

export function clearConversationHistoryStorage(): void {
  try {
    window.localStorage.removeItem(KEYS.history);
  } catch {
    // ignore storage errors
  }
}

export function loadSearchHistory(): SearchHistoryEntry[] {
  return safeRead<SearchHistoryEntry[]>(KEYS.searchHistory, []).slice(0, 30);
}

export function saveSearchHistory(entries: SearchHistoryEntry[]): void {
  safeWrite(KEYS.searchHistory, entries.slice(0, 30));
}

export function clearSearchHistoryStorage(): void {
  try {
    window.localStorage.removeItem(KEYS.searchHistory);
  } catch {
    // ignore storage errors
  }
}

export function loadSpeakerName(): string {
  try {
    return window.localStorage.getItem(KEYS.speakerName) || "";
  } catch {
    return "";
  }
}

export function saveSpeakerName(name: string): void {
  try {
    if (name.trim()) {
      window.localStorage.setItem(KEYS.speakerName, name.trim().slice(0, 60));
    } else {
      window.localStorage.removeItem(KEYS.speakerName);
    }
  } catch {
    // ignore
  }
}
