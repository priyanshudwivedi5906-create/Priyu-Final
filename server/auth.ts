import crypto from "crypto";
import fs from "fs";
import path from "path";

const AUTH_FILE = path.resolve(process.cwd(), ".priyu-auth.json");
const TRUSTED_FILE = path.resolve(process.cwd(), ".priyu-trusted.json");
const SESSION_TTL_MS = 1000 * 60 * 60 * 8; // 8 hours
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 1000 * 60 * 15; // 15 minutes

export type SessionRole = "owner" | "trusted_member" | "guest";

interface StoredAuth {
  salt: string;
  hash: string;
  claimedAt: string;
}

export interface TrustedMemberPermissions {
  allowPerformanceInfo: boolean;
  allowCreativeProjects: boolean;
  allowGeneralUpdates: boolean;
  authorizedNotes: string;
}

interface StoredTrustedProfile {
  memberId: "arunabha_dada";
  displayName: string;
  salt: string | null;
  hash: string | null;
  permissions: TrustedMemberPermissions;
  updatedAt: string;
}

export interface PublicTrustedProfile {
  memberId: "arunabha_dada";
  displayName: string;
  hasPasscode: boolean;
  permissions: TrustedMemberPermissions;
  updatedAt: string;
}

export interface SessionRecord {
  token: string;
  role: "owner" | "trusted_member";
  memberId?: "arunabha_dada";
  displayName: string;
  createdAt: number;
  expiresAt: number;
}

interface RateLimitRecord {
  failures: number;
  lockedUntil: number;
}

const DEFAULT_TRUSTED_PERMISSIONS: TrustedMemberPermissions = {
  allowPerformanceInfo: true,
  allowCreativeProjects: false,
  allowGeneralUpdates: false,
  authorizedNotes: "",
};

const sessions = new Map<string, SessionRecord>();
const rateLimits = new Map<string, RateLimitRecord>();

