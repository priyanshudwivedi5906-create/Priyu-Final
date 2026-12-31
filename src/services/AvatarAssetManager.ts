import type {
  AvatarAssetsInfo,
  AvatarVideoQuality,
  ExpressionClipKey,
} from "../types/priyu";
import { getOwnerToken } from "./api";

function headers(extra?: Record<string, string>): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json", ...(extra ?? {}) };
  const token = getOwnerToken();
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data as any)?.error || `Request failed (HTTP ${res.status})`);
    (err as any).status = res.status;
    (err as any).requiresPaidKey = (data as any)?.requiresPaidKey;
    throw err;
  }
  return data as T;
}

export const avatarAssetsApi = {
  async getAssets(): Promise<AvatarAssetsInfo> {
    const res = await fetch("/api/avatar/assets", { headers: headers() });
    return parseJson<AvatarAssetsInfo>(res);
  },

  async uploadImage(file: File): Promise<AvatarAssetsInfo> {
    const dataUrl = await fileToDataUrl(file);
    const res = await fetch("/api/avatar/upload-image", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ dataUrl, filename: file.name }),
    });
    return parseJson<AvatarAssetsInfo>(res);
  },

  async uploadVideo(file: File, clipKey: ExpressionClipKey = "idle"): Promise<AvatarAssetsInfo> {
    const dataUrl = await fileToDataUrl(file);
    const res = await fetch("/api/avatar/upload-video", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ dataUrl, filename: file.name, clipKey }),
    });
    return parseJson<AvatarAssetsInfo>(res);
  },

  async resetAssets(): Promise<AvatarAssetsInfo> {
    const res = await fetch("/api/avatar/reset-assets", {
      method: "POST",
      headers: headers(),
    });
    return parseJson<AvatarAssetsInfo>(res);
  },

  async generateIdleVideo(options: {
    resolution: AvatarVideoQuality;
    duration: "8s" | "10s";
    clipKey?: ExpressionClipKey;
    confirmedPaidGeneration: boolean;
  }): Promise<AvatarAssetsInfo & { modelUsed: string; generatedAt: string }> {
    const res = await fetch("/api/avatar/generate-video", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify(options),
    });
    return parseJson(res);
  },
};

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read selected file."));
    reader.readAsDataURL(file);
  });
}
