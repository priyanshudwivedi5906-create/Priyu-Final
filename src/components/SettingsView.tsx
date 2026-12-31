import { useEffect, useState } from "react";
import {
  Activity,
  Bell,
  Download,
  Lock,
  LogOut,
  MapPin,
  Mic,
  Monitor,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  Volume2,
} from "lucide-react";
import { api, setOwnerToken } from "../services/api";
import { playWakeSignature } from "../services/wakeSound";
import { isSpeechRecognitionSupported } from "../services/wakeWord";
import { AvatarSettings } from "./AvatarSettings";
import type {
  AppSettings,
  AstitvaKnowledgeFile,
  AstitvaMemberRecord,
  AuthStatus,
  AvatarAssetsInfo,
  AvatarExpressionHint,
  HealthReport,
  SavedVoiceConfig,
  SettingsTab,
  TrustedMemberProfile,
  WakeSoundPreset,
} from "../types/priyu";

interface SettingsViewProps {
  initialTab: SettingsTab;
  settings: AppSettings;
  voiceConfig: SavedVoiceConfig;
  speakerName: string;
  authStatus: AuthStatus | null;
  avatarAssets: AvatarAssetsInfo | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onAssetsUpdated: (next: AvatarAssetsInfo) => void;
  onPreviewExpression: (hint: AvatarExpressionHint) => void;
  onSpeakerNameChange: (name: string) => void;
  onClearConversationHistory: () => void;
  onClearSearchHistory: () => void;
  onAuthChanged: () => Promise<void>;
  onOpenVoices: () => void;
}

const TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: "wake", label: "Wake & Audio" },
  { id: "appearance", label: "Appearance" },
  { id: "directory", label: "Astitva Directory" },
  { id: "accessibility", label: "Accessibility & Permissions" },
  { id: "security", label: "Owner & Privacy" },
  { id: "diagnostics", label: "Diagnostics" },
];

