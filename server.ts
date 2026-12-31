import crypto from "crypto";
import dotenv from "dotenv";
import express from "express";
import fs from "fs";
import http from "http";
import path from "path";
import { WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import { Modality, type LiveServerMessage } from "@google/genai";
import {
  claimOwnerPasscode,
  getTrustedAuthorizedInfo,
  getTrustedProfilePublic,
  isAuthConfigured,
  loginOwner,
  loginTrustedMember,
  revokeSessionToken,
  updateTrustedProfile,
  verifyOwnerToken,
  verifySessionToken,
} from "./server/auth.ts";
import {
  ai,
  audioAi,
  classifyGeminiError,
  getRecentErrors,
  hasGeminiKey,
  liveAi,
  mediaBetaAi,
  recordServiceError,
} from "./server/gemini.ts";
import {
  DEFAULT_OWNER_PROFILE,
  formatMemberReference,
  getAstitvaMember,
  listAstitvaMembers,
  loadAstitvaDirectory,
  loadKnowledgeFile,
  resetKnowledgeToSeed,
  saveAstitvaDirectory,
  saveKnowledgeFile,
  searchMembersByLocation,
  searchMembersByRole,
  type AstitvaKnowledgeFile,
  type AstitvaMember,
  type AstitvaMemberRecord,
} from "./server/directory.ts";
import {
  PRIYU_TOOLS,
  buildPriyuSystemInstruction,
  buildSpeechStyleDirective,
  detectRecognizedIdentity,
  getTimeContext,
  inferContextualEmotionStyle,
  type ExpressivePreferences,
  type RecognizedIdentity,
} from "./server/priyuPrompt.ts";

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const STARTED_AT = new Date().toISOString();

const app = express();
app.disable("x-powered-by");

// Mount larger JSON body parser exclusively for video uploads before global 12mb parser
app.use("/api/avatar/upload-video", express.json({ limit: "38mb" }));
app.use(express.json({ limit: "12mb" }));

// Allowed safe external host checker
function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

// Curated documented Gemini preset fallback list only used if liveAi.voices.list is unavailable
const DOCUMENTED_PRESET_VOICES = [
  { id: "Zephyr", display_name: "Zephyr", description: "Bright, friendly, youthful tone", gender: "female", language_code: "en-US", accent: "Neutral", pitch: "medium-high" },
  { id: "Kore", display_name: "Kore", description: "Firm, clear, balanced feminine voice", gender: "female", language_code: "en-US", accent: "Neutral", pitch: "medium" },
  { id: "Aoede", display_name: "Aoede", description: "Warm, breezy, lyrical feminine tone", gender: "female", language_code: "en-US", accent: "Neutral", pitch: "medium" },
  { id: "Leda", display_name: "Leda", description: "Youthful, playful, bright delivery", gender: "female", language_code: "en-US", accent: "Neutral", pitch: "high" },
  { id: "Callirrhoe", display_name: "Callirrhoe", description: "Easy-going, soft, conversational", gender: "female", language_code: "en-US", accent: "Neutral", pitch: "medium" },
  { id: "Autonoe", display_name: "Autonoe", description: "Clear, bright, expressive", gender: "female", language_code: "en-US", accent: "Neutral", pitch: "medium-high" },
  { id: "Despina", display_name: "Despina", description: "Smooth, soothing, calm resonance", gender: "female", language_code: "en-US", accent: "Neutral", pitch: "medium-low" },
  { id: "Vindemiatrix", display_name: "Vindemiatrix", description: "Gentle, warm, comforting tone", gender: "female", language_code: "en-US", accent: "Neutral", pitch: "medium-low" },
  { id: "Laomedeia", display_name: "Laomedeia", description: "Upbeat, lively, mischievous sparkle", gender: "female", language_code: "en-US", accent: "Neutral", pitch: "high" },
  { id: "Erinome", display_name: "Erinome", description: "Clear, poised, articulate elegance", gender: "female", language_code: "en-US", accent: "Neutral", pitch: "medium" },
  { id: "Pulcherrima", display_name: "Pulcherrima", description: "Confident, forward, sharp delivery", gender: "female", language_code: "en-US", accent: "Neutral", pitch: "medium" },
  { id: "Achernar", display_name: "Achernar", description: "Soft, husky, intimate warmth", gender: "female", language_code: "en-US", accent: "Neutral", pitch: "low" },
  { id: "Sulafat", display_name: "Sulafat", description: "Warm, velvety, expressive depth", gender: "female", language_code: "en-US", accent: "Neutral", pitch: "medium-low" },
  { id: "Puck", display_name: "Puck", description: "Upbeat, playful, conversational", gender: "male", language_code: "en-US", accent: "Neutral", pitch: "medium" },
  { id: "Charon", display_name: "Charon", description: "Deep, resonant cinematic narrator (ideal for Main Samay Hoon)", gender: "male", language_code: "en-US", accent: "Neutral", pitch: "low" },
];

type VoiceRecord = {
  id: string;
  display_name: string;
  description: string;
  gender: string;
  language_code: string;
  accent: string;
  pitch: string;
  source: "live_api" | "documented_preset";
  profileKey: string;
};

let cachedVoices: { fetchedAt: number; source: "live_api" | "documented_preset"; voices: VoiceRecord[] } | null = null;

function assignProfileKey(v: { id: string; description?: string; pitch?: string; gender?: string }, idx: number): string {
  const id = v.id.toLowerCase();
  const desc = (v.description ?? "").toLowerCase();
  if (id === "leda" || id === "zephyr" || desc.includes("youthful") || desc.includes("bright") || desc.includes("cheerful")) {
    return "A";
  }
  if (id === "despina" || id === "vindemiatrix" || id === "callirrhoe" || desc.includes("gentle") || desc.includes("smooth") || desc.includes("soothing") || desc.includes("soft")) {
    return "B";
  }
  if (id === "laomedeia" || id === "autonoe" || desc.includes("upbeat") || desc.includes("lively") || desc.includes("playful")) {
    return "C";
  }
  if (id === "aoede" || id === "kore" || desc.includes("warm") || desc.includes("breezy") || desc.includes("conversational")) {
    return "D";
  }
  if (id === "achernar" || id === "sulafat" || desc.includes("deep") || desc.includes("husky") || desc.includes("velvet") || (v.pitch ?? "").includes("low")) {
    return "E";
  }
  if (id === "erinome" || id === "pulcherrima" || desc.includes("poised") || desc.includes("clear") || desc.includes("elegant") || desc.includes("firm")) {
    return "F";
  }
  const keys = ["A", "B", "C", "D", "E", "F"];
  return keys[idx % keys.length];
}

// Validation schemas
const PreferencesSchema = z.object({
  language: z.enum(["hinglish", "hindi", "indian-english"]).default("hinglish"),
  playfulness: z.number().min(0).max(100).default(72),
  cuteness: z.number().min(0).max(100).default(78),
  softness: z.number().min(0).max(100).default(70),
  warmth: z.number().min(0).max(100).default(80),
  huskiness: z.number().min(0).max(100).default(25),
  savageThreshold: z.number().min(0).max(100).default(60),
  expressiveIntensity: z.number().min(0).max(100).default(75),
  speakingSpeed: z.number().min(0.75).max(1.35).default(1.0),
  pitchStyle: z.string().max(160).default("natural sweet conversational resonance"),
  pronunciationNote: z.string().max(200).optional(),
});

const ChatTurnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  text: z.string().max(4000),
});

const DEFAULT_PREFS_SERVER = {
  language: "hinglish" as const,
  playfulness: 72,
  cuteness: 78,
  softness: 70,
  warmth: 80,
  huskiness: 25,
  savageThreshold: 60,
  expressiveIntensity: 75,
  speakingSpeed: 1.0,
  pitchStyle: "natural sweet conversational resonance",
};

const ChatRequestSchema = z.object({
  message: z.string().min(1).max(4000),
  history: z.array(ChatTurnSchema).max(24).default([]),
  speakerName: z.string().max(80).nullable().optional(),
  voiceId: z.string().max(120).default("Zephyr"),
  voiceName: z.string().max(120).default("Zephyr"),
  ttsModel: z.enum(["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"]).default("gemini-3.8-flash-tts"),
  preferences: PreferencesSchema.default(DEFAULT_PREFS_SERVER),
  withSpeech: z.boolean().default(true),
  locationLabel: z.string().max(200).nullable().optional(),
  timezone: z.string().max(64).optional(),
  recognizedIdentity: z.enum(["owner_alias", "arunabha_dada", "chariot"]).nullable().optional(),
});

// ------------------------------------------------------------------
// REAL OPEN-METEO WEATHER HELPER (ZERO KEY REQUIRED)
// ------------------------------------------------------------------
const WMO_CODES: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Foggy",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Dense drizzle",
  56: "Freezing drizzle",
  57: "Dense freezing drizzle",
  61: "Slight rain",
  63: "Moderate rain",
  65: "Heavy rain",
  66: "Light freezing rain",
  67: "Heavy freezing rain",
  71: "Slight snow",
  73: "Moderate snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Light rain showers",
  81: "Moderate rain showers",
  82: "Violent rain showers",
  85: "Light snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with hail",
  99: "Severe thunderstorm with hail",
};

