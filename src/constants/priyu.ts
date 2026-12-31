import type {
  AppSettings,
  AvatarSettingsConfig,
  ExpressivePreferences,
  SavedVoiceConfig,
} from "../types/priyu";

export const VOICE_PROFILES: Record<
  string,
  { key: string; title: string; subtitle: string; traits: string[] }
> = {
  A: {
    key: "A",
    title: "Voice A — Cute & Playful",
    subtitle: "Youthful adult feminine voice with bright chulbuli delivery.",
    traits: ["Bright pronunciation", "Innocent friendly reactions", "Natural excitement"],
  },
  B: {
    key: "B",
    title: "Voice B — Soft & Soothing",
    subtitle: "Gentle vocal texture, warm resonance, relaxed peaceful rhythm.",
    traits: ["Warm feminine tone", "Calm relaxed pacing", "Comforting delivery"],
  },
  C: {
    key: "C",
    title: "Voice C — Nakhreeli & Mischievous",
    subtitle: "Playful attitude, teasing charm, expressive pitch variations.",
    traits: ["Cute mock irritation", "Sweet sarcasm", "Mischievous sparkle"],
  },
  D: {
    key: "D",
    title: "Voice D — Desi & Natural",
    subtitle: "Everyday Indian conversational rhythm and authentic Hinglish.",
    traits: ["Natural Hindi flow", "Organic code-switching", "Street-smart delivery"],
  },
  E: {
    key: "E",
    title: "Voice E — Husky & Emotional",
    subtitle: "Slightly deeper feminine resonance suited for poetry and drama.",
    traits: ["Soft breathy texture", "Expressive shayari", "Reflective warmth"],
  },
  F: {
    key: "F",
    title: "Voice F — Elegant & Mature",
    subtitle: "Composed, articulate, clear feminine confidence for serious topics.",
    traits: ["Graceful clarity", "Calm intelligence", "Professional delivery"],
  },
  G: {
    key: "G",
    title: "Voice G — Custom Configuration",
    subtitle: "Select any provider voice and tune supported expressive preferences.",
    traits: ["Provider voice ID", "Expressive style tuning", "Persistent profile"],
  },
};

export interface PreviewSample {
  id: string;
  label: string;
  text: string;
  styleHint: string;
}

export const VOICE_PREVIEW_SAMPLES: PreviewSample[] = [
  {
    id: "casual_hindi",
    label: "Casual Hindi",
    text: "हाँ जी! बोलिए ना। अरे बाबा, सुन रही हूँ मैं।",
    styleHint: "warm casual everyday Indian conversation",
  },
  {
    id: "playful_hinglish",
    label: "Playful Hinglish",
    text: "Accha ji! Aaj bade sweet ban rahe ho. Pakka kuch kaam hoga tumhe!",
    styleHint: "playful smiling teasing tone",
  },
  {
    id: "cute_excitement",
    label: "Cute Excitement",
    text: "Areyyyy waah! Sachiiii? Yaar, ye toh bahut hi achhi baat hai!",
    styleHint: "bright spontaneous excitement with smiling energy",
  },
  {
    id: "nakhreeli",
    label: "Nakhreeli",
    text: "Main hi kyun karun? Mera kya fayda hoga? Hmm... accha baba, maan gayi!",
    styleHint: "cute playful mock attitude melting into warm smile",
  },
  {
    id: "soothing",
    label: "Soothing",
    text: "Hmm... koi baat nahi. Aaram se batao. Jaldi nahi hai, main sun rahi hoon.",
    styleHint: "soft comforting gentle calm whisper-warmth",
  },
  {
    id: "savage",
    label: "Savage",
    text: "Accha ji? Zyada hero mat bano. Pehle apna logic toh theek kar lo!",
    styleHint: "amused sharp witty sarcastic punchline",
  },
  {
    id: "narazgi",
    label: "Narazgi",
    text: "Nahi, ab mujhe baat nahi karni. Har baar aise hi tang karte ho mujhe.",
    styleHint: "soft mock annoyance with restrained pouty cadence",
  },
  {
    id: "professional",
    label: "Professional",
    text: "Mujhe nahi lagta ye decision abhi lena sahi hoga. Ek baar saari information verify kar lete hain.",
    styleHint: "composed mature clear analytical confidence",
  },
  {
    id: "poetry",
    label: "Original Poetry",
    text: "कुछ बातें अधूरी होकर भी मुकम्मल होती हैं, और कुछ ख़ामोशियाँ शब्दों से ज़्यादा बोल जाती हैं।",
    styleHint: "poetic shayari recitation with gentle pauses and depth",
  },
];

