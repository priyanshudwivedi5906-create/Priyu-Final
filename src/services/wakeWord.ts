import {
  STOP_LISTENING_COMMANDS,
  STOP_SPEAKING_COMMANDS,
  WAKE_PHRASES_PRIMARY,
  WAKE_PHRASES_SHORT,
} from "../constants/priyu";
import { isWakeSoundSuppressing } from "./wakeSound";

export function detectStopCommand(text: string): "stop_listening" | "stop_speaking" | null {
  const clean = text.toLowerCase().replace(/[.,!?।]+/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return null;

  for (const cmd of STOP_LISTENING_COMMANDS) {
    if (clean === cmd || clean.startsWith(`${cmd} `) || clean.endsWith(` ${cmd}`)) {
      return "stop_listening";
    }
  }
  for (const cmd of STOP_SPEAKING_COMMANDS) {
    if (clean === cmd || clean.startsWith(`${cmd} `) || clean.endsWith(` ${cmd}`)) {
      return "stop_speaking";
    }
  }
  return null;
}

export function detectWakePhrase(text: string, allowShort: boolean): { matched: boolean; remainder: string } {
  const lower = text.toLowerCase().replace(/[.,!?।]+/g, " ").replace(/\s+/g, " ").trim();
  if (!lower) return { matched: false, remainder: "" };

  for (const phrase of WAKE_PHRASES_PRIMARY) {
    const idx = lower.indexOf(phrase);
    if (idx !== -1) {
      const remainder = text.slice(idx + phrase.length).replace(/^[\s,.:;!?-]+/, "").trim();
      return { matched: true, remainder };
    }
  }

  if (allowShort) {
    for (const phrase of WAKE_PHRASES_SHORT) {
      if (lower === phrase || lower.startsWith(`${phrase} `)) {
        const remainder = text.slice(phrase.length).replace(/^[\s,.:;!?-]+/, "").trim();
        return { matched: true, remainder };
      }
    }
  }

  return { matched: false, remainder: "" };
}

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

export interface RecognitionController {
  start: () => void;
  stop: () => void;
  isRunning: () => boolean;
}

export function createWakeListener(options: {
  language: "hinglish" | "hindi" | "indian-english";
  allowShortWakeWords: boolean;
  isPriyuSpeaking: () => boolean;
  onWake: (remainder: string) => void;
  onStopCommand: (kind: "stop_speaking" | "stop_listening") => void;
  onInterim: (text: string) => void;
  onError: (message: string) => void;
}): RecognitionController | null {
  const Ctor =
    typeof window !== "undefined"
      ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
      : null;
  if (!Ctor) return null;

  let recognition: any = null;
  let active = false;

  const start = () => {
    if (active) return;
    active = true;
    try {
      recognition = new Ctor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = options.language === "hindi" ? "hi-IN" : "en-IN";

      recognition.onresult = (event: any) => {
        if (isWakeSoundSuppressing()) return;
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const transcript = String(res[0]?.transcript || "").trim();
          if (!transcript) continue;

          // Always check immediate stop commands first (even while speaking)
          const stop = detectStopCommand(transcript);
          if (stop) {
            options.onStopCommand(stop);
            return;
          }

          if (!res.isFinal) {
            options.onInterim(transcript);
            continue;
          }

          options.onInterim("");

          // Skip echoing Priyu's own output unless a stop command was spoken
          if (options.isPriyuSpeaking()) return;

          const wake = detectWakePhrase(transcript, options.allowShortWakeWords);
          if (wake.matched) {
            options.onWake(wake.remainder);
          }
        }
      };

      recognition.onerror = (event: any) => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          active = false;
          options.onError("Microphone permission denied for wake-word recognition.");
        }
      };

      recognition.onend = () => {
        if (active) {
          try {
            recognition.start();
          } catch {
            // Browser throttled restart
          }
        }
      };

      recognition.start();
    } catch (err) {
      active = false;
      options.onError(err instanceof Error ? err.message : "Failed to start wake-word listener.");
    }
  };

  const stop = () => {
    active = false;
    if (recognition) {
      try {
        recognition.onend = null;
        recognition.stop();
      } catch {
        // ignore
      }
      recognition = null;
    }
  };

  return {
    start,
    stop,
    isRunning: () => active,
  };
}