export function SettingsView({
  initialTab,
  settings,
  voiceConfig,
  speakerName,
  authStatus,
  avatarAssets,
  onUpdateSettings,
  onAssetsUpdated,
  onPreviewExpression,
  onSpeakerNameChange,
  onClearConversationHistory,
  onClearSearchHistory,
  onAuthChanged,
  onOpenVoices,
}: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab === "voice" || initialTab === "language" ? "wake" : initialTab);

  // Real browser permission states
  const [micPerm, setMicPerm] = useState<string>("unknown");
  const [locPerm, setLocPerm] = useState<string>("unknown");
  const [notifPerm, setNotifPerm] = useState<string>(
    typeof Notification !== "undefined" ? Notification.permission : "unsupported"
  );
  const [screenActive, setScreenActive] = useState(false);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [permMessage, setPermMessage] = useState<string | null>(null);

  // Auth form
  const [passcode, setPasscode] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMsg, setAuthMsg] = useState<string | null>(null);
  const [directory, setDirectory] = useState<{
    owner: { name: string; aliases: string[]; preferredAddresses?: string[] };
    circle: Array<{ name: string; reference: string; preferredAddress: string; greetingHint?: string }>;
  } | null>(null);
  const [dirDirty, setDirDirty] = useState(false);
  const [dirSaving, setDirSaving] = useState(false);
  const [newMember, setNewMember] = useState({
    name: "",
    preferredAddress: "",
    reference: "",
    greetingHint: "",
  });

  // Trusted member (Arunabha Dada) state
  const [trustedProfile, setTrustedProfile] = useState<TrustedMemberProfile | null>(null);
  const [trustedNewPasscode, setTrustedNewPasscode] = useState("");
  const [trustedSaving, setTrustedSaving] = useState(false);
  const [trustedLoginCode, setTrustedLoginCode] = useState("");
  const [trustedInfo, setTrustedInfo] = useState<{
    displayName: string;
    items: Array<{ label: string; value: string }>;
  } | null>(null);

  // Public searchable 26-member Astitva Directory state
  const [publicKb, setPublicKb] = useState<{
    community: AstitvaKnowledgeFile["community"];
    owner: AstitvaKnowledgeFile["owner"];
    totalCount: number;
    members: AstitvaMemberRecord[];
  } | null>(null);
  const [dirSearch, setDirSearch] = useState("");
  const [dirLocFilter, setDirLocFilter] = useState("");
  const [dirRoleFilter, setDirRoleFilter] = useState("");
  const [dirMsg, setDirMsg] = useState<string | null>(null);
  const [dirErr, setDirErr] = useState<string | null>(null);

  // Diagnostics
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [healthErr, setHealthErr] = useState<string | null>(null);

  const wakeSupported = isSpeechRecognitionSupported();

  const refreshPermissions = async () => {
    try {
      if (navigator.permissions?.query) {
        const m = await navigator.permissions.query({ name: "microphone" as PermissionName });
        setMicPerm(m.state);
        const l = await navigator.permissions.query({ name: "geolocation" as PermissionName });
        setLocPerm(l.state);
      }
    } catch {
      // Browser does not support querying all permission names
    }
    if (typeof Notification !== "undefined") {
      setNotifPerm(Notification.permission);
    }
    try {
      const devices = await navigator.mediaDevices?.enumerateDevices?.();
      if (devices) {
        setAudioInputs(devices.filter((d) => d.kind === "audioinput"));
        setAudioOutputs(devices.filter((d) => d.kind === "audiooutput"));
      }
    } catch {
      // ignore
    }
  };

  const loadPublicDirectory = async (q?: string, loc?: string, role?: string) => {
    setDirErr(null);
    try {
      const data = await api.searchDirectory({
        q: (q ?? dirSearch).trim() || undefined,
        location: (loc ?? dirLocFilter).trim() || undefined,
        role: (role ?? dirRoleFilter).trim() || undefined,
      });
      setPublicKb(data);
    } catch (err) {
      setDirErr(err instanceof Error ? err.message : "Could not load directory.");
    }
  };

  useEffect(() => {
    if (tab === "accessibility") {
      refreshPermissions();
    } else if (tab === "diagnostics") {
      loadHealth();
    } else if (tab === "directory") {
      loadPublicDirectory();
    } else if (tab === "security") {
      if (authStatus?.authenticated) {
        api
          .ownerDirectory()
          .then(setDirectory)
          .catch(() => setDirectory(null));
        api
          .getOwnerTrusted()
          .then((res) => setTrustedProfile(res.profile))
          .catch(() => setTrustedProfile(null));
      } else if (authStatus?.role === "trusted_member") {
        api
          .getTrustedInfo()
          .then(setTrustedInfo)
          .catch(() => setTrustedInfo(null));
      }
    }
  }, [tab, authStatus?.authenticated, authStatus?.role]);

  useEffect(() => {
    setTab(initialTab === "voice" || initialTab === "language" ? "wake" : initialTab);
  }, [initialTab]);

  const loadHealth = async () => {
    setHealthErr(null);
    try {
      const report = await api.health();
      setHealth(report);
    } catch (err) {
      setHealthErr(err instanceof Error ? err.message : "Failed to fetch diagnostics.");
    }
  };

  const requestMicrophone = async () => {
    setPermMessage(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicPerm("granted");
      await refreshPermissions();
      setPermMessage("Microphone permission granted and devices refreshed.");
    } catch (err) {
      setMicPerm("denied");
      setPermMessage(`Microphone access unavailable: ${err instanceof Error ? err.message : "Denied"}`);
    }
  };

  const requestLocation = () => {
    setPermMessage(null);
    if (!navigator.geolocation) {
      setLocPerm("unsupported");
      setPermMessage("Geolocation is unsupported in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      () => {
        setLocPerm("granted");
        setPermMessage("Location permission granted.");
      },
      (err) => {
        setLocPerm("denied");
        setPermMessage(`Location not granted: ${err.message}`);
      }
    );
  };

  const requestNotifications = async () => {
    setPermMessage(null);
    if (typeof Notification === "undefined") {
      setNotifPerm("unsupported");
      setPermMessage("Notifications API is unsupported in this browser.");
      return;
    }
    const result = await Notification.requestPermission();
    setNotifPerm(result);
    if (result === "granted") {
      new Notification("PRIYU V16.0", { body: "Notifications are enabled for reminders." });
      setPermMessage("Notification permission granted. Test notification sent.");
    } else {
      setPermMessage(`Notification permission: ${result}`);
    }
  };

  const toggleScreenShare = async () => {
    setPermMessage(null);
    if (screenActive && screenStream) {
      screenStream.getTracks().forEach((t) => t.stop());
      setScreenStream(null);
      setScreenActive(false);
      setPermMessage("Screen sharing stopped.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        setScreenActive(false);
        setScreenStream(null);
      });
      setScreenStream(stream);
      setScreenActive(true);
      setPermMessage("Screen sharing is active.");
    } catch (err) {
      setPermMessage(`Screen sharing not started: ${err instanceof Error ? err.message : "Cancelled"}`);
    }
  };

  const handleCustomWakeUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_000_000) {
      setPermMessage("Custom wake sound must be under 1 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      onUpdateSettings({
        wakeSoundPreset: "custom",
        customWakeAudioDataUrl: String(reader.result || ""),
      });
    };
    reader.readAsDataURL(file);
  };

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthMsg(null);
    try {
      const res = await api.authClaim(passcode);
      setOwnerToken(res.token);
      setPasscode("");
      setAuthMsg("Owner passcode claimed and verified on the server.");
      await onAuthChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Claim failed.");
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthMsg(null);
    try {
      const res = await api.authLogin(passcode);
      setOwnerToken(res.token);
      setPasscode("");
      setAuthMsg("Authenticated as owner Priyanshu Dwivedi.");
      await onAuthChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Login failed.");
    }
  };

  const handleLogout = async () => {
    await api.authLogout();
    setDirectory(null);
    setTrustedProfile(null);
    setTrustedInfo(null);
    setDirDirty(false);
    setAuthMsg("Signed out of verified session.");
    await onAuthChanged();
  };

  const handleTrustedLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthMsg(null);
    try {
      const res = await api.trustedLogin(trustedLoginCode);
      setOwnerToken(res.token);
      setTrustedLoginCode("");
      setAuthMsg(`Nomoshkar ${res.displayName}! Trusted-member session verified.`);
      await onAuthChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Trusted-member verification failed.");
    }
  };

  const handleSaveTrustedProfile = async (clearPasscode = false) => {
    if (!trustedProfile) return;
    setTrustedSaving(true);
    setAuthError(null);
    setAuthMsg(null);
    try {
      const res = await api.saveOwnerTrusted({
        ...(clearPasscode ? { clearPasscode: true } : {}),
        ...(!clearPasscode && trustedNewPasscode.trim() ? { passcode: trustedNewPasscode.trim() } : {}),
        permissions: trustedProfile.permissions,
      });
      setTrustedProfile(res.profile);
      setTrustedNewPasscode("");
      setAuthMsg(
        clearPasscode
          ? "Arunabha Dada's passcode removed and permissions updated."
          : "Arunabha Dada's authorization settings saved."
      );
      await onAuthChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Could not save trusted-member settings.");
    } finally {
      setTrustedSaving(false);
    }
  };

  const handleAddMember = (e: React.FormEvent) => {
    e.preventDefault();
    if (!directory) return;
    const name = newMember.name.trim();
    const preferredAddress = newMember.preferredAddress.trim() || name;
    const reference = newMember.reference.trim();
    if (!name || !reference) {
      setAuthError("Enter both a member name and reference note.");
      return;
    }
    setAuthError(null);
    setDirectory({
      ...directory,
      circle: [
        ...directory.circle,
        {
          name,
          preferredAddress,
          reference,
          greetingHint: newMember.greetingHint.trim() || undefined,
        },
      ],
    });
    setNewMember({ name: "", preferredAddress: "", reference: "", greetingHint: "" });
    setDirDirty(true);
  };

  const handleUpdateMember = (
    index: number,
    patch: Partial<{ name: string; reference: string; preferredAddress: string; greetingHint?: string }>
  ) => {
    if (!directory) return;
    const next = directory.circle.map((m, i) => (i === index ? { ...m, ...patch } : m));
    setDirectory({ ...directory, circle: next });
    setDirDirty(true);
  };

  const handleRemoveMember = (index: number) => {
    if (!directory) return;
    const next = directory.circle.filter((_, i) => i !== index);
    setDirectory({ ...directory, circle: next });
    setDirDirty(true);
  };

  const handleSaveDirectory = async () => {
    if (!directory || directory.circle.length === 0) return;
    setDirSaving(true);
    setAuthError(null);
    setAuthMsg(null);
    try {
      const res = await api.saveOwnerDirectory(directory.circle);
      setDirectory({ ...directory, circle: res.circle });
      setDirDirty(false);
      setAuthMsg(`Directory saved (${res.circle.length} entries).`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Failed to save directory.");
    } finally {
      setDirSaving(false);
    }
  };

  const handleExportKnowledgeJson = async () => {
    setDirErr(null);
    setDirMsg(null);
    try {
      const full = await api.searchDirectory();
      const payload = {
        schemaVersion: full.schemaVersion,
        community: full.community,
        owner: full.owner,
        members: full.members,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "astitva-community-knowledge.json";
      a.click();
      URL.revokeObjectURL(url);
      setDirMsg(`Exported ${full.members.length} members as JSON.`);
    } catch (err) {
      setDirErr(err instanceof Error ? err.message : "Export failed.");
    }
  };

  const handleImportKnowledgeJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDirErr(null);
    setDirMsg(null);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        const res = await api.importOwnerKnowledge(parsed);
        setDirMsg(`Imported and saved ${res.knowledge.members.length} members.`);
        await loadPublicDirectory();
      } catch (err) {
        setDirErr(err instanceof Error ? err.message : "Invalid JSON file.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleResetKnowledge = async () => {
    setDirErr(null);
    setDirMsg(null);
    try {
      const res = await api.resetOwnerDirectory();
      setDirMsg(`Reset to built-in seed directory (${res.knowledge.members.length} members).`);
      await loadPublicDirectory();
    } catch (err) {
      setDirErr(err instanceof Error ? err.message : "Reset failed.");
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
      <div className="border-b border-[var(--priyu-border)] pb-5">
        <h1 className="font-display text-3xl font-bold tracking-tight">Settings &amp; Control</h1>
        <p className="mt-1 text-sm text-[var(--priyu-text-muted)]">
          Manage audio signatures, accessibility, real browser permissions, owner verification, and diagnostics.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 rounded-lg bg-[var(--priyu-surface-muted)] p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
              tab === t.id
                ? "bg-[var(--priyu-surface)] text-[var(--priyu-text)] shadow-sm"
                : "text-[var(--priyu-text-muted)] hover:text-[var(--priyu-text)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* WAKE & AUDIO */}
      {tab === "wake" && (
        <div className="space-y-6 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--priyu-border)] pb-4">
            <div>
              <h2 className="font-semibold">Active Voice Profile</h2>
              <p className="text-xs text-[var(--priyu-text-muted)]">
                {voiceConfig.voiceName} · {voiceConfig.model} · {voiceConfig.language}
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenVoices}
              className="rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
            >
              Open Vocal Identity Studio
            </button>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <label htmlFor="global-vol" className="font-medium">
                  Output volume
                </label>
                <span className="font-mono">{settings.outputVolume}%</span>
              </div>
              <input
                id="global-vol"
                type="range"
                min={0}
                max={100}
                value={settings.outputVolume}
                onChange={(e) => onUpdateSettings({ outputVolume: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="speaker-name-input" className="text-xs font-medium">
                Guest preferred name (self-reported)
              </label>
              <input
                id="speaker-name-input"
                type="text"
                value={speakerName}
                onChange={(e) => onSpeakerNameChange(e.target.value)}
                placeholder="Optional (not owner authentication)"
                className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-2 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="default-city-input" className="text-xs font-medium">
                Default city (for weather &amp; maps)
              </label>
              <input
                id="default-city-input"
                type="text"
                value={settings.defaultLocation}
                onChange={(e) => onUpdateSettings({ defaultLocation: e.target.value })}
                placeholder="e.g. Patna, Kolkata, Delhi"
                className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-2 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="timezone-select" className="text-xs font-medium">
                Time zone (meal &amp; late-night tone)
              </label>
              <select
                id="timezone-select"
                value={settings.timezone}
                onChange={(e) => onUpdateSettings({ timezone: e.target.value })}
                className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-2 text-sm"
              >
                <option value="Asia/Kolkata">India Standard Time (Asia/Kolkata)</option>
                <option value="UTC">UTC</option>
                <option value="Europe/Paris">France / Central Europe (Europe/Paris)</option>
                <option value="Europe/London">UK (Europe/London)</option>
                <option value="America/New_York">US Eastern (America/New_York)</option>
                <option value="Asia/Dubai">Gulf Standard (Asia/Dubai)</option>
              </select>
            </div>
          </div>

          <div className="space-y-3 border-t border-[var(--priyu-border)] pt-4">
            <h2 className="font-semibold">Wake-Word Detection</h2>
            {!wakeSupported && (
              <p className="text-xs text-amber-400">
                Continuous browser SpeechRecognition is not supported here. Use the manual Wake or Live Mic button on the Core screen.
              </p>
            )}
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={settings.wakeWordEnabled}
                disabled={!wakeSupported}
                onChange={(e) => onUpdateSettings({ wakeWordEnabled: e.target.checked })}
                className="accent-cyan-400"
              />
              Enable local wake-word listening (Hey Priyu / Hi Priyu / Beta bolo / Hey प्रियू)
            </label>
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={settings.allowShortWakeWords}
                disabled={!wakeSupported}
                onChange={(e) => onUpdateSettings({ allowShortWakeWords: e.target.checked })}
                className="accent-cyan-400"
              />
              Allow single-word wake (&ldquo;Priyu&rdquo; / &ldquo;प्रियू&rdquo; — may increase accidental triggers)
            </label>
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={settings.autoSpeakReplies}
                onChange={(e) => onUpdateSettings({ autoSpeakReplies: e.target.checked })}
                className="accent-cyan-400"
              />
              Speak text chat replies aloud using selected Gemini voice
            </label>
          </div>

          <div className="space-y-4 border-t border-[var(--priyu-border)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold">Original Wake-Up Audio Signature</h2>
                <p className="text-xs text-[var(--priyu-text-muted)]">
                  Synthesized 260ms futuristic glass-transient cue. Suppressed from mic input to prevent self-triggering.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  playWakeSignature({
                    preset: settings.wakeSoundPreset,
                    volume: settings.wakeSoundVolume,
                    muted: false,
                    enabled: true,
                    customAudioDataUrl: settings.customWakeAudioDataUrl,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
              >
                <Volume2 className="h-3.5 w-3.5" />
                Preview Cue
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="wake-preset" className="text-xs font-medium">
                  Signature preset
                </label>
                <select
                  id="wake-preset"
                  value={settings.wakeSoundPreset}
                  onChange={(e) => onUpdateSettings({ wakeSoundPreset: e.target.value as WakeSoundPreset })}
                  className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-2 text-sm"
                >
                  <option value="crystal">Crystal (270ms)</option>
                  <option value="pulse">Spatial Pulse (290ms)</option>
                  <option value="whisper">Minimal Whisper (220ms)</option>
                  <option value="custom">Custom uploaded file</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <label htmlFor="wake-vol" className="font-medium">
                    Cue volume
                  </label>
                  <span className="font-mono">{settings.wakeSoundVolume}%</span>
                </div>
                <input
                  id="wake-vol"
                  type="range"
                  min={0}
                  max={100}
                  value={settings.wakeSoundVolume}
                  onChange={(e) => onUpdateSettings({ wakeSoundVolume: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="wake-upload" className="text-xs font-medium">
                  Replace with custom audio (&lt;1MB)
                </label>
                <input
                  id="wake-upload"
                  type="file"
                  accept="audio/*"
                  onChange={handleCustomWakeUpload}
                  className="block w-full text-xs text-[var(--priyu-text-muted)]"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-5">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.wakeSoundEnabled}
                  onChange={(e) => onUpdateSettings({ wakeSoundEnabled: e.target.checked })}
                  className="accent-cyan-400"
                />
                Enable activation sound
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.wakeSoundMuted}
                  onChange={(e) => onUpdateSettings({ wakeSoundMuted: e.target.checked })}
                  className="accent-cyan-400"
                />
                Mute activation sound
              </label>
            </div>
          </div>
        </div>
      )}

      {/* APPEARANCE */}
      {tab === "appearance" && (
        <div className="space-y-6">
          <AvatarSettings
            avatarSettings={settings.avatar}
            reducedMotion={settings.reducedMotion}
            assets={avatarAssets}
            onChangeAvatar={(patch) =>
              onUpdateSettings({ avatar: { ...settings.avatar, ...patch } })
            }
            onChangeReducedMotion={(val) => onUpdateSettings({ reducedMotion: val })}
            onAssetsUpdated={onAssetsUpdated}
            onPreviewExpression={onPreviewExpression}
          />

          <div className="space-y-5 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-5">
            <div className="flex items-center gap-2 font-semibold">
              <Palette className="h-4 w-4 text-[var(--priyu-accent)]" />
              Theme &amp; Display
            </div>
          <div className="flex flex-wrap gap-3">
            {(["dark", "light"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onUpdateSettings({ theme: mode })}
                className={`rounded-md px-4 py-2 text-xs font-semibold capitalize cursor-pointer ${
                  settings.theme === mode
                    ? "bg-[var(--priyu-accent)] text-slate-950"
                    : "border border-[var(--priyu-border)]"
                }`}
              >
                {mode} Theme
              </button>
            ))}
          </div>
          <div className="space-y-1.5 max-w-xs">
            <label htmlFor="text-size-select" className="text-xs font-medium">
              Text size
            </label>
            <select
              id="text-size-select"
              value={settings.textSize}
              onChange={(e) => onUpdateSettings({ textSize: e.target.value as AppSettings["textSize"] })}
              className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-2 text-sm"
            >
              <option value="normal">Standard</option>
              <option value="large">Large</option>
              <option value="xlarge">Extra Large</option>
            </select>
          </div>
          <div className="flex flex-col gap-2.5">
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={settings.wireframeEnabled}
                onChange={(e) => onUpdateSettings({ wireframeEnabled: e.target.checked })}
                className="accent-cyan-400"
              />
              Show holographic wireframe edges on 3D core
            </label>
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={settings.captionsEnabled}
                onChange={(e) => onUpdateSettings({ captionsEnabled: e.target.checked })}
                className="accent-cyan-400"
              />
              Show live captions on Home Core
            </label>
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={settings.highContrast}
                onChange={(e) => onUpdateSettings({ highContrast: e.target.checked })}
                className="accent-cyan-400"
              />
              High-contrast mode
            </label>
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={settings.reducedMotion}
                onChange={(e) => onUpdateSettings({ reducedMotion: e.target.checked })}
                className="accent-[#d7b77a]"
              />
              Reduced motion (disables subtle parallax &amp; transitions)
            </label>
          </div>
          </div>
        </div>
      )}

      {/* PUBLIC SEARCHABLE 26-MEMBER ASTITVA DIRECTORY */}
      {tab === "directory" && (
        <div className="space-y-5 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--priyu-border)] pb-4">
            <div>
              <div className="flex items-center gap-2 font-semibold">
                <Users className="h-4 w-4 text-[var(--priyu-accent)]" />
                Astitva Community Directory
                {publicKb && <span className="font-mono text-xs text-[var(--priyu-text-muted)]">({publicKb.members.length}/{publicKb.totalCount})</span>}
              </div>
              <p className="mt-1 text-xs text-[var(--priyu-text-muted)]">
                Open approved reference for StarMaker &amp; Astitva Family. Importing, editing, or resetting requires owner verification.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportKnowledgeJson}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Export JSON
              </button>
              {authStatus?.authenticated && (
                <>
                  <label className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer">
                    <Upload className="h-3.5 w-3.5" />
                    Import JSON
                    <input
                      type="file"
                      accept="application/json,.json"
                      onChange={handleImportKnowledgeJson}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleResetKnowledge}
                    className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 px-3 py-1.5 text-xs text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset to Default 26
                  </button>
                </>
              )}
            </div>
          </div>

          {dirErr && (
            <div role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-300">
              {dirErr}
            </div>
          )}
          {dirMsg && (
            <div role="status" className="rounded-md border border-cyan-500/40 bg-cyan-500/10 p-3 text-xs text-cyan-200">
              {dirMsg}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadPublicDirectory();
            }}
            className="grid gap-2 sm:grid-cols-4"
          >
            <input
              type="text"
              value={dirSearch}
              onChange={(e) => setDirSearch(e.target.value)}
              placeholder="Search name or alias (e.g. Chariot, Shiddat)..."
              aria-label="Search member"
              className="h-10 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 text-xs sm:col-span-2"
            />
            <input
              type="text"
              value={dirLocFilter}
              onChange={(e) => setDirLocFilter(e.target.value)}
              placeholder="Filter location (Assam, Bihar...)"
              aria-label="Filter by location"
              className="h-10 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 text-xs"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={dirRoleFilter}
                onChange={(e) => setDirRoleFilter(e.target.value)}
                placeholder="Role (RJ, CEO...)"
                aria-label="Filter by role"
                className="h-10 min-w-0 flex-1 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 text-xs"
              />
              <button
                type="submit"
                className="inline-flex h-10 items-center justify-center rounded-md bg-[var(--priyu-accent)] px-3 text-xs font-semibold text-slate-950 cursor-pointer"
                aria-label="Apply directory filter"
              >
                <Search className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>

          {publicKb && (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {publicKb.members.map((m) => (
                <article
                  key={m.id}
                  className="space-y-1.5 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3.5 text-xs"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-semibold text-[var(--priyu-text)]">{m.displayName}</h3>
                    <span className="text-[11px] text-[var(--priyu-accent)]">{m.preferredAddress}</span>
                  </div>
                  {m.aliases?.length > 0 && (
                    <div className="text-[11px] text-[var(--priyu-text-muted)]">
                      Aliases: {m.aliases.join(", ")}
                    </div>
                  )}
                  {m.roles && m.roles.length > 0 && (
                    <div className="text-[11px] text-[var(--priyu-text)]">{m.roles.join(" · ")}</div>
                  )}
                  {(m.origin || m.reportedResidence || m.previouslyReportedResidence || m.providedLocationReference) && (
                    <div className="text-[11px] text-[var(--priyu-text-muted)]">
                      {[
                        m.origin,
                        m.reportedResidence ? `Living in ${m.reportedResidence}` : "",
                        m.previouslyReportedResidence
                          ? `Previously reported: ${m.previouslyReportedResidence}${m.residenceStatus ? ` (${m.residenceStatus})` : ""}`
                          : "",
                        m.providedLocationReference,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  )}
                  {m.profession && (
                    <div className="text-[11px] text-[var(--priyu-text-muted)]">Profession: {m.profession}</div>
                  )}
                  {m.knownDialogue && (
                    <div className="text-[11px] italic text-[var(--priyu-text-muted)]">&ldquo;{m.knownDialogue}&rdquo;</div>
                  )}
                  {m.voiceSimilarityNote && (
                    <div className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[11px] text-cyan-200">
                      {m.voiceSimilarityNote}
                    </div>
                  )}
                </article>
              ))}
              {publicKb.members.length === 0 && (
                <p className="col-span-full text-xs text-[var(--priyu-text-muted)]">
                  No members matched those filters.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* ACCESSIBILITY & PERMISSIONS */}
      {tab === "accessibility" && (
        <div className="space-y-5 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold">Accessibility &amp; Permissions</h2>
              <p className="text-xs text-[var(--priyu-text-muted)]">
                Real browser permission states. Nothing is requested until you click below.
              </p>
            </div>
            <button
              type="button"
              onClick={refreshPermissions}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs hover:border-[var(--priyu-accent)] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh States
            </button>
          </div>

          {permMessage && (
            <div role="status" className="rounded-md border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200">
              {permMessage}
            </div>
          )}

          <div className="divide-y divide-[var(--priyu-border)]">
            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex items-center gap-2.5">
                <Mic className="h-4 w-4 text-[var(--priyu-accent)]" />
                <div>
                  <div className="text-sm font-medium">Microphone</div>
                  <div className="text-xs text-[var(--priyu-text-muted)]">Status: {micPerm}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={requestMicrophone}
                className="rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
              >
                Request Access
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex items-center gap-2.5">
                <MapPin className="h-4 w-4 text-[var(--priyu-accent)]" />
                <div>
                  <div className="text-sm font-medium">Location</div>
                  <div className="text-xs text-[var(--priyu-text-muted)]">Status: {locPerm}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={requestLocation}
                className="rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
              >
                Request Access
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex items-center gap-2.5">
                <Bell className="h-4 w-4 text-[var(--priyu-accent)]" />
                <div>
                  <div className="text-sm font-medium">Notifications</div>
                  <div className="text-xs text-[var(--priyu-text-muted)]">Status: {notifPerm}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={requestNotifications}
                className="rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
              >
                Enable &amp; Test
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex items-center gap-2.5">
                <Monitor className="h-4 w-4 text-[var(--priyu-accent)]" />
                <div>
                  <div className="text-sm font-medium">Screen Sharing</div>
                  <div className="text-xs text-[var(--priyu-text-muted)]">
                    Status: {screenActive ? "active" : "inactive"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={toggleScreenShare}
                className="rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
              >
                {screenActive ? "Stop Sharing" : "Start Sharing"}
              </button>
            </div>
          </div>

          <div className="grid gap-4 border-t border-[var(--priyu-border)] pt-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="mic-device" className="text-xs font-medium">
                Input microphone device
              </label>
              <select
                id="mic-device"
                value={settings.selectedMicId}
                onChange={(e) => onUpdateSettings({ selectedMicId: e.target.value })}
                className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-2 text-xs"
              >
                <option value="">System default microphone</option>
                {audioInputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Microphone ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="out-device" className="text-xs font-medium">
                Output audio device
              </label>
              <select
                id="out-device"
                value={settings.selectedOutputId}
                onChange={(e) => onUpdateSettings({ selectedOutputId: e.target.value })}
                className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 py-2 text-xs"
              >
                <option value="">System default speaker</option>
                {audioOutputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Speaker ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {/* OWNER SECURITY & PRIVACY */}
      {tab === "security" && (
        <div className="space-y-6 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2 font-semibold">
              {authStatus?.authenticated ? (
                <ShieldCheck className="h-4 w-4 text-cyan-400" />
              ) : (
                <Lock className="h-4 w-4 text-[var(--priyu-accent)]" />
              )}
              Owner Verification (Priyanshu Dwivedi)
            </div>
            <p className="text-xs text-[var(--priyu-text-muted)]">
              Passcodes are hashed and verified strictly on the server. Session tokens stay in memory only and never persist in localStorage.
            </p>
          </div>

          {authError && (
            <div role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-300">
              {authError}
            </div>
          )}
          {authMsg && (
            <div role="status" className="rounded-md border border-cyan-500/40 bg-cyan-500/10 p-3 text-xs text-cyan-200">
              {authMsg}
            </div>
          )}

          {authStatus?.authenticated ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3.5 text-sm">
                <div>
                  <span className="font-semibold">Authenticated as Owner</span>
                  {authStatus.expiresAt && (
                    <span className="ml-2 text-xs text-[var(--priyu-text-muted)]">
                      Expires {new Date(authStatus.expiresAt).toLocaleTimeString()}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs hover:border-amber-400 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </div>

              {directory && (
                <div className="space-y-3 border-t border-[var(--priyu-border)] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold">
                        Astitva / StarMaker Community Directory ({directory.circle.length})
                      </h3>
                      <p className="text-xs text-[var(--priyu-text-muted)]">
                        Approved community details are open for ordinary conversation; only editing this directory requires owner verification. Aliases:{" "}
                        {directory.owner.aliases.join(", ")}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!dirDirty || dirSaving}
                      onClick={handleSaveDirectory}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[var(--priyu-accent)] px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-45 cursor-pointer"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {dirSaving ? "Saving..." : dirDirty ? "Save Changes" : "Saved"}
                    </button>
                  </div>

                  <form
                    onSubmit={handleAddMember}
                    className="grid gap-2 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3 sm:grid-cols-2 lg:grid-cols-5"
                  >
                    <input
                      type="text"
                      value={newMember.name}
                      onChange={(e) => setNewMember((s) => ({ ...s, name: e.target.value }))}
                      placeholder="Name"
                      className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={newMember.preferredAddress}
                      onChange={(e) => setNewMember((s) => ({ ...s, preferredAddress: e.target.value }))}
                      placeholder="Preferred address"
                      className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={newMember.reference}
                      onChange={(e) => setNewMember((s) => ({ ...s, reference: e.target.value }))}
                      placeholder="Reference / note"
                      className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={newMember.greetingHint}
                      onChange={(e) => setNewMember((s) => ({ ...s, greetingHint: e.target.value }))}
                      placeholder="Greeting hint (optional)"
                      className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center justify-center gap-1 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Member
                    </button>
                  </form>

                  <div className="grid max-h-[380px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                    {directory.circle.map((person, index) => (
                      <div
                        key={`${person.name}-${index}`}
                        className="space-y-1.5 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <input
                            type="text"
                            value={person.name}
                            onChange={(e) => handleUpdateMember(index, { name: e.target.value })}
                            aria-label="Member name"
                            className="w-full bg-transparent font-semibold text-[var(--priyu-text)] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveMember(index)}
                            aria-label={`Remove ${person.name}`}
                            className="text-[var(--priyu-text-muted)] hover:text-amber-400 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={person.preferredAddress}
                          onChange={(e) => handleUpdateMember(index, { preferredAddress: e.target.value })}
                          placeholder="Preferred address"
                          aria-label="Preferred address"
                          className="w-full rounded border border-[var(--priyu-border)]/70 bg-[var(--priyu-surface)] px-2 py-1 text-[11px] text-[var(--priyu-text)]"
                        />
                        <input
                          type="text"
                          value={person.reference}
                          onChange={(e) => handleUpdateMember(index, { reference: e.target.value })}
                          placeholder="Reference"
                          aria-label="Reference"
                          className="w-full rounded border border-[var(--priyu-border)]/70 bg-[var(--priyu-surface)] px-2 py-1 text-[11px] text-[var(--priyu-text-muted)]"
                        />
                        <input
                          type="text"
                          value={person.greetingHint || ""}
                          onChange={(e) =>
                            handleUpdateMember(index, { greetingHint: e.target.value || undefined })
                          }
                          placeholder="Greeting hint (optional)"
                          aria-label="Greeting hint"
                          className="w-full rounded border border-[var(--priyu-border)]/70 bg-[var(--priyu-surface)] px-2 py-1 text-[11px] text-[var(--priyu-text-muted)]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {trustedProfile && (
                <div className="space-y-3 border-t border-[var(--priyu-border)] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold">
                        Trusted Member Access — Arunabha Dada
                      </h3>
                      <p className="text-xs text-[var(--priyu-text-muted)]">
                        Configure what Arunabha Dada may access after separate verification. He never receives owner credentials or unrestricted access.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={trustedSaving}
                      onClick={() => handleSaveTrustedProfile(false)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[var(--priyu-accent)] px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-45 cursor-pointer"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {trustedSaving ? "Saving..." : "Save Trusted Access"}
                    </button>
                  </div>

                  <div className="grid gap-3 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3.5 text-xs sm:grid-cols-2">
                    <div className="space-y-2">
                      <div className="font-medium text-[var(--priyu-text)]">
                        Passcode status: {trustedProfile.hasPasscode ? "Configured (hashed on server)" : "Not set yet"}
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="password"
                          value={trustedNewPasscode}
                          onChange={(e) => setTrustedNewPasscode(e.target.value)}
                          placeholder={
                            trustedProfile.hasPasscode
                              ? "Enter new passcode to rotate (min 4 chars)"
                              : "Set passcode for Arunabha Dada (min 4 chars)"
                          }
                          className="h-9 flex-1 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-2.5 text-xs"
                        />
                        {trustedProfile.hasPasscode && (
                          <button
                            type="button"
                            disabled={trustedSaving}
                            onClick={() => handleSaveTrustedProfile(true)}
                            className="rounded-md border border-amber-500/40 px-2.5 text-xs text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={trustedProfile.permissions.allowPerformanceInfo}
                          onChange={(e) =>
                            setTrustedProfile({
                              ...trustedProfile,
                              permissions: {
                                ...trustedProfile.permissions,
                                allowPerformanceInfo: e.target.checked,
                              },
                            })
                          }
                          className="accent-cyan-400"
                        />
                        Allow sharing Shri Krishna / Samay performance details
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={trustedProfile.permissions.allowCreativeProjects}
                          onChange={(e) =>
                            setTrustedProfile({
                              ...trustedProfile,
                              permissions: {
                                ...trustedProfile.permissions,
                                allowCreativeProjects: e.target.checked,
                              },
                            })
                          }
                          className="accent-cyan-400"
                        />
                        Allow sharing authorized creative project updates
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={trustedProfile.permissions.allowGeneralUpdates}
                          onChange={(e) =>
                            setTrustedProfile({
                              ...trustedProfile,
                              permissions: {
                                ...trustedProfile.permissions,
                                allowGeneralUpdates: e.target.checked,
                              },
                            })
                          }
                          className="accent-cyan-400"
                        />
                        Allow sharing general community updates
                      </label>
                    </div>

                    <div className="space-y-1 sm:col-span-2">
                      <label htmlFor="dada-authorized-notes" className="font-medium text-[var(--priyu-text)]">
                        Specific owner-authorized notes for Arunabha Dada
                      </label>
                      <textarea
                        id="dada-authorized-notes"
                        rows={2}
                        value={trustedProfile.permissions.authorizedNotes}
                        onChange={(e) =>
                          setTrustedProfile({
                            ...trustedProfile,
                            permissions: {
                              ...trustedProfile.permissions,
                              authorizedNotes: e.target.value,
                            },
                          })
                        }
                        placeholder="Optional specific information you explicitly authorize Priyu to share with Arunabha Dada..."
                        className="w-full rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-2 text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : authStatus?.role === "trusted_member" ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3.5 text-sm">
                <div>
                  <span className="font-semibold">
                    Verified Trusted Member — {authStatus.displayName || "Arunabha Dada"}
                  </span>
                  {authStatus.expiresAt && (
                    <span className="ml-2 text-xs text-[var(--priyu-text-muted)]">
                      Expires {new Date(authStatus.expiresAt).toLocaleTimeString()}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs hover:border-amber-400 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </div>
              {trustedInfo && (
                <div className="space-y-2 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-4 text-xs">
                  <h3 className="font-semibold text-[var(--priyu-text)]">
                    Information Authorized by Priyanshu Ji
                  </h3>
                  {trustedInfo.items.length === 0 ? (
                    <p className="text-[var(--priyu-text-muted)]">
                      No additional authorized notes have been shared yet.
                    </p>
                  ) : (
                    trustedInfo.items.map((item) => (
                      <div key={item.label} className="space-y-0.5 border-t border-[var(--priyu-border)]/60 pt-2">
                        <div className="font-medium text-[var(--priyu-text)]">{item.label}</div>
                        <div className="text-[var(--priyu-text-muted)]">{item.value}</div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          ) : authStatus?.requiresClaim ? (
            <div className="space-y-4">
              <form onSubmit={handleClaim} className="space-y-3 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-4">
                <h3 className="text-sm font-semibold">First-Run Owner Passcode Setup</h3>
                <p className="text-xs text-[var(--priyu-text-muted)]">
                  No OWNER_ACCESS_CODE environment secret is set yet. Claim your owner passcode now to protect owner-only details (locked after first setup).
                </p>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Choose owner passcode (min 4 chars)"
                    className="h-10 min-w-[220px] flex-1 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-3 text-sm"
                  />
                  <button
                    type="submit"
                    className="h-10 rounded-md bg-[var(--priyu-accent)] px-4 text-xs font-semibold text-slate-950 cursor-pointer"
                  >
                    Claim Owner Access
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="space-y-4">
              <form onSubmit={handleLogin} className="flex flex-wrap gap-2">
                <input
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter owner passcode"
                  className="h-10 min-w-[220px] flex-1 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 text-sm"
                />
                <button
                  type="submit"
                  className="h-10 rounded-md bg-[var(--priyu-accent)] px-4 text-xs font-semibold text-slate-950 cursor-pointer"
                >
                  Verify Owner
                </button>
              </form>

              {authStatus?.trustedConfigured && (
                <form
                  onSubmit={handleTrustedLogin}
                  className="space-y-2 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3.5"
                >
                  <h3 className="text-xs font-semibold text-[var(--priyu-text)]">
                    Trusted Member Verification — Arunabha Dada
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="password"
                      value={trustedLoginCode}
                      onChange={(e) => setTrustedLoginCode(e.target.value)}
                      placeholder="Enter trusted-member passcode"
                      className="h-9 min-w-[200px] flex-1 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-3 text-xs"
                    />
                    <button
                      type="submit"
                      className="h-9 rounded-md border border-[var(--priyu-border)] px-3 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
                    >
                      Verify as Dada
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          <div className="space-y-3 border-t border-[var(--priyu-border)] pt-4">
            <h3 className="text-sm font-semibold">Privacy &amp; Stored Data</h3>
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.saveConversationHistory}
                  onChange={(e) => onUpdateSettings({ saveConversationHistory: e.target.checked })}
                  className="accent-cyan-400"
                />
                Persist conversation transcript in this browser
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.saveSearchHistory}
                  onChange={(e) => onUpdateSettings({ saveSearchHistory: e.target.checked })}
                  className="accent-cyan-400"
                />
                Save search history in this browser
              </label>
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={onClearConversationHistory}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 px-3 py-1.5 text-xs text-amber-400 hover:bg-amber-500/10 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Conversation History
              </button>
              <button
                type="button"
                onClick={onClearSearchHistory}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 px-3 py-1.5 text-xs text-amber-400 hover:bg-amber-500/10 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Search History
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DIAGNOSTICS */}
      {tab === "diagnostics" && (
        <div className="space-y-4 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <Activity className="h-4 w-4 text-[var(--priyu-accent)]" />
              System Diagnostics
            </div>
            <button
              type="button"
              onClick={loadHealth}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs hover:border-[var(--priyu-accent)] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
          {healthErr && <p className="text-xs text-amber-400">{healthErr}</p>}
          {health && (
            <div className="space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3">
                  <div className="text-[var(--priyu-text-muted)]">Gemini Server Key</div>
                  <div className="mt-1 font-semibold">{health.geminiConfigured ? "Configured" : "Missing"}</div>
                </div>
                <div className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3">
                  <div className="text-[var(--priyu-text-muted)]">Selected Voice</div>
                  <div className="mt-1 font-semibold">
                    {voiceConfig.voiceName} ({voiceConfig.model})
                  </div>
                </div>
                <div className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3">
                  <div className="text-[var(--priyu-text-muted)]">Session Role</div>
                  <div className="mt-1 font-semibold capitalize">
                    {health.auth.role} ({health.auth.source})
                  </div>
                </div>
                <div className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3">
                  <div className="text-[var(--priyu-text-muted)]">Voice Catalog Source</div>
                  <div className="mt-1 font-semibold">{health.cachedVoiceSource || "Not fetched yet"}</div>
                </div>
                <div className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3">
                  <div className="text-[var(--priyu-text-muted)]">Server Started</div>
                  <div className="mt-1 font-mono">{new Date(health.startedAt).toLocaleString()}</div>
                </div>
                <div className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3">
                  <div className="text-[var(--priyu-text-muted)]">Live API Model</div>
                  <div className="mt-1 font-mono">{health.models.liveVoice}</div>
                </div>
                <div className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3">
                  <div className="text-[var(--priyu-text-muted)]">YouTube Data API Key</div>
                  <div className="mt-1 font-semibold">
                    {health.youtubeConfigured ? "Configured" : "Not set (direct ID/URL playback still active)"}
                  </div>
                </div>
              </div>

              <div>
                <h3 className="mb-2 font-semibold text-[var(--priyu-text-muted)]">Recent Service Errors</h3>
                {health.recentErrors.length === 0 ? (
                  <p className="text-[var(--priyu-text-muted)]">No errors recorded in this server session.</p>
                ) : (
                  <div className="space-y-1.5">
                    {health.recentErrors.map((e, idx) => (
                      <div
                        key={`${e.timestamp}-${idx}`}
                        className="rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 font-mono text-[11px]"
                      >
                        <span className="text-amber-400">HTTP {e.status}</span> · {e.endpoint} ·{" "}
                        <span>{e.message}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
