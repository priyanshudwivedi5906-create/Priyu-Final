// Real Web Audio playback engine with live AnalyserNode amplitude for genuine 3D mouth lip-sync,
// streaming 24kHz PCM playback for Gemini Live, immediate stop/barge-in cancellation, and real mic capture.

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function float32ToBase64Pcm16(samples: Float32Array): string {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

class PriyuAudioEngine {
  private playbackCtx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private waveform: Float32Array<ArrayBuffer> | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private scheduledSources: AudioBufferSourceNode[] = [];
  private nextStartTime = 0;
  private rafId = 0;
  private volume = 0.9;
  private isPlaying = false;
  private onLevelCallback: ((level: number) => void) | null = null;
  private onStateCallback: ((playing: boolean) => void) | null = null;
  private currentPlaybackId = 0;
  private playbackStartCtxTime = 0;
  private playbackDurationMs = 0;

  // Mic capture for Gemini Live
  private micStream: MediaStream | null = null;
  private micCtx: AudioContext | null = null;
  private micProcessor: ScriptProcessorNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micDataArray: Float32Array<ArrayBuffer> | null = null;
  private micRafId = 0;

  private ensureContext(sampleRate?: number): AudioContext {
    if (!this.playbackCtx || this.playbackCtx.state === "closed") {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.playbackCtx = sampleRate ? new AudioCtx({ sampleRate }) : new AudioCtx();
      this.gainNode = this.playbackCtx.createGain();
      this.gainNode.gain.value = this.volume;
      this.analyser = this.playbackCtx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.8;
      this.waveform = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
      this.gainNode.connect(this.analyser);
      this.analyser.connect(this.playbackCtx.destination);
    }
    return this.playbackCtx;
  }

  public setCallbacks(onLevel: (level: number) => void, onPlayingChange: (playing: boolean) => void) {
    this.onLevelCallback = onLevel;
    this.onStateCallback = onPlayingChange;
  }

  public setVolume(vol0to100: number) {
    this.volume = Math.max(0, Math.min(1, vol0to100 / 100));
    if (this.gainNode && this.playbackCtx) {
      this.gainNode.gain.setTargetAtTime(this.volume, this.playbackCtx.currentTime, 0.02);
    }
  }

  public async setSinkDevice(deviceId: string) {
    if (this.playbackCtx && "setSinkId" in this.playbackCtx && typeof (this.playbackCtx as any).setSinkId === "function") {
      try {
        await (this.playbackCtx as any).setSinkId(deviceId || "");
      } catch {
        // Ignore unsupported sink error
      }
    }
  }

  private getVoiceEnergy(analyser: AnalyserNode, buf: Float32Array<ArrayBuffer>): number {
    analyser.getFloatTimeDomainData(buf);
    let energy = 0;
    for (let i = 0; i < buf.length; i++) {
      const sample = buf[i];
      energy += sample * sample;
    }
    return Math.sqrt(energy / buf.length);
  }

  private startLevelMonitor() {
    cancelAnimationFrame(this.rafId);
    const loop = () => {
      if (!this.isPlaying || !this.analyser || !this.waveform) {
        this.onLevelCallback?.(0);
        return;
      }
      const rms = this.getVoiceEnergy(this.analyser, this.waveform);
      const normalized = Math.min(1, rms * 5.2);
      this.onLevelCallback?.(normalized);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  public async playWavBase64(base64: string, _mimeType = "audio/wav"): Promise<void> {
    this.stop();
    const myId = this.currentPlaybackId;
    const ctx = this.ensureContext();
    if (ctx.state === "suspended") {
      await ctx.resume();
    }

    const bytes = base64ToUint8(base64);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const decoded = await ctx.decodeAudioData(copy.buffer);

    if (myId !== this.currentPlaybackId) return;

    const source = ctx.createBufferSource();
    source.buffer = decoded;
    source.connect(this.gainNode!);
    this.activeSource = source;
    this.isPlaying = true;
    this.playbackStartCtxTime = ctx.currentTime;
    this.playbackDurationMs = Math.max(200, decoded.duration * 1000);
    this.onStateCallback?.(true);
    this.startLevelMonitor();

    await new Promise<void>((resolve) => {
      source.onended = () => {
        if (this.activeSource === source) {
          this.activeSource = null;
          this.isPlaying = false;
          this.onStateCallback?.(false);
          this.onLevelCallback?.(0);
        }
        resolve();
      };
      source.start(0);
    });
  }

  // Gapless 24kHz Int16 little-endian PCM chunk playback for Gemini Live API
  public async enqueuePcm24k(base64Pcm: string): Promise<void> {
    const ctx = this.ensureContext(24000);
    if (ctx.state === "suspended") {
      await ctx.resume();
    }

    const raw = base64ToUint8(base64Pcm);
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const sampleCount = Math.floor(raw.byteLength / 2);
    if (sampleCount <= 0) return;

    const audioBuffer = ctx.createBuffer(1, sampleCount, 24000);
    const channel = audioBuffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      channel[i] = view.getInt16(i * 2, true) / 0x8000;
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.gainNode!);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.02, this.nextStartTime);
    this.nextStartTime = startAt + audioBuffer.duration;
    this.scheduledSources.push(source);

    if (!this.isPlaying) {
      this.isPlaying = true;
      this.playbackStartCtxTime = startAt;
      this.playbackDurationMs = 0;
      this.onStateCallback?.(true);
      this.startLevelMonitor();
    }

    source.onended = () => {
      this.scheduledSources = this.scheduledSources.filter((s) => s !== source);
      if (this.scheduledSources.length === 0 && !this.activeSource) {
        this.isPlaying = false;
        this.onStateCallback?.(false);
        this.onLevelCallback?.(0);
      }
    };
    source.start(startAt);
  }

  public stop(): void {
    this.currentPlaybackId += 1;
    cancelAnimationFrame(this.rafId);
    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
        this.activeSource.disconnect();
      } catch {
        // ignore
      }
      this.activeSource = null;
    }
    for (const s of this.scheduledSources) {
      try {
        s.onended = null;
        s.stop();
        s.disconnect();
      } catch {
        // ignore
      }
    }
    this.scheduledSources = [];
    this.nextStartTime = 0;
    if (this.isPlaying) {
      this.isPlaying = false;
      this.onStateCallback?.(false);
    }
    this.onLevelCallback?.(0);
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getAnalyser(): AnalyserNode | null {
    return this.isPlaying ? this.analyser : null;
  }

  public getPlaybackId(): number {
    return this.currentPlaybackId;
  }

  public getSampleRate(): number {
    return this.playbackCtx?.sampleRate ?? 24000;
  }

  public getPlaybackClock(): {
    isPlaying: boolean;
    elapsedMs: number;
    durationMs: number;
    contextTime: number;
    sampleRate: number;
    playbackId: number;
  } {
    const ctx = this.playbackCtx;
    const contextTime = ctx ? ctx.currentTime : 0;
    const elapsedMs =
      this.isPlaying && ctx
        ? Math.max(0, (contextTime - this.playbackStartCtxTime) * 1000)
        : 0;
    return {
      isPlaying: this.isPlaying,
      elapsedMs,
      durationMs: this.playbackDurationMs,
      contextTime,
      sampleRate: ctx?.sampleRate ?? 24000,
      playbackId: this.currentPlaybackId,
    };
  }

  public async startMicCapture(options: {
    deviceId?: string;
    onPcmChunk: (base64Pcm16k: string) => void;
    onMicLevel: (level: number) => void;
  }): Promise<MediaStream> {
    this.stopMicCapture();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: options.deviceId ? { exact: options.deviceId } : undefined,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.micStream = stream;

    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new AudioCtx({ sampleRate: 16000 });
    this.micCtx = ctx;
    const source = ctx.createMediaStreamSource(stream);

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.8;
    this.micAnalyser = analyser;
    this.micDataArray = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
    source.connect(analyser);

    const processor = ctx.createScriptProcessor(4096, 1, 1);
    this.micProcessor = processor;
    source.connect(processor);
    processor.connect(ctx.destination);

    processor.onaudioprocess = (e) => {
      if (!this.micStream) return;
      const input = e.inputBuffer.getChannelData(0);
      options.onPcmChunk(float32ToBase64Pcm16(input));
    };

    const monitorMic = () => {
      if (!this.micStream || !this.micAnalyser || !this.micDataArray) {
        options.onMicLevel(0);
        return;
      }
      const rms = this.getVoiceEnergy(this.micAnalyser, this.micDataArray);
      options.onMicLevel(Math.min(1, rms * 5.2));
      this.micRafId = requestAnimationFrame(monitorMic);
    };
    this.micRafId = requestAnimationFrame(monitorMic);

    return stream;
  }

  public stopMicCapture(): void {
    cancelAnimationFrame(this.micRafId);
    if (this.micProcessor) {
      try {
        this.micProcessor.onaudioprocess = null;
        this.micProcessor.disconnect();
      } catch {
        // ignore
      }
      this.micProcessor = null;
    }
    if (this.micAnalyser) {
      try {
        this.micAnalyser.disconnect();
      } catch {
        // ignore
      }
      this.micAnalyser = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
    if (this.micCtx) {
      this.micCtx.close().catch(() => {});
      this.micCtx = null;
    }
  }
}

export const priyuAudio = new PriyuAudioEngine();
