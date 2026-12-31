export type AppView = "home" | "voices" | "search" | "studio" | "settings";

export type SettingsTab =
  | "voice"
  | "wake"
  | "language"
  | "appearance"
  | "accessibility"
  | "directory"
  | "security"
  | "diagnostics";

export type CoreRuntimeState =
  | "standby"
  | "listening"
  | "processing"
  | "speaking"
  | "singing"
  | "searching"
  | "tool"
  | "error"
  | "mic_off"
  | "sleeping";

export type PriyuLanguage = "hinglish" | "hindi" | "indian-english";

export interface ExpressivePreferences {
  language: PriyuLanguage;
  playfulness: number;
  cuteness: number;
  softness: number;
  warmth: number;
  huskiness: number;
  savageThreshold: number;
  expressiveIntensity: number;
  speakingSpeed: number;
  pitchStyle: string;
  pronunciationNote?: string;
}

export interface VoiceRecord {
  id: string;
  display_name: string;
  description: string;
  gender: string;
  language_code: string;
  accent: string;
  pitch: string;
  source: "live_api" | "documented_preset";
  profileKey: string;
}

export interface SavedVoiceConfig {
  provider: string;
  model: "gemini-3.8-flash-tts" | "gemini-3.8-flash-lite-tts";
  voiceId: string;
  voiceName: string;
  profileKey: string;
  language: PriyuLanguage;
  preferences: ExpressivePreferences;
  outputVolume: number;
  savedAt: string;
  version: number;
  onboarded: boolean;
}

export type WakeSoundPreset = "crystal" | "pulse" | "whisper" | "custom";

export interface AppSettings {
  theme: "dark" | "light";
  outputVolume: number;
  captionsEnabled: boolean;
  textSize: "normal" | "large" | "xlarge";
  highContrast: boolean;
  reducedMotion: boolean;
  wireframeEnabled: boolean;
  autoSpeakReplies: boolean;
  wakeWordEnabled: boolean;
  allowShortWakeWords: boolean;
  wakeSoundEnabled: boolean;
  wakeSoundMuted: boolean;
  wakeSoundVolume: number;
  wakeSoundPreset: WakeSoundPreset;
  customWakeAudioDataUrl: string | null;
  selectedMicId: string;
  selectedOutputId: string;
  saveSearchHistory: boolean;
  saveConversationHistory: boolean;
  defaultLocation: string;
  timezone: string;
  avatar: AvatarSettingsConfig;
}

export type AvatarMode = "living_portrait" | "holographic_core" | "static_portrait";

export type AvatarFraming = "close_up" | "balanced" | "shoulders";

export type AvatarVideoQuality = "1080p" | "720p";

export type VisemeId =
  | "rest"
  | "A"
  | "E"
  | "I"
  | "O"
  | "U"
  | "MBP"
  | "FV"
  | "SShCh"
  | "TDRL";

export type ExpressionTier = "micro" | "mini" | "mega";

export type AvatarEmotion =
  | "idle"
  | "listening"
  | "thinking"
  | "speaking"
  | "laughing"
  | "surprised"
  | "playful"
  | "comforting"
  | "performing"
  | "sleeping"
  | "mic_off"
  | "irritated"
  | "shy"
  | "sad"
  | "curious";

export interface AvatarExpressionHint {
  emotion: AvatarEmotion;
  tier: ExpressionTier;
  cue?: string;
  intensity?: number;
}

export interface AvatarLandmarks {
  leftEyeX: number;
  leftEyeY: number;
  rightEyeX: number;
  rightEyeY: number;
  eyeWidth: number;
  eyeHeight: number;
  mouthX: number;
  mouthY: number;
  mouthWidth: number;
  mouthHeight: number;
  chinY: number;
}

export type LipSyncQuality = "auto" | "high" | "balanced" | "off";

export type AvatarRenderQuality = "ultra" | "high" | "balanced" | "saver";

export type ExpressionClipKey =
  | "idle"
  | "happy"
  | "laugh"
  | "surprise"
  | "listening"
  | "thinking"
  | "shy"
  | "comfort";

export interface FacialBlendshapes {
  eyeBlinkLeft: number;
  eyeBlinkRight: number;
  eyeSquintLeft: number;
  eyeSquintRight: number;
  eyeWideLeft: number;
  eyeWideRight: number;
  browInnerUp: number;
  browDownLeft: number;
  browDownRight: number;
  browOuterUpLeft: number;
  browOuterUpRight: number;
  cheekSquintLeft: number;
  cheekSquintRight: number;
  noseSneerLeft: number;
  noseSneerRight: number;
  jawOpen: number;
  mouthClose: number;
  mouthSmileLeft: number;
  mouthSmileRight: number;
  mouthFrownLeft: number;
  mouthFrownRight: number;
  mouthPucker: number;
  mouthFunnel: number;
  mouthPressLeft: number;
  mouthPressRight: number;
}