async function fetchJsonWithTimeout(url: string, timeoutMs = 8000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Upstream returned HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchRealWeather(locationInput: string, requestedTimezone?: string) {
  const cleanLoc = locationInput.trim();
  if (!cleanLoc) {
    throw new Error("Please provide a city or place name.");
  }
  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleanLoc)}&count=1&language=en&format=json`;
  const geoData = await fetchJsonWithTimeout(geoUrl);
  const place = geoData?.results?.[0];
  if (!place) {
    throw new Error(`Could not find coordinates for "${cleanLoc}". Try a nearby major city.`);
  }

  const lat = Number(place.latitude);
  const lon = Number(place.longitude);
  const tz = requestedTimezone?.trim() || String(place.timezone || "Asia/Kolkata");
  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset` +
    `&forecast_days=5&timezone=${encodeURIComponent(tz)}`;

  const data = await fetchJsonWithTimeout(forecastUrl);
  const cur = data?.current;
  const dailyRaw = data?.daily;
  if (!cur || !dailyRaw) {
    throw new Error("Open-Meteo returned incomplete forecast data.");
  }

  const daily = (dailyRaw.time ?? []).map((dateStr: string, idx: number) => {
    const code = Number(dailyRaw.weather_code?.[idx] ?? 0);
    return {
      date: dateStr,
      tempMaxC: Math.round(Number(dailyRaw.temperature_2m_max?.[idx] ?? 0) * 10) / 10,
      tempMinC: Math.round(Number(dailyRaw.temperature_2m_min?.[idx] ?? 0) * 10) / 10,
      rainProbability: Number(dailyRaw.precipitation_probability_max?.[idx] ?? 0),
      condition: WMO_CODES[code] || "Variable",
    };
  });

  const curCode = Number(cur.weather_code ?? 0);
  const displayLoc = [place.name, place.admin1].filter(Boolean).join(", ");

  return {
    location: displayLoc || cleanLoc,
    country: place.country ? String(place.country) : undefined,
    latitude: lat,
    longitude: lon,
    timezone: String(data.timezone || tz),
    current: {
      temperatureC: Math.round(Number(cur.temperature_2m ?? 0) * 10) / 10,
      feelsLikeC: Math.round(Number(cur.apparent_temperature ?? 0) * 10) / 10,
      humidity: Number(cur.relative_humidity_2m ?? 0),
      windKmh: Math.round(Number(cur.wind_speed_10m ?? 0) * 10) / 10,
      precipitationMm: Number(cur.precipitation ?? 0),
      condition: WMO_CODES[curCode] || "Variable",
      weatherCode: curCode,
    },
    today: daily[0]
      ? {
          tempMaxC: daily[0].tempMaxC,
          tempMinC: daily[0].tempMinC,
          rainProbability: daily[0].rainProbability,
          sunrise: dailyRaw.sunrise?.[0],
          sunset: dailyRaw.sunset?.[0],
        }
      : undefined,
    daily,
    retrievedAt: new Date().toISOString(),
    source: "Open-Meteo",
  };
}

// ------------------------------------------------------------------
// REAL YOUTUBE DATA API V3 PROXY (SERVER-SIDE KEY ONLY)
// ------------------------------------------------------------------
function getYouTubeApiKey(): string {
  return (process.env.YOUTUBE_API_KEY || "").trim();
}

async function searchRealYouTube(queryInput: string) {
  const cleanQuery = queryInput.trim();
  const youtubeSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQuery)}`;
  const key = getYouTubeApiKey();
  if (!key) {
    return {
      configured: false,
      query: cleanQuery,
      videos: [],
      youtubeSearchUrl,
      error:
        "YOUTUBE_API_KEY is not configured in Settings > Secrets. You can open YouTube directly or paste any YouTube URL/video ID below to play it in the floating popup player.",
      retrievedAt: new Date().toISOString(),
    };
  }

  const url =
    `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=8` +
    `&q=${encodeURIComponent(cleanQuery)}&key=${encodeURIComponent(key)}`;
  const data = await fetchJsonWithTimeout(url);
  const videos = Array.isArray(data?.items)
    ? data.items
        .map((item: any) => {
          const videoId = String(item?.id?.videoId || "");
          if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;
          const sn = item?.snippet ?? {};
          return {
            videoId,
            title: String(sn.title || "Untitled video"),
            channelTitle: String(sn.channelTitle || "YouTube"),
            description: String(sn.description || ""),
            thumbnailUrl: String(sn.thumbnails?.medium?.url || sn.thumbnails?.default?.url || ""),
            publishedAt: String(sn.publishedAt || ""),
            watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
          };
        })
        .filter(Boolean)
    : [];

  return {
    configured: true,
    query: cleanQuery,
    videos,
    youtubeSearchUrl,
    retrievedAt: new Date().toISOString(),
  };
}

// In-memory generated music store (binary audio bytes served cleanly over HTTP)
interface StoredTrack {
  id: string;
  interactionId: string;
  mimeType: string;
  buffer: Buffer;
  prompt: string;
  lyrics: string;
  createdAt: string;
  durationSec?: number;
}
const musicTracks = new Map<string, StoredTrack>();
const MAX_TRACKS = 12;

function saveTrack(track: StoredTrack): void {
  musicTracks.set(track.id, track);
  if (musicTracks.size > MAX_TRACKS) {
    const oldestKey = musicTracks.keys().next().value;
    if (oldestKey) musicTracks.delete(oldestKey);
  }
}

// Extract url_citation annotations from grounded Interactions output
function extractUrlCitations(interaction: any): Array<{ url: string; title: string }> {
  const seen = new Set<string>();
  const sources: Array<{ url: string; title: string }> = [];
  for (const step of interaction?.steps ?? []) {
    if (step?.type === "model_output") {
      for (const block of step.content ?? []) {
        if (block?.type === "text") {
          for (const ann of block.annotations ?? []) {
            if (ann?.type === "url_citation" && typeof ann.url === "string" && isSafeHttpUrl(ann.url)) {
              if (!seen.has(ann.url)) {
                seen.add(ann.url);
                sources.push({
                  url: ann.url,
                  title: typeof ann.title === "string" && ann.title.trim() ? ann.title.trim() : ann.url,
                });
              }
            }
          }
        }
      }
    }
  }
  return sources;
}

// Extract place citations from Google Maps grounded output
function extractMapPlaces(interaction: any): Array<{ name: string; url: string; reviewSnippets: string[] }> {
  const placesByUrl = new Map<string, { name: string; url: string; reviewSnippets: string[] }>();

  const toSnippetStrings = (raw: unknown): string[] => {
    if (!Array.isArray(raw)) return [];
    return raw
      .map((s) => (typeof s === "string" ? s : typeof (s as any)?.text === "string" ? (s as any).text : ""))
      .filter(Boolean)
      .slice(0, 3);
  };

  for (const step of interaction?.steps ?? []) {
    if (step?.type === "google_maps_result") {
      for (const res of step.result ?? []) {
        for (const place of res?.places ?? []) {
          if (place?.url && isSafeHttpUrl(place.url)) {
            placesByUrl.set(place.url, {
              name: place.name || "Location",
              url: place.url,
              reviewSnippets: toSnippetStrings(place.review_snippets),
            });
          }
        }
      }
    } else if (step?.type === "model_output") {
      for (const block of step.content ?? []) {
        if (block?.type === "text") {
          for (const ann of block.annotations ?? []) {
            if (ann?.type === "place_citation" && ann.url && isSafeHttpUrl(ann.url) && !placesByUrl.has(ann.url)) {
              placesByUrl.set(ann.url, {
                name: ann.name || "Location",
                url: ann.url,
                reviewSnippets: toSnippetStrings(ann.review_snippets),
              });
            } else if (ann?.type === "url_citation" && ann.url && isSafeHttpUrl(ann.url) && !placesByUrl.has(ann.url)) {
              placesByUrl.set(ann.url, {
                name: ann.title || ann.url,
                url: ann.url,
                reviewSnippets: [],
              });
            }
          }
        }
      }
    }
  }

  return Array.from(placesByUrl.values());
}

// Helper: synthesize TTS audio WAV (base64)
async function synthesizeSpeechWav(options: {
  text: string;
  voiceId: string;
  model: "gemini-3.8-flash-tts" | "gemini-3.8-flash-lite-tts";
  styleDirective: string;
  languageCode?: string;
}): Promise<{ data: string; mimeType: string; modelUsed: string; voiceUsed: string }> {
  const cleanText = options.text.replace(/[*_`#]+/g, "").trim();
  if (!cleanText) {
    throw new Error("Empty text cannot be synthesized.");
  }

  const languageCode = options.languageCode || "hi-IN";
  const isFlashFlagship = options.model === "gemini-3.8-flash-tts";

  const interaction = await audioAi.interactions.create({
    model: options.model,
    input: [
      {
        type: "text",
        text: cleanText,
        annotations: [
          {
            type: "speech_metadata",
            style: options.styleDirective,
          },
        ],
      },
    ],
    response_format: { type: "audio" },
    generation_config: {
      speech_config: [
        {
          language: isFlashFlagship ? undefined : languageCode,
          voice: options.voiceId,
        },
      ],
    },
    store: false,
  } as any);

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error("Voice provider returned no audio payload.");
  }

  return {
    data: audio.data,
    mimeType: audio.mime_type || "audio/wav",
    modelUsed: options.model,
    voiceUsed: options.voiceId,
  };
}

// ------------------------------------------------------------------
// HEALTH & DIAGNOSTICS
// ------------------------------------------------------------------
app.get("/api/health", (req, res) => {
  const session = verifySessionToken(req.headers.authorization);
  const authState = isAuthConfigured();
  res.json({
    ok: true,
    startedAt: STARTED_AT,
    geminiConfigured: hasGeminiKey(),
    models: {
      conversation: "gemini-helium",
      liveVoice: "gemini-4-live",
      ttsFlagship: "gemini-3.8-flash-tts",
      ttsFast: "gemini-3.8-flash-lite-tts",
      transcription: "gemini-3.5-transcribe",
      music: "lyria-4",
    },
    auth: {
      configured: authState.configured,
      requiresClaim: authState.requiresClaim,
      source: authState.source,
      role: session ? session.role : "guest",
    },
    cachedVoiceSource: cachedVoices?.source ?? null,
    youtubeConfigured: Boolean(getYouTubeApiKey()),
    recentErrors: session?.role === "owner" ? getRecentErrors() : getRecentErrors().slice(0, 5),
  });
});

// ------------------------------------------------------------------
// OWNER & TRUSTED-MEMBER AUTHENTICATION
// ------------------------------------------------------------------
app.get("/api/auth/status", (req, res) => {
  const state = isAuthConfigured();
  const session = verifySessionToken(req.headers.authorization);
  const trusted = getTrustedProfilePublic();
  res.json({
    configured: state.configured,
    requiresClaim: state.requiresClaim,
    source: state.source,
    authenticated: session?.role === "owner",
    role: session ? session.role : "guest",
    displayName: session ? session.displayName : null,
    expiresAt: session ? new Date(session.expiresAt).toISOString() : null,
    trustedConfigured: trusted.hasPasscode,
  });
});

app.post("/api/auth/claim", (req, res) => {
  const parsed = z.object({ passcode: z.string().min(4).max(64) }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Passcode must be between 4 and 64 characters." });
  }
  const result = claimOwnerPasscode(parsed.data.passcode);
  if (!result.ok) {
    return res.status(409).json({ error: result.error });
  }
  return res.json({
    ok: true,
    token: result.token,
    role: "owner",
    displayName: "Priyanshu Dwivedi",
    expiresAt: result.expiresAt,
  });
});