export const DEFAULT_PREFERENCES: ExpressivePreferences = {
  language: "hinglish",
  playfulness: 74,
  cuteness: 78,
  softness: 72,
  warmth: 82,
  huskiness: 22,
  savageThreshold: 60,
  expressiveIntensity: 75,
  speakingSpeed: 1.0,
  pitchStyle: "youthful adult feminine Indian sweet warm resonance",
  pronunciationNote: "",
};

export const DEFAULT_VOICE_CONFIG: SavedVoiceConfig = {
  provider: "Google Gemini TTS (v1beta)",
  model: "gemini-3.8-flash-tts",
  voiceId: "Zephyr",
  voiceName: "Zephyr",
  profileKey: "A",
  language: "hinglish",
  preferences: DEFAULT_PREFERENCES,
  outputVolume: 90,
  savedAt: new Date(0).toISOString(),
  version: 1,
  onboarded: false,
};

export const DEFAULT_AVATAR_SETTINGS: AvatarSettingsConfig = {
  mode: "living_portrait",
  animationEnabled: true,
  blinkingEnabled: true,
  eyeMovementEnabled: true,
  headMovementEnabled: true,
  lipSyncEnabled: true,
  lipSyncQuality: "auto",
  emotionalAnimationEnabled: true,
  idleAnimationEnabled: true,
  renderQuality: "high",
  syncOffsetMs: 0,
  expressionIntensity: 72,
  backgroundBrightness: 94,
  framing: "balanced",
  videoQuality: "720p",
  batterySaver: false,
  landmarks: {
    leftEyeX: 0.425,
    leftEyeY: 0.343,
    rightEyeX: 0.585,
    rightEyeY: 0.341,
    eyeWidth: 0.088,
    eyeHeight: 0.036,
    mouthX: 0.508,
    mouthY: 0.456,
    mouthWidth: 0.128,
    mouthHeight: 0.03,
    chinY: 0.53,
  },
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: "dark",
  outputVolume: 90,
  captionsEnabled: true,
  textSize: "normal",
  highContrast: false,
  reducedMotion: false,
  wireframeEnabled: true,
  autoSpeakReplies: true,
  wakeWordEnabled: false,
  allowShortWakeWords: false,
  wakeSoundEnabled: true,
  wakeSoundMuted: false,
  wakeSoundVolume: 45,
  wakeSoundPreset: "crystal",
  customWakeAudioDataUrl: null,
  selectedMicId: "",
  selectedOutputId: "",
  saveSearchHistory: true,
  saveConversationHistory: true,
  defaultLocation: "",
  timezone: "Asia/Kolkata",
  avatar: DEFAULT_AVATAR_SETTINGS,
};

export const WAKE_PHRASES_PRIMARY = [
  "hey priyu",
  "hi priyu",
  "oye priyu",
  "hello priyu",
  "arey priyu",
  "arre priyu",
  "priyu suno",
  "priyu meri baat suno",
  "priyu idhar suno",
  "beta bolo",
  "beta suno",
  "hey प्रियू",
  "सुनो प्रियू",
  "प्रियू सुनो",
  "हाय प्रियू",
  "हेलो प्रियू",
];

export const WAKE_PHRASES_SHORT = ["priyu", "प्रियू"];

export const WAKE_ACKNOWLEDGEMENTS = [
  "Haan jiii!",
  "Boliye naaa!",
  "Hmm? Sun rahi hoon.",
  "Arey baba, haan!",
];

export const WAKE_ACKNOWLEDGEMENTS_OWNER = [
  "Ji Priyanshu Ji!",
  "Haan Analyzer Ji!",
  "Boliye Samay Ji!",
  "Ji Boss!",
  "Yes Sir?",
];

export const STOP_SPEAKING_COMMANDS = [
  "stop speaking",
  "stop singing",
  "stop music",
  "stop video",
  "video band karo",
  "video rok do",
  "video pause karo",
  "chup ho jao",
  "bas karo",
  "priyu ruk jao",
  "ruk jao",
  "ab mat bolo",
  "stop",
  "bas",
  "chup",
  "cancel",
];

export const STOP_LISTENING_COMMANDS = [
  "stop listening",
  "mic band karo",
  "microphone off",
  "so jao",
  "bye priyu",
  "bye",
];

export const STATE_LABELS: Record<string, string> = {
  standby: "Standby",
  listening: "Listening",
  processing: "Thinking",
  speaking: "Speaking",
  singing: "Performing music",
  searching: "Searching web",
  tool: "Running action",
  error: "Service notice",
  mic_off: "Microphone off",
  sleeping: "Resting",
};

export const MAIN_SAMAY_HOON_SAMPLE =
  "मैं समय हूँ। अनादि हूँ। अनंत हूँ। शाश्वत हूँ। मेरे प्रवाह में सभ्यताएँ जन्म लेती हैं, विचार बदलते हैं और इतिहास अपने अस्तित्व के नए अध्याय लिखता है।";