export interface AvatarSettingsConfig {
  mode: AvatarMode;
  animationEnabled: boolean;
  blinkingEnabled: boolean;
  eyeMovementEnabled: boolean;
  headMovementEnabled: boolean;
  lipSyncEnabled: boolean;
  lipSyncQuality: LipSyncQuality;
  emotionalAnimationEnabled: boolean;
  idleAnimationEnabled: boolean;
  renderQuality: AvatarRenderQuality;
  syncOffsetMs: number; // -250 to +250 audio-to-visual offset
  expressionIntensity: number; // 0-100
  backgroundBrightness: number; // 40-120
  framing: AvatarFraming;
  videoQuality: AvatarVideoQuality;
  batterySaver: boolean;
  landmarks: AvatarLandmarks;
}

export interface AvatarAssetsInfo {
  portraitUrl: string;
  isCustomPortrait: boolean;
  videoUrl: string | null;
  videoAvailable: boolean;
  clips?: Partial<Record<ExpressionClipKey, string>>;
  omniModel: string;
  geminiConfigured: boolean;
  externalAnimationBackendConfigured?: boolean;
  updatedAt: string;
}

export interface SourceCitation {
  url: string;
  title: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  timestamp: string;
  sources?: SourceCitation[];
  actionsExecuted?: string[];
  voiceUsed?: string;
  audioError?: string | null;
}

export interface SearchHistoryEntry {
  id: string;
  query: string;
  mode: "standard" | "price_compare" | "verify" | "hindi_explain";
  answer: string;
  sources: SourceCitation[];
  googleSearchUrl: string;
  retrievedAt: string;
}

export interface MapPlaceResult {
  name: string;
  url: string;
  reviewSnippets: string[];
}

export interface MusicTrack {
  id: string;
  interactionId: string;
  audioUrl: string;
  mimeType: string;
  bytes: number;
  lyrics: string;
  prompt: string;
  style: string;
  modelUsed: string;
  createdAt: string;
}

export interface HealthReport {
  ok: boolean;
  startedAt: string;
  geminiConfigured: boolean;
  models: Record<string, string>;
  auth: {
    configured: boolean;
    requiresClaim: boolean;
    source: "env" | "claimed" | "none";
    role: "owner" | "trusted_member" | "guest";
  };
  cachedVoiceSource: string | null;
  youtubeConfigured?: boolean;
  recentErrors: Array<{
    timestamp: string;
    endpoint: string;
    status: number;
    message: string;
  }>;
}

export interface AuthStatus {
  configured: boolean;
  requiresClaim: boolean;
  source: "env" | "claimed" | "none";
  authenticated: boolean;
  role: "owner" | "trusted_member" | "guest";
  displayName?: string | null;
  expiresAt: string | null;
  trustedConfigured?: boolean;
}

export interface TrustedMemberPermissions {
  allowPerformanceInfo: boolean;
  allowCreativeProjects: boolean;
  allowGeneralUpdates: boolean;
  authorizedNotes: string;
}

export interface TrustedMemberProfile {
  memberId: "arunabha_dada";
  displayName: string;
  hasPasscode: boolean;
  permissions: TrustedMemberPermissions;
  updatedAt: string;
}

export type RecognizedIdentity = "owner_alias" | "arunabha_dada" | "chariot" | null;

export interface AstitvaMemberRecord {
  id: string;
  displayName: string;
  preferredAddress: string;
  aliases: string[];
  roles?: string[];
  origin?: string;
  profession?: string;
  reportedResidence?: string;
  previouslyReportedResidence?: string;
  residenceStatus?: string;
  providedLocationReference?: string;
  performanceIdentities?: string[];
  knownDialogue?: string;
  voiceSimilarityNote?: string;
  greetingHint?: string;
  community?: string;
  sharingScope?: string;
  source?: string;
  profileRef?: string;
}

export interface AstitvaKnowledgeFile {
  schemaVersion: string;
  community: {
    name: string;
    platform: string;
    timezone: string;
    memberCount: number;
    note?: string;
    source?: string;
    sharingScope?: string;
  };
  owner: {
    id: string;
    displayName: string;
    aliases: string[];
    preferredAddresses: string[];
    role: string;
    performanceIdentities: string[];
    creativeBrand: string;
    creativeProject: string;
    interests: string[];
    projectThemes?: string[];
    personaPreferences?: string[];
    fictionalPersonaRelationship?: string;
  };
  members: AstitvaMemberRecord[];
}

export interface WeatherReport {
  location: string;
  country?: string;
  latitude: number;
  longitude: number;
  timezone: string;
  current: {
    temperatureC: number;
    feelsLikeC: number;
    humidity: number;
    windKmh: number;
    precipitationMm: number;
    condition: string;
    weatherCode: number;
  };
  today?: {
    tempMaxC: number;
    tempMinC: number;
    rainProbability: number;
    sunrise?: string;
    sunset?: string;
  };
  daily: Array<{
    date: string;
    tempMaxC: number;
    tempMinC: number;
    rainProbability: number;
    condition: string;
  }>;
  retrievedAt: string;
  source: string;
}

export interface YouTubeVideoItem {
  videoId: string;
  title: string;
  channelTitle: string;
  description: string;
  thumbnailUrl: string;
  publishedAt: string;
  watchUrl: string;
}

export interface ActiveYouTubeState {
  videoId: string;
  title: string;
  channelTitle?: string;
  command?: {
    type: "play" | "pause" | "resume" | "seek" | "set_volume" | "mute" | "unmute";
    value?: number;
    seq: number;
  };
}