app.post("/api/auth/login", (req, res) => {
  const parsed = z.object({ passcode: z.string().min(1).max(64) }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Enter a valid passcode." });
  }
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const result = loginOwner(parsed.data.passcode, ip);
  if (!result.ok) {
    return res.status(result.status || 401).json({ error: result.error });
  }
  return res.json({
    ok: true,
    token: result.token,
    role: "owner",
    displayName: "Priyanshu Dwivedi",
    expiresAt: result.expiresAt,
  });
});

app.post("/api/auth/trusted/login", (req, res) => {
  const parsed = z.object({ passcode: z.string().min(1).max(64) }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Enter a valid trusted-member passcode." });
  }
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const result = loginTrustedMember(parsed.data.passcode, ip);
  if (!result.ok) {
    return res.status(result.status || 401).json({ error: result.error });
  }
  return res.json({
    ok: true,
    token: result.token,
    role: "trusted_member",
    displayName: result.displayName || "Arunabha Dada",
    expiresAt: result.expiresAt,
  });
});

app.post("/api/auth/logout", (req, res) => {
  revokeSessionToken(req.headers.authorization);
  res.json({ ok: true });
});

// Owner-only management of Arunabha Dada trusted-member authorization
app.get("/api/owner/trusted", (req, res) => {
  const session = verifyOwnerToken(req.headers.authorization);
  if (!session) {
    return res.status(401).json({ error: "Owner authentication required." });
  }
  res.json({ profile: getTrustedProfilePublic() });
});

