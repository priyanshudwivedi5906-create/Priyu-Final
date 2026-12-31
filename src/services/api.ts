import type {
  AstitvaKnowledgeFile,
  AstitvaMemberRecord,
  AuthStatus,
  AvatarExpressionHint,
  ExpressivePreferences,
  HealthReport,
  MapPlaceResult,
  MusicTrack,
  RecognizedIdentity,
  SourceCitation,
  TrustedMemberPermissions,
  TrustedMemberProfile,
  VoiceRecord,
  WeatherReport,
  YouTubeVideoItem,
} from "../types/priyu";

// In-memory owner bearer token ONLY (never stored in localStorage or sessionStorage)
let ownerToken: string | null = null;

export function setOwnerToken(token: string | null): void {
  ownerToken = token;
}

export function getOwnerToken(): string | null {
  return ownerToken;
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(extra ?? {}),
  };
  if (ownerToken) {
    headers.Authorization = `Bearer ${ownerToken}`;
  }
  return headers;
}

async function handleJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data as any)?.error || `Request failed (HTTP ${res.status})`);
    (err as any).status = res.status;
    (err as any).code = (data as any)?.code;
    (err as any).requiresPaidKey = (data as any)?.requiresPaidKey;
    throw err;
  }
  return data as T;
}

export const api = {
  async health(): Promise<HealthReport> {
    const res = await fetch("/api/health", { headers: authHeaders() });
    return handleJson<HealthReport>(res);
  },

  async authStatus(): Promise<AuthStatus> {
    const res = await fetch("/api/auth/status", { headers: authHeaders() });
    return handleJson<AuthStatus>(res);
  },

  async authClaim(passcode: string): Promise<{ ok: boolean; token: string; role: "owner"; expiresAt: string }> {
    const res = await fetch("/api/auth/claim", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ passcode }),
    });
    return handleJson(res);
  },

  async authLogin(passcode: string): Promise<{ ok: boolean; token: string; role: "owner"; displayName?: string; expiresAt: string }> {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ passcode }),
    });
    return handleJson(res);
  },

  async trustedLogin(passcode: string): Promise<{ ok: boolean; token: string; role: "trusted_member"; displayName: string; expiresAt: string }> {
    const res = await fetch("/api/auth/trusted/login", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ passcode }),
    });
    return handleJson(res);
  },

  async authLogout(): Promise<void> {
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: authHeaders(),
    }).catch(() => {});
    ownerToken = null;
  },

  async getOwnerTrusted(): Promise<{ profile: TrustedMemberProfile }> {
    const res = await fetch("/api/owner/trusted", { headers: authHeaders() });
    return handleJson(res);
  },

  async saveOwnerTrusted(payload: {
    passcode?: string;
    clearPasscode?: boolean;
    permissions: TrustedMemberPermissions;
  }): Promise<{ ok: boolean; profile: TrustedMemberProfile }> {
    const res = await fetch("/api/owner/trusted", {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    return handleJson(res);
  },

  async getTrustedInfo(): Promise<{ displayName: string; items: Array<{ label: string; value: string }> }> {
    const res = await fetch("/api/trusted/info", { headers: authHeaders() });
    return handleJson(res);
  },

  async searchDirectory(params?: {
    q?: string;
    location?: string;
    role?: string;
  }): Promise<{
    schemaVersion: string;
    community: AstitvaKnowledgeFile["community"];
    owner: AstitvaKnowledgeFile["owner"];
    totalCount: number;
    members: AstitvaMemberRecord[];
  }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.location) qs.set("location", params.location);
    if (params?.role) qs.set("role", params.role);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    const res = await fetch(`/api/directory${suffix}`, { headers: authHeaders() });
    return handleJson(res);
  },

  async ownerDirectory(): Promise<{
    owner: { name: string; aliases: string[]; preferredAddresses?: string[] };
    circle: Array<{ name: string; reference: string; preferredAddress: string; greetingHint?: string }>;
    knowledge?: AstitvaKnowledgeFile;
  }> {
    const res = await fetch("/api/owner/directory", { headers: authHeaders() });
    return handleJson(res);
  },

  async saveOwnerDirectory(
    circle: Array<{ name: string; reference: string; preferredAddress: string; greetingHint?: string }>
  ): Promise<{
    ok: boolean;
    circle: Array<{ name: string; reference: string; preferredAddress: string; greetingHint?: string }>;
    knowledge?: AstitvaKnowledgeFile;
  }> {
    const res = await fetch("/api/owner/directory", {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify({ circle }),
    });
    return handleJson(res);
  },

  async importOwnerKnowledge(knowledge: AstitvaKnowledgeFile): Promise<{
    ok: boolean;
    knowledge: AstitvaKnowledgeFile;
    circle: Array<{ name: string; reference: string; preferredAddress: string; greetingHint?: string }>;
  }> {
    const res = await fetch("/api/owner/directory", {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify({ knowledge }),
    });
    return handleJson(res);
  },

  async resetOwnerDirectory(): Promise<{
    ok: boolean;
    knowledge: AstitvaKnowledgeFile;
    circle: Array<{ name: string; reference: string; preferredAddress: string; greetingHint?: string }>;
  }> {
    const res = await fetch("/api/owner/directory/reset", {
      method: "POST",
      headers: authHeaders(),
    });
    return handleJson(res);
  },

  async getWeather(location: string, timezone?: string): Promise<WeatherReport> {
    const res = await fetch("/api/weather", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ location, ...(timezone ? { timezone } : {}) }),
    });
    return handleJson<WeatherReport>(res);
  },

  async searchYouTube(query: string): Promise<{
    configured: boolean;
    query: string;
    videos: YouTubeVideoItem[];
    youtubeSearchUrl: string;
    error?: string;
    retrievedAt: string;
  }> {
    const res = await fetch("/api/youtube/search", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ query }),
    });
    return handleJson(res);
  },

  async listVoices(): Promise<{
    source: "live_api" | "documented_preset";
    fetchedAt: string;
    voices: VoiceRecord[];
    notice: string;
  }> {
    const res = await fetch("/api/voices", { headers: authHeaders() });
    return handleJson(res);
  },

  async previewVoice(payload: {
    voiceId: string;
    text: string;
    model: "gemini-3.8-flash-tts" | "gemini-3.8-flash-lite-tts";
    styleOverride?: string;
    preferences: ExpressivePreferences;
  }): Promise<{
    audioBase64: string;
    mimeType: string;
    modelUsed: string;
    voiceUsed: string;
    styleDirective: string;
    generatedAt: string;
  }> {
    const res = await fetch("/api/voice/preview", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    return handleJson(res);
  },

  async chat(payload: {
    message: string;
    history: Array<{ role: "user" | "assistant"; text: string }>;
    speakerName?: string | null;
    voiceId: string;
    voiceName: string;
    ttsModel: "gemini-3.8-flash-tts" | "gemini-3.8-flash-lite-tts";
    preferences: ExpressivePreferences;
    withSpeech: boolean;
    locationLabel?: string | null;
    timezone?: string;
    recognizedIdentity?: RecognizedIdentity;
  }): Promise<{
    reply: string;
    sources: SourceCitation[];
    actions: Array<{ name: string; args: Record<string, unknown> }>;
    speech: { audioBase64: string; mimeType: string; voiceUsed: string; modelUsed: string } | null;
    speechError: string | null;
    isOwner: boolean;
    role?: "owner" | "trusted_member" | "guest";
    recognizedIdentity?: RecognizedIdentity;
    issuedSession?: { token: string; role: "owner" | "trusted_member"; displayName: string; expiresAt: string } | null;
    expression?: AvatarExpressionHint;
    maskedUserText?: string;
    modelUsed: string;
    timestamp: string;
  }> {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    return handleJson(res);
  },

  async search(query: string, mode: "standard" | "price_compare" | "verify" | "hindi_explain"): Promise<{
    query: string;
    mode: "standard" | "price_compare" | "verify" | "hindi_explain";
    answer: string;
    sources: SourceCitation[];
    googleSearchUrl: string;
    retrievedAt: string;
    modelUsed: string;
  }> {
    const res = await fetch("/api/search", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ query, mode }),
    });
    return handleJson(res);
  },

  async mapsSearch(payload: {
    query: string;
    latitude?: number;
    longitude?: number;
    locationLabel?: string;
  }): Promise<{
    query: string;
    answer: string;
    places: MapPlaceResult[];
    googleMapsUrl: string;
    retrievedAt: string;
    modelUsed: string;
  }> {
    const res = await fetch("/api/maps/search", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    return handleJson(res);
  },

  async track(
    category: "weather" | "flight" | "train" | "market" | "sports" | "parcel",
    identifier: string
  ): Promise<{
    category: string;
    identifier: string;
    statusText: string;
    sources: SourceCitation[];
    retrievedAt: string;
    disclaimer: string;
  }> {
    const res = await fetch("/api/track", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ category, identifier }),
    });
    return handleJson(res);
  },

  async recite(payload: {
    kind: "shayari" | "ghazal" | "sanskrit" | "dramatic" | "main_samay_hoon";
    topicOrText: string;
    composeNew: boolean;
    voiceId: string;
  }): Promise<{
    kind: string;
    text: string;
    audioBase64: string;
    mimeType: string;
    voiceUsed: string;
    modelUsed: string;
    generatedAt: string;
  }> {
    const res = await fetch("/api/recite", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    return handleJson(res);
  },

  async generateMusic(payload: {
    prompt: string;
    style:
      | "hindi_song"
      | "humming"
      | "romantic"
      | "sad"
      | "devotional"
      | "ghazal"
      | "classical"
      | "acoustic"
      | "cinematic";
    durationHint: string;
    vocals: "female_solo" | "unaccompanied_vocal" | "instrumental";
    previousInteractionId?: string;
  }): Promise<MusicTrack> {
    const res = await fetch("/api/music/generate", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    return handleJson<MusicTrack>(res);
  },
};