function readStoredAuth(): StoredAuth | null {
  try {
    if (!fs.existsSync(AUTH_FILE)) return null;
    const raw = fs.readFileSync(AUTH_FILE, "utf-8");
    const parsed = JSON.parse(raw) as Partial<StoredAuth>;
    if (parsed.salt && parsed.hash && parsed.claimedAt) {
      return {
        salt: parsed.salt,
        hash: parsed.hash,
        claimedAt: parsed.claimedAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function readStoredTrusted(): StoredTrustedProfile {
  try {
    if (fs.existsSync(TRUSTED_FILE)) {
      const raw = fs.readFileSync(TRUSTED_FILE, "utf-8");
      const parsed = JSON.parse(raw) as Partial<StoredTrustedProfile>;
      if (parsed && parsed.permissions) {
        return {
          memberId: "arunabha_dada",
          displayName: "Arunabha Dada",
          salt: typeof parsed.salt === "string" ? parsed.salt : null,
          hash: typeof parsed.hash === "string" ? parsed.hash : null,
          permissions: {
            allowPerformanceInfo: Boolean(parsed.permissions.allowPerformanceInfo),
            allowCreativeProjects: Boolean(parsed.permissions.allowCreativeProjects),
            allowGeneralUpdates: Boolean(parsed.permissions.allowGeneralUpdates),
            authorizedNotes:
              typeof parsed.permissions.authorizedNotes === "string"
                ? parsed.permissions.authorizedNotes.slice(0, 1000)
                : "",
          },
          updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date(0).toISOString(),
        };
      }
    }
  } catch {
    // Fall back to default unconfigured trusted profile
  }
  return {
    memberId: "arunabha_dada",
    displayName: "Arunabha Dada",
    salt: null,
    hash: null,
    permissions: { ...DEFAULT_TRUSTED_PERMISSIONS },
    updatedAt: new Date(0).toISOString(),
  };
}

function hashPasscode(passcode: string, salt: string): string {
  return crypto.scryptSync(passcode, salt, 64).toString("hex");
}

function getEnvPasscode(): string | null {
  const value = process.env.OWNER_ACCESS_CODE;
  if (value && value.trim().length > 0) {
    return value.trim();
  }
  return null;
}

export function isAuthConfigured(): { configured: boolean; requiresClaim: boolean; source: "env" | "claimed" | "none" } {
  if (getEnvPasscode()) {
    return { configured: true, requiresClaim: false, source: "env" };
  }
  if (readStoredAuth()) {
    return { configured: true, requiresClaim: false, source: "claimed" };
  }
  return { configured: false, requiresClaim: true, source: "none" };
}

export function getTrustedProfilePublic(): PublicTrustedProfile {
  const stored = readStoredTrusted();
  return {
    memberId: stored.memberId,
    displayName: stored.displayName,
    hasPasscode: Boolean(stored.salt && stored.hash),
    permissions: stored.permissions,
    updatedAt: stored.updatedAt,
  };
}

export function getTrustedAuthorizedInfo(): {
  displayName: string;
  items: Array<{ label: string; value: string }>;
} {
  const profile = readStoredTrusted();
  const items: Array<{ label: string; value: string }> = [];
  if (profile.permissions.allowPerformanceInfo) {
    items.push({
      label: "Performances (Owner-Authorized)",
      value:
        "Priyanshu Ji (Samay Ji / Analyzer Ji) performs Shri Krishna and 'Main Samay Hoon' narrations in Astitva, and enjoys singing, philosophical dialogues, and vocal craft.",
    });
  }
  if (profile.permissions.allowCreativeProjects) {
    items.push({
      label: "Creative Projects (Owner-Authorized)",
      value: "Authorized to discuss ongoing narration scripts, voice acting ideas, and audio engineering projects shared by Priyanshu Ji.",
    });
  }
  if (profile.permissions.allowGeneralUpdates) {
    items.push({
      label: "General Updates (Owner-Authorized)",
      value: "Authorized to receive general community updates that Priyanshu Ji chooses to share with Arunabha Dada.",
    });
  }
  if (profile.permissions.authorizedNotes.trim()) {
    items.push({
      label: "Message / Note from Priyanshu Ji",
      value: profile.permissions.authorizedNotes.trim(),
    });
  }
  return { displayName: profile.displayName, items };
}

export function updateTrustedProfile(options: {
  passcode?: string;
  clearPasscode?: boolean;
  permissions: TrustedMemberPermissions;
}): PublicTrustedProfile {
  const current = readStoredTrusted();
  let salt = current.salt;
  let hash = current.hash;

  if (options.clearPasscode) {
    salt = null;
    hash = null;
    // Revoke existing trusted sessions when passcode is removed
    for (const [tok, sess] of sessions.entries()) {
      if (sess.role === "trusted_member") sessions.delete(tok);
    }
  } else if (typeof options.passcode === "string" && options.passcode.trim().length > 0) {
    const clean = options.passcode.trim();
    salt = crypto.randomBytes(16).toString("hex");
    hash = hashPasscode(clean, salt);
    // Revoke prior trusted sessions on credential rotation
    for (const [tok, sess] of sessions.entries()) {
      if (sess.role === "trusted_member") sessions.delete(tok);
    }
  }

  const next: StoredTrustedProfile = {
    memberId: "arunabha_dada",
    displayName: "Arunabha Dada",
    salt,
    hash,
    permissions: {
      allowPerformanceInfo: Boolean(options.permissions.allowPerformanceInfo),
      allowCreativeProjects: Boolean(options.permissions.allowCreativeProjects),
      allowGeneralUpdates: Boolean(options.permissions.allowGeneralUpdates),
      authorizedNotes: options.permissions.authorizedNotes.trim().slice(0, 1000),
    },
    updatedAt: new Date().toISOString(),
  };

  fs.writeFileSync(TRUSTED_FILE, JSON.stringify(next, null, 2), { mode: 0o600 });
  return {
    memberId: next.memberId,
    displayName: next.displayName,
    hasPasscode: Boolean(next.salt && next.hash),
    permissions: next.permissions,
    updatedAt: next.updatedAt,
  };
}

function checkRateLimit(bucketKey: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = rateLimits.get(bucketKey);
  if (!entry) return { allowed: true, retryAfterSec: 0 };
  if (entry.lockedUntil > now) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordFailure(bucketKey: string): { lockedNow: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = rateLimits.get(bucketKey) ?? { failures: 0, lockedUntil: 0 };
  entry.failures += 1;
  if (entry.failures >= MAX_ATTEMPTS) {
    entry.lockedUntil = now + LOCKOUT_MS;
    entry.failures = 0;
    rateLimits.set(bucketKey, entry);
    return { lockedNow: true, retryAfterSec: Math.ceil(LOCKOUT_MS / 1000) };
  }
  rateLimits.set(bucketKey, entry);
  return { lockedNow: false, retryAfterSec: 0 };
}

function clearFailures(bucketKey: string): void {
  rateLimits.delete(bucketKey);
}

export function claimOwnerPasscode(passcode: string): { ok: boolean; error?: string; token?: string; expiresAt?: string } {
  const status = isAuthConfigured();
  if (!status.requiresClaim) {
    return { ok: false, error: "Owner passcode is already configured." };
  }
  const trimmed = passcode.trim();
  if (trimmed.length < 4 || trimmed.length > 64) {
    return { ok: false, error: "Passcode must be between 4 and 64 characters." };
  }

  const salt = crypto.randomBytes(16).toString("hex");
  const hash = hashPasscode(trimmed, salt);
  const record: StoredAuth = {
    salt,
    hash,
    claimedAt: new Date().toISOString(),
  };

  try {
    fs.writeFileSync(AUTH_FILE, JSON.stringify(record, null, 2), { mode: 0o600, flag: "wx" });
  } catch {
    return { ok: false, error: "Owner passcode was already claimed." };
  }

  const session = createSession("owner", "Priyanshu Dwivedi");
  return { ok: true, token: session.token, expiresAt: new Date(session.expiresAt).toISOString() };
}

export function loginOwner(
  passcode: string,
  ip: string
): { ok: boolean; error?: string; token?: string; expiresAt?: string; status?: number; rateLimited?: boolean } {
  const key = `owner:${ip}`;
  const limit = checkRateLimit(key);
  if (!limit.allowed) {
    return {
      ok: false,
      status: 429,
      rateLimited: true,
      error: `Too many incorrect attempts. Verification is paused for ${limit.retryAfterSec} seconds.`,
    };
  }

  const trimmed = passcode.trim();
  const envCode = getEnvPasscode();

  let valid = false;
  if (envCode) {
    const a = Buffer.from(trimmed);
    const b = Buffer.from(envCode);
    valid = a.length === b.length && crypto.timingSafeEqual(a, b);
  } else {
    const stored = readStoredAuth();
    if (!stored) {
      return {
        ok: false,
        status: 400,
        error: "No owner passcode configured yet. Set OWNER_ACCESS_CODE in Secrets or complete first-run owner setup in Settings.",
      };
    }
    const candidateHash = hashPasscode(trimmed, stored.salt);
    const a = Buffer.from(candidateHash, "hex");
    const b = Buffer.from(stored.hash, "hex");
    valid = a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  if (!valid) {
    const outcome = recordFailure(key);
    if (outcome.lockedNow) {
      return {
        ok: false,
        status: 429,
        rateLimited: true,
        error: `Too many incorrect attempts. Verification is paused for ${outcome.retryAfterSec} seconds.`,
      };
    }
    return { ok: false, status: 401, error: "Invalid verification code." };
  }

  clearFailures(key);
  const session = createSession("owner", "Priyanshu Dwivedi");
  return { ok: true, token: session.token, expiresAt: new Date(session.expiresAt).toISOString() };
}

export function loginTrustedMember(
  passcode: string,
  ip: string
): {
  ok: boolean;
  error?: string;
  token?: string;
  expiresAt?: string;
  status?: number;
  rateLimited?: boolean;
  displayName?: string;
} {
  const key = `trusted:${ip}`;
  const limit = checkRateLimit(key);
  if (!limit.allowed) {
    return {
      ok: false,
      status: 429,
      rateLimited: true,
      error: `Too many incorrect attempts. Try again in ${limit.retryAfterSec} seconds.`,
    };
  }

  const stored = readStoredTrusted();
  if (!stored.salt || !stored.hash) {
    return {
      ok: false,
      status: 400,
      error: "Arunabha Dada's verification passcode has not been configured by the owner yet.",
    };
  }

  const candidateHash = hashPasscode(passcode.trim(), stored.salt);
  const a = Buffer.from(candidateHash, "hex");
  const b = Buffer.from(stored.hash, "hex");
  const valid = a.length === b.length && crypto.timingSafeEqual(a, b);

  if (!valid) {
    const outcome = recordFailure(key);
    if (outcome.lockedNow) {
      return {
        ok: false,
        status: 429,
        rateLimited: true,
        error: `Too many incorrect attempts. Try again in ${outcome.retryAfterSec} seconds.`,
      };
    }
    return { ok: false, status: 401, error: "Invalid trusted-member verification code." };
  }

  clearFailures(key);
  const session = createSession("trusted_member", stored.displayName, "arunabha_dada");
  return {
    ok: true,
    token: session.token,
    displayName: session.displayName,
    expiresAt: new Date(session.expiresAt).toISOString(),
  };
}

function createSession(
  role: "owner" | "trusted_member",
  displayName: string,
  memberId?: "arunabha_dada"
): SessionRecord {
  const token = crypto.randomBytes(32).toString("base64url");
  const now = Date.now();
  const session: SessionRecord = {
    token,
    role,
    memberId,
    displayName,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
  sessions.set(token, session);
  return session;
}

export function verifySessionToken(authHeader: string | undefined): SessionRecord | null {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return session;
}

export function verifyOwnerToken(authHeader: string | undefined): SessionRecord | null {
  const session = verifySessionToken(authHeader);
  if (!session || session.role !== "owner") return null;
  return session;
}

export function verifyTrustedToken(authHeader: string | undefined): SessionRecord | null {
  const session = verifySessionToken(authHeader);
  if (!session || session.role !== "trusted_member") return null;
  return session;
}

export function revokeSessionToken(authHeader: string | undefined): void {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return;
  const token = authHeader.slice(7).trim();
  if (token) {
    sessions.delete(token);
  }
}

export function revokeOwnerToken(authHeader: string | undefined): void {
  revokeSessionToken(authHeader);
}
