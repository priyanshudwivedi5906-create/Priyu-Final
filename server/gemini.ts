import { GoogleGenAI } from "@google/genai";

const apiKey = process.env.GEMINI_API_KEY;

export function hasGeminiKey(): boolean {
  return Boolean(apiKey && apiKey.trim().length > 0 && apiKey !== "MY_GEMINI_API_KEY");
}

// Primary client for text, grounding, search, maps, and tool calling
export const ai = new GoogleGenAI({
  apiKey: apiKey || "",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Dedicated v1beta client for TTS (gemini-3.8-flash-tts / lite) and transcription (gemini-3.5-transcribe)
export const audioAi = new GoogleGenAI({
  apiKey: apiKey || "",
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Dedicated v1beta client for Gemini Live API and /voices listing
export const liveAi = new GoogleGenAI({
  apiKey: apiKey || "",
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Dedicated v1beta client for Lyria 4 music generation with extended timeout
export const mediaBetaAi = new GoogleGenAI({
  apiKey: apiKey || "",
  apiVersion: "v1beta",
  httpOptions: {
    timeout: 300_000,
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

export interface ServiceErrorRecord {
  timestamp: string;
  endpoint: string;
  status: number;
  message: string;
}

const recentErrors: ServiceErrorRecord[] = [];
const MAX_ERRORS = 25;

export function recordServiceError(endpoint: string, status: number, message: string): void {
  recentErrors.unshift({
    timestamp: new Date().toISOString(),
    endpoint,
    status,
    message: message.slice(0, 300),
  });
  if (recentErrors.length > MAX_ERRORS) {
    recentErrors.length = MAX_ERRORS;
  }
}

export function getRecentErrors(): ServiceErrorRecord[] {
  return [...recentErrors];
}

export function classifyGeminiError(err: unknown): { status: number; message: string; code: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (!hasGeminiKey()) {
    return {
      status: 503,
      code: "MISSING_API_KEY",
      message: "Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.",
    };
  }
  if (lower.includes("api_key_invalid") || lower.includes("permission_denied") || lower.includes("403")) {
    return {
      status: 403,
      code: "AUTH_ERROR",
      message: "API key rejected or lacks permission for this model. Check Settings > Secrets.",
    };
  }
  if (lower.includes("resource_exhausted") || lower.includes("quota") || lower.includes("429")) {
    return {
      status: 429,
      code: "QUOTA_EXCEEDED",
      message: "API quota exceeded or this model requires a billing-enabled paid API key in Settings > Secrets.",
    };
  }
  if (lower.includes("not_found") || lower.includes("404")) {
    return {
      status: 404,
      code: "MODEL_NOT_FOUND",
      message: `Requested model endpoint unavailable: ${raw}`,
    };
  }
  return {
    status: 500,
    code: "UPSTREAM_ERROR",
    message: raw || "Unexpected upstream service error.",
  };
}