app.put("/api/owner/trusted", (req, res) => {
  const session = verifyOwnerToken(req.headers.authorization);
  if (!session) {
    return res.status(401).json({ error: "Owner authentication required." });
  }
  const schema = z.object({
    passcode: z.string().min(4).max(64).optional(),
    clearPasscode: z.boolean().optional(),
    permissions: z.object({
      allowPerformanceInfo: z.boolean(),
      allowCreativeProjects: z.boolean(),
      allowGeneralUpdates: z.boolean(),
      authorizedNotes: z.string().max(1000).default(""),
    }),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid trusted-member configuration (passcode must be 4-64 chars if provided)." });
  }
  try {
    const updated = updateTrustedProfile(parsed.data);
    return res.json({ ok: true, profile: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to save trusted profile.";
    recordServiceError("/api/owner/trusted", 500, msg);
    return res.status(500).json({ error: "Could not save trusted-member settings." });
  }
});

// Tier-2 Trusted-Member info endpoint (accessible only to verified Arunabha Dada or Owner)
app.get("/api/trusted/info", (req, res) => {
  const session = verifySessionToken(req.headers.authorization);
  if (!session || (session.role !== "trusted_member" && session.role !== "owner")) {
    return res.status(401).json({ error: "Trusted-member or owner verification required." });
  }
  res.json(getTrustedAuthorizedInfo());
});

// Public read-only Astitva Community Directory (approved non-confidential 26-member reference)
app.get("/api/directory", (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const location = typeof req.query.location === "string" ? req.query.location.trim() : "";
  const role = typeof req.query.role === "string" ? req.query.role.trim() : "";
  const kb = loadKnowledgeFile();

  let members: AstitvaMemberRecord[] = kb.members;
  if (q) {
    const byAlias = getAstitvaMember(q);
    const byLoc = searchMembersByLocation(q);
    const byRole = searchMembersByRole(q);
    const map = new Map<string, AstitvaMemberRecord>();
    for (const item of [...byAlias, ...byLoc, ...byRole]) {
      map.set(item.id, item);
    }
    members = Array.from(map.values());
  }
  if (location) {
    const locSet = new Set(searchMembersByLocation(location).map((m) => m.id));
    members = members.filter((m) => locSet.has(m.id));
  }
  if (role) {
    const roleSet = new Set(searchMembersByRole(role).map((m) => m.id));
    members = members.filter((m) => roleSet.has(m.id));
  }

  return res.json({
    schemaVersion: kb.schemaVersion,
    community: kb.community,
    owner: {
      id: kb.owner.id,
      displayName: kb.owner.displayName,
      aliases: kb.owner.aliases,
      preferredAddresses: kb.owner.preferredAddresses,
      role: kb.owner.role,
      performanceIdentities: kb.owner.performanceIdentities,
      creativeBrand: kb.owner.creativeBrand,
      creativeProject: kb.owner.creativeProject,
      interests: kb.owner.interests,
    },
    totalCount: kb.members.length,
    members,
  });
});

// Owner-only Astitva / StarMaker directory editing endpoints (protected server-side)
const AstitvaMemberSchema = z.object({
  name: z.string().min(1).max(120),
  reference: z.string().min(1).max(400),
  preferredAddress: z.string().min(1).max(120),
  greetingHint: z.string().max(300).optional(),
});

const AstitvaMemberRecordSchema = z.object({
  id: z.string().min(1).max(80),
  displayName: z.string().min(1).max(120),
  preferredAddress: z.string().min(1).max(120),
  aliases: z.array(z.string().max(120)).max(20).default([]),
  roles: z.array(z.string().max(120)).max(15).optional(),
  origin: z.string().max(160).optional(),
  profession: z.string().max(160).optional(),
  reportedResidence: z.string().max(160).optional(),
  previouslyReportedResidence: z.string().max(160).optional(),
  residenceStatus: z.string().max(120).optional(),
  providedLocationReference: z.string().max(200).optional(),
  performanceIdentities: z.array(z.string().max(120)).max(10).optional(),
  knownDialogue: z.string().max(200).optional(),
  voiceSimilarityNote: z.string().max(300).optional(),
  greetingHint: z.string().max(300).optional(),
  community: z.string().max(80).optional(),
  sharingScope: z.string().max(80).optional(),
  source: z.string().max(80).optional(),
  profileRef: z.string().max(120).optional(),
});

app.get("/api/owner/directory", (req, res) => {
  const session = verifyOwnerToken(req.headers.authorization);
  if (!session) {
    return res.status(401).json({ error: "Owner authentication required." });
  }
  const kb = loadKnowledgeFile();
  res.json({
    owner: DEFAULT_OWNER_PROFILE,
    circle: loadAstitvaDirectory(),
    knowledge: kb,
  });
});

app.put("/api/owner/directory", (req, res) => {
  const session = verifyOwnerToken(req.headers.authorization);
  if (!session) {
    return res.status(401).json({ error: "Owner authentication required." });
  }

  // Support full V16.0 structured knowledge JSON import
  if (req.body && typeof req.body === "object" && "knowledge" in req.body) {
    const kbSchema = z.object({
      knowledge: z.object({
        schemaVersion: z.string().max(20).default("1.0"),
        community: z.object({
          name: z.string().min(1).max(120),
          platform: z.string().min(1).max(120),
          timezone: z.string().max(64).default("Asia/Kolkata"),
          memberCount: z.number().optional(),
          note: z.string().max(400).optional(),
          source: z.string().max(120).optional(),
          sharingScope: z.string().max(120).optional(),
        }),
        owner: z.object({
          id: z.string().min(1).max(80),
          displayName: z.string().min(1).max(120),
          aliases: z.array(z.string().max(120)).max(30),
          preferredAddresses: z.array(z.string().max(120)).max(20),
          role: z.string().max(120),
          performanceIdentities: z.array(z.string().max(120)).max(20).default([]),
          creativeBrand: z.string().max(120).default("Analyzer"),
          creativeProject: z.string().max(120).default("Priyu"),
          interests: z.array(z.string().max(120)).max(30).default([]),
          projectThemes: z.array(z.string().max(120)).max(20).optional(),
          personaPreferences: z.array(z.string().max(160)).max(20).optional(),
          fictionalPersonaRelationship: z.string().max(400).optional(),
        }),
        members: z.array(AstitvaMemberRecordSchema).min(1).max(200),
      }),
    });
    const parsedKb = kbSchema.safeParse(req.body);
    if (!parsedKb.success) {
      return res.status(400).json({ error: "Invalid Astitva knowledge JSON format (must include community, owner, and 1-200 members)." });
    }
    try {
      const saved = saveKnowledgeFile(parsedKb.data.knowledge as AstitvaKnowledgeFile);
      return res.json({ ok: true, knowledge: saved, circle: loadAstitvaDirectory() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save knowledge file.";
      recordServiceError("/api/owner/directory", 500, msg);
      return res.status(500).json({ error: "Could not save knowledge file." });
    }
  }

  // Legacy flat circle edit support
  const parsed = z.object({ circle: z.array(AstitvaMemberSchema).min(1).max(200) }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Provide 1 to 200 valid directory entries." });
  }
  const cleaned: AstitvaMember[] = parsed.data.circle.map((entry) => ({
    name: entry.name.trim(),
    reference: entry.reference.trim(),
    preferredAddress: entry.preferredAddress.trim(),
    ...(entry.greetingHint?.trim() ? { greetingHint: entry.greetingHint.trim() } : {}),
  }));
  try {
    saveAstitvaDirectory(cleaned);
    return res.json({ ok: true, circle: cleaned, knowledge: loadKnowledgeFile() });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to save directory.";
    recordServiceError("/api/owner/directory", 500, msg);
    return res.status(500).json({ error: "Could not save directory file." });
  }
});

app.post("/api/owner/directory/reset", (req, res) => {
  const session = verifyOwnerToken(req.headers.authorization);
  if (!session) {
    return res.status(401).json({ error: "Owner authentication required." });
  }
  try {
    const seed = resetKnowledgeToSeed();
    return res.json({ ok: true, knowledge: seed, circle: loadAstitvaDirectory() });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to reset directory.";
    recordServiceError("/api/owner/directory/reset", 500, msg);
    return res.status(500).json({ error: "Could not reset directory to seed file." });
  }
});

// ------------------------------------------------------------------
// LIVE WEATHER (OPEN-METEO) & YOUTUBE SEARCH PROXY
// ------------------------------------------------------------------
app.post("/api/weather", async (req, res) => {
  const schema = z.object({
    location: z.string().min(1).max(160),
    timezone: z.string().max(64).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Enter a valid city or location name." });
  }
  try {
    const report = await fetchRealWeather(parsed.data.location, parsed.data.timezone);
    return res.json(report);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Weather lookup failed.";
    recordServiceError("/api/weather", 502, msg);
    return res.status(502).json({ error: msg });
  }
});

app.post("/api/youtube/search", async (req, res) => {
  const schema = z.object({
    query: z.string().min(1).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Enter a valid YouTube search query." });
  }
  try {
    const result = await searchRealYouTube(parsed.data.query);
    return res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "YouTube search failed.";
    recordServiceError("/api/youtube/search", 502, msg);
    return res.status(502).json({
      configured: Boolean(getYouTubeApiKey()),
      query: parsed.data.query,
      videos: [],
      youtubeSearchUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(parsed.data.query)}`,
      error: msg,
      retrievedAt: new Date().toISOString(),
    });
  }
});

// ------------------------------------------------------------------
// PRIYU V23.0 LIVING AVATAR ASSETS (SAFE MULTI-CLIP STORAGE + OPT-IN OMNI VIDEO)
// ------------------------------------------------------------------
const AVATAR_DIR = path.resolve(process.cwd(), "public", "assets", "priyu");
const DEFAULT_PORTRAIT_NAME = "priyu-portrait.jpg";
const CLIP_KEYS = ["idle", "happy", "laugh", "surprise", "listening", "thinking", "shy", "comfort"] as const;
type ClipKey = (typeof CLIP_KEYS)[number];

const CLIP_PROMPTS: Record<ClipKey, string> = {
  idle: "natural gentle breathing, occasional realistic soft blinks, calm relaxed closed lips, barely perceptible peaceful posture, subtle breeze in loose hair and garden foliage, seamless loop with matching start and end pose",
  happy: "gentle warm genuine smile engaging cheeks and eyes softly, relaxed eyebrows, natural blinking, subtle joyful poise, seamless loop matching start and end pose",
  laugh: "natural restrained joyful laughter where cheeks lift, eyes narrow warmly, soft smile ripples gently, subtle shoulder lightness, seamless loop",
  surprise: "brief natural surprised eyebrow lift, slightly wider warm eyes, soft momentary hesitation, gentle recovery back to calm neutral closed lips, seamless loop",
  listening: "attentive warm eye contact, occasional natural blinking, soft calm resting closed lips, very rare subtle appreciative nod, seamless loop",
  thinking: "thoughtful calm upward-side gaze briefly, subtle gentle brow focus, relaxed lips, serene return to center, seamless loop",
  shy: "playful restrained shy smile, softened eyes glancing briefly aside, gentle subtle head poise, serene return, seamless loop",
  comfort: "gentle empathetic warmth in eyes, relaxed eyebrows, soft patient comforting closed-lip smile, steady calm presence, seamless loop",
};

function ensureAvatarDir(): void {
  if (!fs.existsSync(AVATAR_DIR)) {
    fs.mkdirSync(AVATAR_DIR, { recursive: true });
  }
}

// Serve built-in expression frames and dynamically uploaded/generated avatar assets directly
ensureAvatarDir();
app.use("/assets/priyu", express.static(AVATAR_DIR, { maxAge: "1d", fallthrough: false }));

function getAvatarAssetsInfo() {
  ensureAvatarDir();
  const customCandidates: Array<{ file: string; ext: string }> = [
    { file: "custom-portrait.png", ext: "png" },
    { file: "custom-portrait.jpg", ext: "jpg" },
    { file: "custom-portrait.webp", ext: "webp" },
  ];
  let portraitFile = DEFAULT_PORTRAIT_NAME;
  let isCustomPortrait = false;
  let latestMtime = 0;

  for (const c of customCandidates) {
    const p = path.join(AVATAR_DIR, c.file);
    if (fs.existsSync(p)) {
      const st = fs.statSync(p);
      if (st.mtimeMs >= latestMtime) {
        latestMtime = st.mtimeMs;
        portraitFile = c.file;
        isCustomPortrait = true;
      }
    }
  }
  if (!isCustomPortrait) {
    const defPath = path.join(AVATAR_DIR, DEFAULT_PORTRAIT_NAME);
    if (fs.existsSync(defPath)) latestMtime = fs.statSync(defPath).mtimeMs;
  }

  const clips: Partial<Record<ClipKey, string>> = {};
  let maxClipMtime = 0;
  for (const key of CLIP_KEYS) {
    let chosen: string | null = null;
    let chosenMtime = 0;
    for (const ext of ["mp4", "webm"]) {
      const file = `priyu-${key}.${ext}`;
      const p = path.join(AVATAR_DIR, file);
      if (fs.existsSync(p)) {
        const st = fs.statSync(p);
        if (st.mtimeMs >= chosenMtime) {
          chosenMtime = st.mtimeMs;
          chosen = file;
        }
      }
    }
    if (chosen) {
      clips[key] = `/assets/priyu/${chosen}?v=${Math.round(chosenMtime)}`;
      if (chosenMtime > maxClipMtime) maxClipMtime = chosenMtime;
    }
  }

  const idleUrl = clips.idle || null;
  const ver = Math.round(Math.max(latestMtime, maxClipMtime, Date.now()));
  return {
    portraitUrl: `/assets/priyu/${portraitFile}?v=${Math.round(latestMtime || ver)}`,
    isCustomPortrait,
    videoUrl: idleUrl,
    videoAvailable: Boolean(idleUrl),
    clips,
    omniModel: "gemini-omni-1.2-flash",
    geminiConfigured: hasGeminiKey(),
    externalAnimationBackendConfigured: false,
    updatedAt: new Date(Math.max(latestMtime, maxClipMtime, Date.now())).toISOString(),
  };
}

function hasValidImageMagic(buf: Buffer, mime: string): boolean {
  if (buf.length < 12) return false;
  if (mime === "image/png") {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === "image/jpeg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === "image/webp") {
    return buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";
  }
  return false;
}

function hasValidVideoMagic(buf: Buffer, mime: string): boolean {
  if (buf.length < 12) return false;
  if (mime === "video/mp4") {
    return buf.toString("ascii", 4, 8) === "ftyp";
  }
  if (mime === "video/webm") {
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  return false;
}

function inferServerExpression(text: string): {
  emotion:
    | "idle"
    | "laughing"
    | "surprised"
    | "playful"
    | "comforting"
    | "performing"
    | "irritated"
    | "shy"
    | "sad"
    | "curious";
  tier: "micro" | "mini" | "mega";
  cue?: string;
  intensity: number;
} {
  const t = text.toLowerCase();
  if (/(hehehe|hahaha|haha|<laugh>|giggle|khilkhila|hass\s*rahi|lol)/.test(t)) {
    return { emotion: "laughing", tier: "mega", cue: "laugh", intensity: 0.9 };
  }
  if (/(haww+|hawww+|ek minute|aisa kaise|sachiii|arey\s*waah|oh\s*my|kya baat)/.test(t)) {
    return { emotion: "surprised", tier: "mini", cue: "haww", intensity: 0.85 };
  }
  if (/(uff+|uf+|ufff|uff\s*oh|kitna tang|hadd hoti|mat karo na)/.test(t)) {
    return { emotion: "irritated", tier: "mini", cue: "uff", intensity: 0.72 };
  }
  if (/(aap bhi na|sharma|blush|fluster|chhup|nazar mat lagao)/.test(t)) {
    return { emotion: "shy", tier: "mini", cue: "aap_bhi_na", intensity: 0.74 };
  }
  if (/(bhak+|nautanki|shaitan|badmash|hero mat|shararat|tease)/.test(t)) {
    return { emotion: "playful", tier: "mini", cue: "bhak", intensity: 0.78 };
  }
  if (/(hmm\?|acha\?|sach mein\?|phir kya hua|kyun\?|batao na)/.test(t)) {
    return { emotion: "curious", tier: "micro", cue: "hmm", intensity: 0.56 };
  }
  if (/(koi baat nahi|aaram se|main hoon na|chinta mat|saath hoon|comfort|pyaar se)/.test(t)) {
    return { emotion: "comforting", tier: "mini", cue: "comfort", intensity: 0.66 };
  }
  if (/(aansu|dukhi|udaas|dushman|sad|dard|khamoshi|alvida|cry)/.test(t)) {
    return { emotion: "sad", tier: "mega", cue: "sad", intensity: 0.7 };
  }
  if (/(samay hoon|श्लोक|shloka|shayari|ghazal|kavita)/.test(t)) {
    return { emotion: "performing", tier: "mega", cue: "recite", intensity: 0.74 };
  }
  return { emotion: "idle", tier: "micro", intensity: 0.35 };
}

app.get("/api/avatar/assets", (_req, res) => {
  res.json(getAvatarAssetsInfo());
});

app.post("/api/avatar/upload-image", (req, res) => {
  const schema = z.object({
    dataUrl: z.string().min(32).max(9_000_000),
    filename: z.string().max(180).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid image upload payload (max 6 MB)." });
  }
  const match = parsed.data.dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    return res.status(400).json({ error: "Only PNG, JPEG, or WebP images are supported." });
  }
  const mime = match[1];
  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const buf = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  if (buf.length > 6 * 1024 * 1024) {
    return res.status(413).json({ error: "Portrait image exceeds 6 MB limit." });
  }
  if (!hasValidImageMagic(buf, mime)) {
    return res.status(400).json({ error: "Uploaded file header does not match its declared image type." });
  }
  ensureAvatarDir();
  for (const old of ["custom-portrait.png", "custom-portrait.jpg", "custom-portrait.webp"]) {
    const p = path.join(AVATAR_DIR, old);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  fs.writeFileSync(path.join(AVATAR_DIR, `custom-portrait.${ext}`), buf);
  return res.json(getAvatarAssetsInfo());
});

app.post("/api/avatar/upload-video", (req, res) => {
  const schema = z.object({
    dataUrl: z.string().min(32).max(36_000_000),
    filename: z.string().max(180).optional(),
    clipKey: z.enum(CLIP_KEYS).default("idle"),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid video upload payload (max 25 MB)." });
  }
  const match = parsed.data.dataUrl.match(/^data:(video\/(?:mp4|webm));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    return res.status(400).json({ error: "Only MP4 or WebM videos are supported." });
  }
  const mime = match[1];
  const ext = mime === "video/webm" ? "webm" : "mp4";
  const clipKey = parsed.data.clipKey;
  const buf = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  if (buf.length > 25 * 1024 * 1024) {
    return res.status(413).json({ error: "Video clip exceeds 25 MB limit." });
  }
  if (!hasValidVideoMagic(buf, mime)) {
    return res.status(400).json({ error: "Uploaded file header does not match its declared video type." });
  }
  ensureAvatarDir();
  for (const oldExt of ["mp4", "webm"]) {
    const p = path.join(AVATAR_DIR, `priyu-${clipKey}.${oldExt}`);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  fs.writeFileSync(path.join(AVATAR_DIR, `priyu-${clipKey}.${ext}`), buf);
  return res.json(getAvatarAssetsInfo());
});

app.post("/api/avatar/reset-assets", (_req, res) => {
  ensureAvatarDir();
  for (const file of ["custom-portrait.png", "custom-portrait.jpg", "custom-portrait.webp"]) {
    const p = path.join(AVATAR_DIR, file);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  for (const key of CLIP_KEYS) {
    for (const ext of ["mp4", "webm"]) {
      const p = path.join(AVATAR_DIR, `priyu-${key}.${ext}`);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  }
  return res.json(getAvatarAssetsInfo());
});

app.post("/api/avatar/generate-video", async (req, res) => {
  const schema = z.object({
    resolution: z.enum(["720p", "1080p"]).default("720p"),
    duration: z.enum(["8s", "10s"]).default("8s"),
    clipKey: z.enum(CLIP_KEYS).default("idle"),
    confirmedPaidGeneration: z.boolean(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !parsed.data.confirmedPaidGeneration) {
    return res.status(400).json({
      error: "Explicit confirmation of paid Gemini API video generation is required before proceeding.",
    });
  }
  if (!hasGeminiKey()) {
    return res.status(400).json({
      error: "GEMINI_API_KEY is not configured on the server.",
      requiresPaidKey: true,
    });
  }

  try {
    ensureAvatarDir();
    const clipKey = parsed.data.clipKey;
    const info = getAvatarAssetsInfo();
    const portraitName = info.portraitUrl.split("?")[0].split("/").pop() || DEFAULT_PORTRAIT_NAME;
    const portraitPath = path.join(AVATAR_DIR, portraitName);
    if (!fs.existsSync(portraitPath)) {
      return res.status(404).json({ error: "Active reference portrait not found on disk." });
    }
    const imgBytes = fs.readFileSync(portraitPath);
    const mimeType = portraitName.endsWith(".png")
      ? "image/png"
      : portraitName.endsWith(".webp")
        ? "image/webp"
        : "image/jpeg";

    const clipPrompt =
      `Create a seamless, photorealistic, subtle living-portrait video clip (${clipKey}) from this exact reference photograph of Priyu. ` +
      "Keep the exact same face, skin tone, small black bindi, dark brown almond eyes, centrally parted black hair with thick side braid, " +
      "magenta-purple embroidered silk saree with antique-gold border, gold jhumka earrings, gold necklace, and soft deep-green garden bokeh background. " +
      `Animate ${CLIP_PROMPTS[clipKey]}. ` +
      "Do not exaggerate gestures, do not zoom the camera, do not alter identity, no text or watermarks, and keep smooth lighting and frame continuity.";

    const interaction = await mediaBetaAi.interactions.create(
      {
        model: "gemini-omni-1.2-flash",
        input: [
          { type: "image", data: imgBytes.toString("base64"), mime_type: mimeType },
          { type: "text", text: clipPrompt },
        ],
        response_format: {
          type: "video",
          aspect_ratio: "9:16",
          duration: parsed.data.duration,
          resolution: parsed.data.resolution,
        },
        store: false,
      } as any,
      { timeout: 300_000 } as any
    );

    const outVideo = (interaction as any)?.output_video;
    if (!outVideo?.data) {
      throw new Error("gemini-omni-1.2-flash returned no video payload.");
    }

    const vidBuf = Buffer.from(outVideo.data, "base64");
    const vidExt = (outVideo.mime_type || "").includes("webm") ? "webm" : "mp4";
    for (const oldExt of ["mp4", "webm"]) {
      const p = path.join(AVATAR_DIR, `priyu-${clipKey}.${oldExt}`);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    fs.writeFileSync(path.join(AVATAR_DIR, `priyu-${clipKey}.${vidExt}`), vidBuf);

    return res.json({
      ...getAvatarAssetsInfo(),
      clipKey,
      modelUsed: "gemini-omni-1.2-flash",
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const info = classifyGeminiError(err);
    recordServiceError("/api/avatar/generate-video", info.status, info.message);
    return res.status(info.status).json({
      error: info.message,
      code: info.code,
      requiresPaidKey: info.status === 403 || info.status === 429 || info.status === 404,
    });
  }
});

// ------------------------------------------------------------------
// VOICE DISCOVERY & REAL AUDIO PREVIEW
// ------------------------------------------------------------------
const CORE_PRIORITY_VOICE_IDS = new Set([
  "achernar",
  "zephyr",
  "aoede",
  "kore",
  "leda",
  "callirrhoe",
  "autonoe",
  "despina",
  "vindemiatrix",
  "laomedeia",
  "erinome",
  "pulcherrima",
  "sulafat",
  "puck",
  "charon",
]);

app.get("/api/voices", async (_req, res) => {
  if (cachedVoices && Date.now() - cachedVoices.fetchedAt < 1000 * 60 * 30) {
    return res.json({
      source: cachedVoices.source,
      fetchedAt: new Date(cachedVoices.fetchedAt).toISOString(),
      voices: cachedVoices.voices,
      notice:
        cachedVoices.source === "live_api"
          ? "Live provider voices loaded from Gemini v1beta /voices."
          : "Using documented Gemini TTS preset voices because the live voice catalog endpoint was unavailable.",
    });
  }

  try {
    if (!hasGeminiKey()) {
      throw new Error("GEMINI_API_KEY missing");
    }

    const collected: any[] = [];
    let pageToken: string | undefined = undefined;
    for (let page = 0; page < 4; page++) {
      const resp: any = await liveAi.voices.list({
        type: ["prebuilt"],
        page_size: 100,
        ...(pageToken ? { page_token: pageToken } : {}),
      });
      if (Array.isArray(resp?.voices)) collected.push(...resp.voices);
      pageToken = resp?.next_page_token;
      if (!pageToken || collected.length >= 300) break;
    }

    if (collected.length > 0) {
      const mapped: VoiceRecord[] = collected.map((v: any, idx: number) => ({
        id: String(v.id),
        display_name: String(v.display_name || v.id),
        description: String(v.description || ""),
        gender: String(v.gender || "unknown"),
        language_code: String(v.language_code || "multilingual"),
        accent: String(v.accent || "Neutral"),
        pitch: String(v.pitch || "medium"),
        source: "live_api",
        profileKey: assignProfileKey(v, idx),
      }));

      // Deduplicate by id
      const dedupMap = new Map<string, VoiceRecord>();
      for (const v of mapped) {
        if (!dedupMap.has(v.id)) dedupMap.set(v.id, v);
      }
      const unique = Array.from(dedupMap.values());

      // Prioritize: Core female presets (incl. Achernar) -> hi-IN/en-IN female -> assistant-7 -> other female -> rest
      const rankVoice = (v: VoiceRecord): number => {
        const idL = v.id.toLowerCase();
        const langL = v.language_code.toLowerCase();
        const isFem = v.gender.toLowerCase() === "female";
        if (CORE_PRIORITY_VOICE_IDS.has(idL) && isFem) return 0;
        if (idL.includes("assistant-7")) return 1;
        if (isFem && (langL.includes("hi-in") || langL.includes("en-in"))) return 2;
        if (isFem) return 3;
        if (CORE_PRIORITY_VOICE_IDS.has(idL)) return 4;
        return 5;
      };

      unique.sort((a, b) => rankVoice(a) - rankVoice(b) || a.display_name.localeCompare(b.display_name));

      cachedVoices = { fetchedAt: Date.now(), source: "live_api", voices: unique.slice(0, 120) };
      return res.json({
        source: "live_api",
        fetchedAt: new Date(cachedVoices.fetchedAt).toISOString(),
        voices: cachedVoices.voices,
        notice: "Live provider voices loaded from Gemini v1beta /voices.",
      });
    }
    throw new Error("Empty voice list returned by provider.");
  } catch (err) {
    const fallback: VoiceRecord[] = DOCUMENTED_PRESET_VOICES.map((v, idx) => ({
      ...v,
      source: "documented_preset",
      profileKey: assignProfileKey(v, idx),
    }));
    const msg = err instanceof Error ? err.message : String(err);
    recordServiceError("/api/voices", 502, msg);
    return res.json({
      source: "documented_preset",
      fetchedAt: new Date().toISOString(),
      voices: fallback,
      notice: `Live catalog unavailable (${msg}). Showing documented Gemini TTS preset voices.`,
    });
  }
});

app.post("/api/voice/preview", async (req, res) => {
  const schema = z.object({
    voiceId: z.string().min(1).max(120),
    text: z.string().min(1).max(1000),
    model: z.enum(["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"]).default("gemini-3.8-flash-tts"),
    styleOverride: z.string().max(300).optional(),
    preferences: PreferencesSchema.default(DEFAULT_PREFS_SERVER),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid voice preview parameters." });
  }

  try {
    const styleDirective = buildSpeechStyleDirective(
      parsed.data.preferences as ExpressivePreferences,
      parsed.data.styleOverride
    );
    const result = await synthesizeSpeechWav({
      text: parsed.data.text,
      voiceId: parsed.data.voiceId,
      model: parsed.data.model,
      styleDirective,
      languageCode:
        parsed.data.preferences.language === "indian-english" ? "en-IN" : "hi-IN",
    });

    return res.json({
      audioBase64: result.data,
      mimeType: result.mimeType,
      modelUsed: result.modelUsed,
      voiceUsed: result.voiceUsed,
      styleDirective,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const info = classifyGeminiError(err);
    recordServiceError("/api/voice/preview", info.status, info.message);
    return res.status(info.status).json({ error: info.message, code: info.code });
  }
});

// Helper: extract an explicit or bare verification code attempt BEFORE calling the LLM
function extractVerificationAttempt(
  rawMessage: string,
  lastAssistantText: string
): string | null {
  const trimmed = rawMessage.trim();
  // Explicit verification phrasing
  const explicitMatch = trimmed.match(
    /(?:secret\s*code|verification\s*code|passcode|access\s*code|pin|code)\s*(?:is|hai|:|=)?\s*([a-zA-Z0-9!@#$%^&*._-]{3,64})\b/i
  );
  if (explicitMatch?.[1]) {
    return explicitMatch[1];
  }
  // Bare 4-8 digit numeric code (never forward to Gemini!)
  if (/^\d{4,8}$/.test(trimmed)) {
    return trimmed;
  }
  // Single short token right after Priyu specifically asked for a code
  const askedForCode = /(secret\s*code|verification|passcode|verify)/i.test(lastAssistantText);
  if (askedForCode && /^[a-zA-Z0-9!@#$%^&*._-]{4,32}$/.test(trimmed) && !/^(haan|nahi|hello|hi|stop|bas|chup|sorry|okay|accha|priyu)$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

const OWNER_VERIFIED_REPLIES = [
  "Hawww! Aap hi hain! Ji Boss! Ab boliye na, kya karna hai?",
  "Acchaaa! Verification bhi ho gaya. Ab boliye, Samay Ji!",
  "Hehehe! Ji Boss, ab pehchan gayi!",
  "Arey baba! Aap hi hain. Pehle se bata dete na!",
  "Okay Sir! Ab aapke authorized instructions follow karungi.",
  "Analyzer Ji! Ab bataiye, kya shararat karni hai?",
];

const OWNER_REJECTED_REPLIES = [
  "Accha ji! Boss banne chale the? Verification toh hua nahi!",
  "Hehehe! Priyanshu Ji bolne se hi owner nahi ban jaate.",
  "Nahi ji, ye match nahi hua. Private information abhi nahi bataungi.",
];

// ------------------------------------------------------------------
// AUTONOMOUS CONVERSATION ENGINE (WITH TOOLS, 3-TIER ACCESS & SEARCH GROUNDING)
// ------------------------------------------------------------------
app.post("/api/chat", async (req, res) => {
  const parsed = ChatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid conversation payload." });
  }

  const session = verifySessionToken(req.headers.authorization);
  const isOwner = session?.role === "owner";
  const isTrustedMember = session?.role === "trusted_member";
  const {
    message,
    history,
    speakerName,
    voiceId,
    voiceName,
    ttsModel,
    preferences,
    withSpeech,
    locationLabel,
    timezone = "Asia/Kolkata",
    recognizedIdentity: clientRecognized,
  } = parsed.data;
  const timeCtx = getTimeContext(timezone);

  const historyTexts = history.map((h) => h.text);
  const recognizedIdentity: RecognizedIdentity = detectRecognizedIdentity(
    message,
    historyTexts,
    (clientRecognized as RecognizedIdentity) ?? null,
    speakerName
  );
  const lastAssistantText =
    [...history].reverse().find((h) => h.role === "assistant")?.text || "";

  // PRE-LLM VERIFICATION INTERCEPT: never pass credentials to Gemini or store them in chat history!
  if (!isOwner) {
    const candidateCode = extractVerificationAttempt(message, lastAssistantText);
    if (candidateCode) {
      const ip = req.ip || req.socket.remoteAddress || "unknown";
      const isDadaAttempt = recognizedIdentity === "arunabha_dada" && !isTrustedMember;
      let replyText = "";
      let issuedSession: { token: string; role: "owner" | "trusted_member"; displayName: string; expiresAt: string } | null = null;
      let emotionDirective = "";

      if (isDadaAttempt) {
        const dadaRes = loginTrustedMember(candidateCode, ip);
        if (dadaRes.ok && dadaRes.token && dadaRes.expiresAt) {
          replyText = "Dadaaa! Nomoshkar! Verification ho gaya hai. Boliye Arunabha Dada, kya baat karni hai?";
          issuedSession = {
            token: dadaRes.token,
            role: "trusted_member",
            displayName: dadaRes.displayName || "Arunabha Dada",
            expiresAt: dadaRes.expiresAt,
          };
          emotionDirective = "warm respectful cheerful excitement with gentle Indian charm";
        } else {
          replyText = dadaRes.rateLimited
            ? dadaRes.error || "Bahut zyada galat koshish ho gayi Dada, thodi der baad try kijiyega."
            : "Arre Dada, ye code match nahi hua. Private info abhi nahi bataungi na.";
          emotionDirective = "polite playful gentle refusal, calm respectful tone";
        }
      } else {
        const ownerRes = loginOwner(candidateCode, ip);
        if (ownerRes.ok && ownerRes.token && ownerRes.expiresAt) {
          replyText = OWNER_VERIFIED_REPLIES[Math.floor(Math.random() * OWNER_VERIFIED_REPLIES.length)];
          issuedSession = {
            token: ownerRes.token,
            role: "owner",
            displayName: "Priyanshu Dwivedi",
            expiresAt: ownerRes.expiresAt,
          };
          emotionDirective =
            "sweetly excited warmly affectionate feminine delight, light shy giggle, bright smiling intonation, playful familiarity";
        } else if (ownerRes.rateLimited) {
          replyText = ownerRes.error || "Bahut zyada galat attempts ho gaye. Verification kuch der ke liye paused hai.";
          emotionDirective = "firm composed calm boundary, zero hints";
        } else if (ownerRes.status === 400) {
          replyText = "Abhi owner verification code set nahi hai. Pehle Settings > Owner & Privacy mein setup complete kijiye.";
          emotionDirective = "clear helpful calm tone";
        } else {
          replyText = OWNER_REJECTED_REPLIES[Math.floor(Math.random() * OWNER_REJECTED_REPLIES.length)];
          emotionDirective = "playful cheeky teasing confidence with amused smile, zero hints";
        }
      }

      let speech: { audioBase64: string; mimeType: string; voiceUsed: string; modelUsed: string } | null = null;
      let speechError: string | null = null;
      if (withSpeech && replyText) {
        try {
          const styleDirective = buildSpeechStyleDirective(
            preferences as ExpressivePreferences,
            emotionDirective
          );
          const tts = await synthesizeSpeechWav({
            text: replyText,
            voiceId,
            model: ttsModel,
            styleDirective,
            languageCode: preferences.language === "indian-english" ? "en-IN" : "hi-IN",
          });
          speech = {
            audioBase64: tts.data,
            mimeType: tts.mimeType,
            voiceUsed: tts.voiceUsed,
            modelUsed: tts.modelUsed,
          };
        } catch (ttsErr) {
          const ttsInfo = classifyGeminiError(ttsErr);
          speechError = ttsInfo.message;
          recordServiceError("/api/chat:verify_tts", ttsInfo.status, ttsInfo.message);
        }
      }

      return res.json({
        reply: replyText,
        sources: [],
        actions: [],
        speech,
        speechError,
        isOwner: issuedSession?.role === "owner" || isOwner,
        role: issuedSession?.role ?? (isTrustedMember ? "trusted_member" : "guest"),
        recognizedIdentity: issuedSession?.role === "owner" ? "owner_alias" : recognizedIdentity,
        issuedSession,
        expression: inferServerExpression(replyText),
        maskedUserText: "•••• (verification code submitted)",
        modelUsed: "auth-verifier",
        timestamp: new Date().toISOString(),
      });
    }
  }

  try {
    const systemInstruction = buildPriyuSystemInstruction({
      isOwner,
      isTrustedMember,
      recognizedIdentity,
      speakerName,
      preferences: preferences as ExpressivePreferences,
      currentVoiceName: voiceName || voiceId,
      locationLabel,
      timezone,
      latestMessage: message,
      historyTexts,
    });

    const formattedHistory = history
      .slice(-14)
      .map((turn) => ({
        type: turn.role === "user" ? ("user_input" as const) : ("model_output" as const),
        content: [{ type: "text" as const, text: turn.text }],
      }));

    const initialInput =
      formattedHistory.length > 0
        ? [...formattedHistory, { type: "user_input" as const, content: [{ type: "text" as const, text: message }] }]
        : message;

    const executedActions: Array<{ name: string; args: Record<string, unknown> }> = [];
    let currentInteraction = await ai.interactions.create({
      model: "gemini-helium",
      input: initialInput as any,
      system_instruction: systemInstruction,
      tools: PRIYU_TOOLS as any,
      store: false,
    });

    // Execute up to 2 rounds of validated client-delegated tool continuations
    let turns = 0;
    let accumulatedSteps: any[] = [...(currentInteraction.steps ?? [])];
    while (turns < 2) {
      const pendingCalls = (currentInteraction.steps ?? []).filter(
        (step: any) => step?.type === "function_call"
      );
      if (pendingCalls.length === 0) break;

      const resultSteps = await Promise.all(
        pendingCalls.map(async (call: any) => {
          const args = (call.arguments && typeof call.arguments === "object" ? call.arguments : {}) as Record<
            string,
            unknown
          >;

          // Server-side tool: Astitva 26-member directory lookup
          if (call.name === "lookup_astitva_directory") {
            const mode = String(args.mode || "all").toLowerCase();
            const q = String(args.query || "").trim();
            let results: AstitvaMemberRecord[] = [];
            if (mode === "member" && q) results = getAstitvaMember(q);
            else if (mode === "location" && q) results = searchMembersByLocation(q);
            else if (mode === "role" && q) results = searchMembersByRole(q);
            else results = listAstitvaMembers();

            return {
              type: "function_result" as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({
                count: results.length,
                members: results.map((m) => ({
                  displayName: m.displayName,
                  preferredAddress: m.preferredAddress,
                  aliases: m.aliases,
                  summary: formatMemberReference(m),
                  ...(m.voiceSimilarityNote ? { voiceSimilarityNote: m.voiceSimilarityNote } : {}),
                  ...(m.greetingHint ? { greetingHint: m.greetingHint } : {}),
                })),
              }),
            };
          }

          // Server-side tool: Real Open-Meteo weather
          if (call.name === "get_weather") {
            const loc = String(args.location || locationLabel || "").trim();
            if (!loc) {
              return {
                type: "function_result" as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({ status: "needs_location", message: "No city specified yet." }),
              };
            }
            try {
              const report = await fetchRealWeather(loc, timezone);
              executedActions.push({ name: "get_weather", args: { location: report.location, report } });
              return {
                type: "function_result" as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify(report),
              };
            } catch (wErr) {
              return {
                type: "function_result" as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({
                  status: "error",
                  error: wErr instanceof Error ? wErr.message : "Weather lookup failed.",
                }),
              };
            }
          }

          // Server-side tool: Real YouTube search proxy
          if (call.name === "search_youtube") {
            const q = String(args.query || "").trim();
            if (!q) {
              return {
                type: "function_result" as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({ status: "error", error: "Missing search query." }),
              };
            }
            try {
              const yt = await searchRealYouTube(q);
              executedActions.push({ name: "search_youtube", args: yt as unknown as Record<string, unknown> });
              return {
                type: "function_result" as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify(yt),
              };
            } catch (ytErr) {
              const fallback = {
                configured: Boolean(getYouTubeApiKey()),
                query: q,
                videos: [],
                youtubeSearchUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
                error: ytErr instanceof Error ? ytErr.message : "YouTube search failed.",
              };
              executedActions.push({ name: "search_youtube", args: fallback });
              return {
                type: "function_result" as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify(fallback),
              };
            }
          }

          if (call.name === "open_external_url") {
            const rawUrl = String(args.url || "");
            if (!isSafeHttpUrl(rawUrl)) {
              return {
                type: "function_result" as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({ status: "rejected", reason: "Only http/https URLs are permitted." }),
              };
            }
          }

          if (call.name === "control_youtube_player" && args.action === "play") {
            const vid = String(args.videoId || "");
            if (!/^[a-zA-Z0-9_-]{11}$/.test(vid)) {
              return {
                type: "function_result" as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({ status: "rejected", reason: "A valid 11-character YouTube videoId is required." }),
              };
            }
          }

          executedActions.push({ name: call.name, args });
          return {
            type: "function_result" as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify({ status: "queued_for_client", executed: call.name, args }),
          };
        })
      );

      const baseInput = Array.isArray(initialInput)
        ? initialInput
        : [{ type: "user_input" as const, content: [{ type: "text" as const, text: message }] }];

      currentInteraction = await ai.interactions.create({
        model: "gemini-helium",
        input: [...baseInput, ...accumulatedSteps, ...resultSteps] as any,
        system_instruction: systemInstruction,
        tools: PRIYU_TOOLS as any,
        store: false,
      });
      accumulatedSteps = [...accumulatedSteps, ...resultSteps, ...(currentInteraction.steps ?? [])];
      turns += 1;
    }

    const replyText =
      currentInteraction.output_text?.trim() ||
      (executedActions.length > 0 ? "Haan ji, kar rahi hoon." : "Hmm... kuch samajh nahi aaya, ek baar phir bolna.");

    const sources = extractUrlCitations({ steps: accumulatedSteps });

    // Optional real TTS synthesis with the exact selected voice
    let speech: { audioBase64: string; mimeType: string; voiceUsed: string; modelUsed: string } | null = null;
    let speechError: string | null = null;

    if (withSpeech && replyText) {
      const stopRequested = executedActions.some(
        (a) => a.name === "voice_session_action" && (a.args.action === "stop_speaking" || a.args.action === "stop_listening")
      );
      if (!stopRequested) {
        try {
          const contextualEmotion = inferContextualEmotionStyle(message, history, {
            isOwnerAuthenticated: isOwner,
            recognizedIdentity,
            timePeriod: timeCtx.period,
          });
          const styleDirective = buildSpeechStyleDirective(
            preferences as ExpressivePreferences,
            contextualEmotion || undefined
          );
          const tts = await synthesizeSpeechWav({
            text: replyText.slice(0, 900),
            voiceId,
            model: ttsModel,
            styleDirective,
            languageCode: preferences.language === "indian-english" ? "en-IN" : "hi-IN",
          });
          speech = {
            audioBase64: tts.data,
            mimeType: tts.mimeType,
            voiceUsed: tts.voiceUsed,
            modelUsed: tts.modelUsed,
          };
        } catch (ttsErr) {
          const ttsInfo = classifyGeminiError(ttsErr);
          speechError = ttsInfo.message;
          recordServiceError("/api/chat:tts", ttsInfo.status, ttsInfo.message);
        }
      }
    }

    return res.json({
      reply: replyText,
      sources,
      actions: executedActions,
      speech,
      speechError,
      isOwner,
      role: session ? session.role : "guest",
      recognizedIdentity,
      expression: inferServerExpression(replyText),
      modelUsed: "gemini-helium",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    const info = classifyGeminiError(err);
    recordServiceError("/api/chat", info.status, info.message);
    return res.status(info.status).json({ error: info.message, code: info.code });
  }
});

// ------------------------------------------------------------------
// AUDIO TRANSCRIPTION (gemini-3.5-transcribe)
// ------------------------------------------------------------------
app.post("/api/transcribe", async (req, res) => {
  const schema = z.object({
    audioBase64: z.string().min(16),
    mimeType: z.string().min(3).max(80).default("audio/webm"),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid audio transcription payload." });
  }

  try {
    const interaction = await audioAi.interactions.create({
      model: "gemini-3.5-transcribe",
      input: [
        {
          type: "audio",
          data: parsed.data.audioBase64,
          mime_type: parsed.data.mimeType,
        },
        {
          type: "text",
          text: "Transcribe this audio accurately. It may contain Hindi (Devanagari or Hinglish) and Indian English.",
        },
      ],
      store: false,
    } as any);

    return res.json({
      text: interaction.output_text?.trim() || "",
      modelUsed: "gemini-3.5-transcribe",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    const info = classifyGeminiError(err);
    recordServiceError("/api/transcribe", info.status, info.message);
    return res.status(info.status).json({ error: info.message, code: info.code });
  }
});

// ------------------------------------------------------------------
// LIVE GOOGLE SEARCH GROUNDING
// ------------------------------------------------------------------
app.post("/api/search", async (req, res) => {
  const schema = z.object({
    query: z.string().min(1).max(600),
    mode: z.enum(["standard", "price_compare", "verify", "hindi_explain"]).default("standard"),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Enter a valid search query." });
  }

  const { query, mode } = parsed.data;
  const promptMap: Record<typeof mode, string> = {
    standard: `Search the web for current, verified facts about: "${query}". Provide a clear, concise summary grounded strictly in returned sources. Include dates and numbers where verified. Do not invent links, prices, or unavailable specs.`,
    price_compare: `Search current live retail listings and prices for: "${query}" (prefer India INR ₹ if applicable, otherwise clearly state currency). Separate exact product variants, list seller name, current listed price vs MRP/EMI when visible, and availability status strictly from verified search results.`,
    verify: `Cross-check and verify the accuracy of the following claim or topic across multiple reputable public sources: "${query}". Clearly state what sources confirm, what is disputed, and what remains unverified.`,
    hindi_explain: `Search live verified information about "${query}" and explain the main takeaways in natural, clear conversational Hindi/Hinglish (easy to read aloud).`,
  };

  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      input: promptMap[mode],
      tools: [{ type: "google_search" }],
      store: false,
    });

    const sources = extractUrlCitations(interaction);
    return res.json({
      query,
      mode,
      answer: interaction.output_text?.trim() || "No grounded summary returned for this query.",
      sources,
      googleSearchUrl: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
      retrievedAt: new Date().toISOString(),
      modelUsed: "gemini-helium",
    });
  } catch (err) {
    const info = classifyGeminiError(err);
    recordServiceError("/api/search", info.status, info.message);
    return res.status(info.status).json({ error: info.message, code: info.code });
  }
});

// ------------------------------------------------------------------
// GOOGLE MAPS GROUNDING & LOCATION SEARCH
// ------------------------------------------------------------------
app.post("/api/maps/search", async (req, res) => {
  const schema = z.object({
    query: z.string().min(1).max(400),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    locationLabel: z.string().max(200).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Enter a valid location or place query." });
  }

  const { query, latitude, longitude, locationLabel } = parsed.data;
  const mapsTool: any = { type: "google_maps" };
  if (typeof latitude === "number" && typeof longitude === "number") {
    mapsTool.latitude = latitude;
    mapsTool.longitude = longitude;
  }

  try {
    const prompt = locationLabel
      ? `Query: "${query}". User reference location: ${locationLabel}. Return real places, addresses, distance or route context strictly from Google Maps data.`
      : query;

    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      input: prompt,
      tools: [mapsTool],
      store: false,
    });

    const places = extractMapPlaces(interaction);
    return res.json({
      query,
      answer: interaction.output_text?.trim() || "No matching place results returned.",
      places,
      googleMapsUrl:
        typeof latitude === "number" && typeof longitude === "number"
          ? `https://www.google.com/maps/search/${encodeURIComponent(query)}/@${latitude},${longitude},14z`
          : `https://www.google.com/maps/search/${encodeURIComponent(query)}`,
      retrievedAt: new Date().toISOString(),
      modelUsed: "gemini-helium",
    });
  } catch (err) {
    const info = classifyGeminiError(err);
    recordServiceError("/api/maps/search", info.status, info.message);
    return res.status(info.status).json({ error: info.message, code: info.code });
  }
});

// ------------------------------------------------------------------
// AUTHORIZED PUBLIC TRACKING (WEATHER, FLIGHT, TRAIN, MARKET, SPORTS, PARCEL PORTAL)
// ------------------------------------------------------------------
app.post("/api/track", async (req, res) => {
  const schema = z.object({
    category: z.enum(["weather", "flight", "train", "market", "sports", "parcel"]),
    identifier: z.string().min(1).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Provide a valid tracking identifier." });
  }

  const { category, identifier } = parsed.data;
  const queryMap: Record<typeof category, string> = {
    weather: `Current live weather conditions, temperature, humidity, wind, and forecast today for ${identifier}. Include source and last reported time.`,
    flight: `Public live flight status for flight ${identifier} today (airline, departure/arrival airports, scheduled vs estimated times, status). State clearly if live telemetry is unavailable.`,
    train: `Current train running status or schedule for Indian Railways train ${identifier}. Note clearly if live delay requires NTES/official portal check.`,
    market: `Latest public market quote and recent movement for ${identifier} (price, currency, change, market timestamp).`,
    sports: `Latest live or recent match score and status for ${identifier}.`,
    parcel: `Identify the courier carrier for tracking reference "${identifier}" and give its official tracking portal URL. Note clearly that private shipment checkpoints require the carrier's official site or authorized API.`,
  };

  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      input: queryMap[category],
      tools: [{ type: "google_search" }],
      store: false,
    });

    const sources = extractUrlCitations(interaction);
    return res.json({
      category,
      identifier,
      statusText: interaction.output_text?.trim() || "No public status data returned.",
      sources,
      retrievedAt: new Date().toISOString(),
      disclaimer:
        category === "parcel" || category === "train" || category === "flight"
          ? "Retrieved from public web search grounding (periodic status snapshots, not continuous real-time GPS telemetry)."
          : "Grounded public web snapshot at retrieval time.",
    });
  } catch (err) {
    const info = classifyGeminiError(err);
    recordServiceError("/api/track", info.status, info.message);
    return res.status(info.status).json({ error: info.message, code: info.code });
  }
});

// ------------------------------------------------------------------
// SHAYARI / POETRY / SANSKRIT / "MAIN SAMAY HOON" RECITATION STUDIO
// ------------------------------------------------------------------
app.post("/api/recite", async (req, res) => {
  const schema = z.object({
    kind: z.enum(["shayari", "ghazal", "sanskrit", "dramatic", "main_samay_hoon"]),
    topicOrText: z.string().min(1).max(1500),
    composeNew: z.boolean().default(false),
    voiceId: z.string().min(1).max(120).default("Zephyr"),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid recitation request." });
  }

  const { kind, topicOrText, composeNew, voiceId } = parsed.data;

  try {
    let scriptText = topicOrText.trim();
    if (composeNew) {
      const composePrompts: Record<typeof kind, string> = {
        shayari: `Write an original, deeply expressive 4-line Hindi/Urdu shayari (Devanagari script) about: "${topicOrText}". Output ONLY the shayari lines, no titles or notes.`,
        ghazal: `Write an original 6-line ghazal-inspired Hindi/Urdu piece (Devanagari script) about: "${topicOrText}". Output ONLY the poetry lines.`,
        sanskrit: `Provide a well-known authentic Sanskrit shloka relevant to "${topicOrText}" with accurate Devanagari diacritics, followed on a new line by a short clear Hindi meaning.`,
        dramatic: `Write a short emotional Hindi/Hinglish dramatic monologue (4-6 lines) about: "${topicOrText}". Output ONLY spoken dialogue.`,
        main_samay_hoon: `Write an original commanding cinematic Hindi narration in the contemplative "Main Samay Hoon" style about: "${topicOrText}". Output ONLY the narration lines in Devanagari.`,
      };

      const comp = await ai.interactions.create({
        model: "gemini-helium",
        input: composePrompts[kind],
        store: false,
      });
      scriptText = comp.output_text?.trim() || scriptText;
    }

    const styleMap: Record<typeof kind, { style: string; voice: string }> = {
      shayari: {
        style: "Expressive soulful Hindi-Urdu poetry recitation, soft emotional pauses between lines, warm husky resonance, never reading punctuation aloud",
        voice: voiceId,
      },
      ghazal: {
        style: "Velvety, intimate ghazal recitation with poetic cadence, delicate lingering pauses, nuanced emotional depth",
        voice: voiceId,
      },
      sanskrit: {
        style: "Reverent, luminous Sanskrit shloka chanting pronunciation with serene Krishna-inspired poise, accurate syllable rhythm, and respectful calm cadence",
        voice: voiceId,
      },
      dramatic: {
        style: "Graceful expressive dramatic acting delivery with authentic breathing, composed emotional depth, and crisp cinematic articulation",
        voice: voiceId,
      },
      main_samay_hoon: {
        style: "Commanding, ancient, deeply resonant contemplative cinematic narrator delivering philosophical Hindi prose in the timeless Samay tradition with deliberate grand pauses and composed authority",
        voice: "Charon",
      },
    };

    const chosen = styleMap[kind];
    const tts = await synthesizeSpeechWav({
      text: scriptText,
      voiceId: chosen.voice,
      model: "gemini-3.8-flash-tts",
      styleDirective: chosen.style,
      languageCode: "hi-IN",
    });

    return res.json({
      kind,
      text: scriptText,
      audioBase64: tts.data,
      mimeType: tts.mimeType,
      voiceUsed: tts.voiceUsed,
      modelUsed: tts.modelUsed,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const info = classifyGeminiError(err);
    recordServiceError("/api/recite", info.status, info.message);
    return res.status(info.status).json({ error: info.message, code: info.code });
  }
});

// ------------------------------------------------------------------
// ORIGINAL MUSIC & SINGING GENERATION (LYRIA 4)
// ------------------------------------------------------------------
app.post("/api/music/generate", async (req, res) => {
  const schema = z.object({
    prompt: z.string().min(4).max(1200),
    style: z
      .enum(["hindi_song", "humming", "romantic", "sad", "devotional", "ghazal", "classical", "acoustic", "cinematic"])
      .default("hindi_song"),
    durationHint: z.string().max(40).default("60-90 seconds"),
    vocals: z.enum(["female_solo", "unaccompanied_vocal", "instrumental"]).default("female_solo"),
    previousInteractionId: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Provide a valid music prompt (at least 4 characters)." });
  }

  const { prompt, style, durationHint, vocals, previousInteractionId } = parsed.data;

  try {
    const vocalDesc =
      vocals === "instrumental"
        ? "purely instrumental arrangement"
        : vocals === "unaccompanied_vocal"
          ? "expressive solo youthful adult Indian female vocal performance, unaccompanied a cappella with natural breath, meend, murki, gentle vibrato, and clear Hindi pronunciation"
          : "expressive youthful adult Indian female lead vocalist with natural breath control, melodic phrasing, subtle meend and murki ornaments, gentle vibrato, and clear Hindi pronunciation";

    const fullPrompt = previousInteractionId
      ? prompt
      : `Compose an original ${durationHint} ${style.replace("_", " ")} musical piece featuring ${vocalDesc}. Theme/direction: ${prompt}`;

    const interaction = await mediaBetaAi.interactions.create({
      model: "lyria-4",
      input: fullPrompt,
      ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
    } as any);

    const generatedAudio = interaction.output_audio;
    if (!generatedAudio?.data) {
      throw new Error(`Lyria 4 returned no audio (status: ${(interaction as any).status ?? "unknown"}).`);
    }

    const mimeType = generatedAudio.mime_type || "audio/mpeg";
    const buffer = Buffer.from(generatedAudio.data, "base64");
    const id = crypto.randomUUID();
    saveTrack({
      id,
      interactionId: interaction.id || "",
      mimeType,
      buffer,
      prompt,
      lyrics: interaction.output_text ?? "",
      createdAt: new Date().toISOString(),
    });

    return res.json({
      id,
      interactionId: interaction.id || "",
      audioUrl: `/api/music/audio/${id}`,
      mimeType,
      bytes: buffer.length,
      lyrics: interaction.output_text ?? "",
      prompt,
      style,
      modelUsed: "lyria-4",
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    const info = classifyGeminiError(err);
    recordServiceError("/api/music/generate", info.status, info.message);
    return res.status(info.status).json({
      error: info.message,
      code: info.code,
      requiresPaidKey: info.status === 403 || info.status === 429,
    });
  }
});

app.get("/api/music/audio/:id", (req, res) => {
  const track = musicTracks.get(req.params.id);
  if (!track) {
    return res.status(404).json({ error: "Track not found or expired." });
  }
  res.setHeader("Content-Type", track.mimeType);
  res.setHeader("Content-Length", String(track.buffer.length));
  res.setHeader("Accept-Ranges", "bytes");
  res.send(track.buffer);
});

// ------------------------------------------------------------------
// CREATE HTTP SERVER + GEMINI LIVE WEBSOCKET BRIDGE (/api/live)
// ------------------------------------------------------------------
const httpServer = http.createServer(app);
const wss = new WebSocketServer({ server: httpServer, path: "/api/live" });

wss.on("connection", async (clientWs: WebSocket, req) => {
  let session: any = null;
  let closed = false;

  const url = new URL(req.url || "/api/live", `http://${req.headers.host || "localhost"}`);
  const voiceName = url.searchParams.get("voice") || "Zephyr";
  const langParam = url.searchParams.get("lang") || "hinglish";
  const authToken = url.searchParams.get("token") || undefined;
  const liveSession = verifySessionToken(authToken ? `Bearer ${authToken}` : undefined);
  const isLiveOwner = liveSession?.role === "owner";
  const isLiveTrusted = liveSession?.role === "trusted_member";

  const safeSend = (payload: Record<string, unknown>) => {
    if (!closed && clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  if (!hasGeminiKey()) {
    safeSend({ type: "error", message: "GEMINI_API_KEY is not configured on the server." });
    clientWs.close();
    return;
  }

  try {
    const sysInstruction = buildPriyuSystemInstruction({
      isOwner: isLiveOwner,
      isTrustedMember: isLiveTrusted,
      recognizedIdentity: isLiveOwner ? "owner_alias" : isLiveTrusted ? "arunabha_dada" : null,
      speakerName: isLiveOwner ? "Priyanshu" : isLiveTrusted ? "Arunabha Dada" : null,
      preferences: {
        language: (langParam === "hindi" || langParam === "indian-english" ? langParam : "hinglish") as
          | "hinglish"
          | "hindi"
          | "indian-english",
        playfulness: 72,
        cuteness: 78,
        softness: 70,
        warmth: 80,
        huskiness: 25,
        savageThreshold: 60,
        expressiveIntensity: 75,
        speakingSpeed: 1.0,
        pitchStyle: "natural sweet conversational resonance",
      },
      currentVoiceName: voiceName,
    });

    session = await liveAi.live.connect({
      model: "gemini-4-live",
      config: {
        responseModalities: [Modality.AUDIO],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName } },
        },
        systemInstruction: sysInstruction,
      },
      callbacks: {
        onmessage: (message: LiveServerMessage) => {
          const content = message.serverContent;
          if (content?.inputTranscription?.text) {
            safeSend({ type: "inputTranscript", text: content.inputTranscription.text });
          }
          if (content?.outputTranscription?.text) {
            safeSend({ type: "outputTranscript", text: content.outputTranscription.text });
          }
          for (const part of content?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              safeSend({ type: "audio", data: part.inlineData.data, mimeType: part.inlineData.mimeType || "audio/pcm;rate=24000" });
            }
          }
          if (content?.interrupted) {
            safeSend({ type: "interrupted" });
          }
          if (content?.turnComplete) {
            safeSend({ type: "turnComplete" });
          }
        },
        onerror: (err: any) => {
          const msg = err?.message || "Gemini Live stream error.";
          recordServiceError("/api/live", 502, msg);
          safeSend({ type: "error", message: msg });
        },
        onclose: () => {
          safeSend({ type: "closed" });
          if (!closed) {
            closed = true;
            clientWs.close();
          }
        },
      },
    });

    safeSend({ type: "ready", voice: voiceName, model: "gemini-4-live" });
  } catch (err) {
    const info = classifyGeminiError(err);
    recordServiceError("/api/live", info.status, info.message);
    safeSend({ type: "error", message: info.message });
    clientWs.close();
    return;
  }

  clientWs.on("message", (raw) => {
    if (!session || closed) return;
    try {
      const msg = JSON.parse(raw.toString()) as { type?: string; audio?: string; text?: string };
      if (msg.type === "audio" && typeof msg.audio === "string") {
        session.sendRealtimeInput({
          audio: { data: msg.audio, mimeType: "audio/pcm;rate=16000" },
        });
      } else if (msg.type === "text" && typeof msg.text === "string" && msg.text.trim()) {
        session.sendRealtimeInput({ text: msg.text.trim() });
      }
    } catch {
      // Ignore malformed client frame
    }
  });

  clientWs.on("close", () => {
    closed = true;
    try {
      session?.close?.();
    } catch {
      // Ignore close error
    }
  });
});

// ------------------------------------------------------------------
// VITE DEV MIDDLEWARE OR PRODUCTION STATIC DIST
// ------------------------------------------------------------------
async function startServer() {
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`PRIYU V16.0 server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
