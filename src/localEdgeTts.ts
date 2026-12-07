export const LOCAL_EDGE_TTS_BASE_URL = 'http://127.0.0.1:5055';

export interface LocalEdgeVoiceDef {
  voiceURI: string;
  voiceId: string;
  name: string;
  shortName: string;
  lang: string;
  isLocalEdge: true;
}

export const LOCAL_EDGE_VOICES: LocalEdgeVoiceDef[] = [
  {
    voiceURI: 'local-edge:ja-JP-NanamiNeural',
    voiceId: 'ja-JP-NanamiNeural',
    name: 'ローカル七海 (ja-JP-NanamiNeural)',
    shortName: 'ローカル七海',
    lang: 'ja-JP',
    isLocalEdge: true,
  },
  {
    voiceURI: 'local-edge:ja-JP-KeitaNeural',
    voiceId: 'ja-JP-KeitaNeural',
    name: 'ローカル啓太 (ja-JP-KeitaNeural)',
    shortName: 'ローカル啓太',
    lang: 'ja-JP',
    isLocalEdge: true,
  },
];

export function isLocalEdgeVoiceURI(uri: string): boolean {
  return uri.startsWith('local-edge:');
}

export function getLocalEdgeVoiceId(uri: string): string {
  return uri.replace(/^local-edge:/, '');
}

export async function checkLocalEdgeTtsHealth(timeoutMs = 2500): Promise<boolean> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${LOCAL_EDGE_TTS_BASE_URL}/health`, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

function pushWithSubSplit(chunks: string[], text: string, maxLen: number) {
  const trimmed = text.trim();
  if (!trimmed) return;
  if (trimmed.length <= maxLen) {
    chunks.push(trimmed);
    return;
  }

  // Split long sentence at Japanese/Western commas or whitespace
  const parts = trimmed.split(/(?<=[、，])|(?<=,)\s+|\s+/g);
  let buf = '';
  for (const part of parts) {
    const p = part.trim();
    if (!p) continue;
    if (!buf) {
      buf = p;
    } else if ((buf + p).length <= maxLen) {
      buf += (/[、，]$/.test(buf) ? '' : ' ') + p;
    } else {
      chunks.push(buf);
      buf = p;
    }
  }
  if (buf) {
    // Hard split if a single token exceeds maxLen
    while (buf.length > maxLen) {
      chunks.push(buf.slice(0, maxLen));
      buf = buf.slice(maxLen);
    }
    if (buf) chunks.push(buf);
  }
}

export function splitTextIntoChunks(text: string, maxChunkLength = 200): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const lines = normalized.split(/\n+/);
  const chunks: string[] = [];

  for (const line of lines) {
    const trimmedLine = line.trim();
    if (!trimmedLine) continue;

    // Split on Japanese sentence endings or Western sentence endings followed by whitespace/EOL
    const sentences = trimmedLine.split(/(?<=[。！？])|(?<=[.!?])(?=\s|$)/g);
    for (const seg of sentences) {
      const part = seg.trim();
      if (!part) continue;
      // Merge tiny trailing punctuation/bracket fragments into previous chunk
      if (chunks.length > 0 && /^[」』）\)\]。！？.!?]+$/.test(part)) {
        chunks[chunks.length - 1] += part;
        continue;
      }
      pushWithSubSplit(chunks, part, maxChunkLength);
    }
  }

  return chunks.filter((c) => /[\p{L}\p{N}]/u.test(c));
}

export function formatEdgeTtsRate(rate: number): string {
  const pct = Math.max(-50, Math.min(100, Math.round((rate - 1.0) * 100)));
  return `${pct >= 0 ? '+' : ''}${pct}%`;
}

export function formatEdgeTtsPitch(pitch: number): string {
  // Map slider range [0.5 .. 2.0] (1.0 = neutral) to Edge-TTS [-40Hz .. +40Hz]
  // e.g. 1.2 -> +8Hz, 0.5 -> -20Hz, 2.0 -> +40Hz
  const hz = Math.max(-40, Math.min(40, Math.round((pitch - 1.0) * 40)));
  return `${hz >= 0 ? '+' : ''}${hz}Hz`;
}

type TtsRequestStrategy =
  | 'post-json-edge'
  | 'post-json-numeric'
  | 'post-json-edge-nopitch'
  | 'post-plain-edge'
  | 'post-plain-numeric'
  | 'get-edge'
  | 'get-numeric';

const TTS_STRATEGIES: TtsRequestStrategy[] = [
  'post-json-edge',
  'post-json-numeric',
  'post-json-edge-nopitch',
  'post-plain-edge',
  'post-plain-numeric',
  'get-edge',
  'get-numeric',
];

export interface PlayChunksOptions {
  chunks: string[];
  startIndex: number;
  voiceId: string;
  rate: number;
  pitch: number;
  volume: number;
  onChunkStart?: (index: number) => void;
  onComplete?: () => void;
  onError?: (error: Error) => void;
}

export class LocalEdgeTtsPlayer {
  private audioCtx: AudioContext | null = null;
  private currentSource: AudioBufferSourceNode | null = null;
  private currentGain: GainNode | null = null;
  private activeControllers = new Set<AbortController>();
  private prefetchCache = new Map<string, Promise<AudioBuffer>>();
  private sessionId = 0;
  private stopResolve: (() => void) | null = null;
  private workingStrategy: TtsRequestStrategy | null = null;
  private liveVolume = 1.0;
  private isPaused = false;
  private pauseWaiters: Array<() => void> = [];

  private ensureAudioContext(): AudioContext {
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtx();
    }
    return this.audioCtx;
  }

  private async waitIfPaused(sessionId: number): Promise<void> {
    if (!this.isPaused || sessionId !== this.sessionId) return;
    await new Promise<void>((resolve) => {
      this.pauseWaiters.push(resolve);
    });
  }

  private resolvePauseWaiters(): void {
    if (this.pauseWaiters.length === 0) return;
    const waiters = this.pauseWaiters.splice(0, this.pauseWaiters.length);
    for (const resolve of waiters) {
      resolve();
    }
  }

  public getIsPaused(): boolean {
    return this.isPaused;
  }

  public async pause(): Promise<void> {
    this.isPaused = true;
    if (this.audioCtx && this.audioCtx.state === 'running') {
      try {
        await this.audioCtx.suspend();
      } catch {
        // ignore
      }
    }
  }

  public async resume(): Promise<void> {
    this.isPaused = false;
    this.resolvePauseWaiters();
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      try {
        await this.audioCtx.resume();
      } catch {
        // ignore
      }
    }
  }

  public setVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(2, volume));
    this.liveVolume = clamped;
    if (this.currentGain && this.audioCtx) {
      this.currentGain.gain.setValueAtTime(clamped, this.audioCtx.currentTime);
    }
  }

  public stop(): void {
    this.sessionId += 1;
    this.isPaused = false;
    this.resolvePauseWaiters();

    for (const controller of this.activeControllers) {
      try {
        controller.abort();
      } catch {
        // ignore
      }
    }
    this.activeControllers.clear();
    this.prefetchCache.clear();

    if (this.currentSource) {
      try {
        this.currentSource.onended = null;
        this.currentSource.stop(0);
        this.currentSource.disconnect();
      } catch {
        // ignore if already stopped
      }
      this.currentSource = null;
    }

    if (this.currentGain) {
      try {
        this.currentGain.disconnect();
      } catch {
        // ignore
      }
      this.currentGain = null;
    }

    if (this.stopResolve) {
      const resolve = this.stopResolve;
      this.stopResolve = null;
      resolve();
    }
  }

  private async executeStrategy(
    strategy: TtsRequestStrategy,
    text: string,
    voiceId: string,
    rate: number,
    pitch: number,
    signal: AbortSignal
  ): Promise<Response> {
    switch (strategy) {
      case 'post-json-edge':
        return fetch(`${LOCAL_EDGE_TTS_BASE_URL}/tts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            voice: voiceId,
            rate: formatEdgeTtsRate(rate),
            pitch: formatEdgeTtsPitch(pitch),
          }),
          signal,
        });
      case 'post-json-numeric':
        return fetch(`${LOCAL_EDGE_TTS_BASE_URL}/tts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voice: voiceId, rate, pitch }),
          signal,
        });
      case 'post-json-edge-nopitch':
        return fetch(`${LOCAL_EDGE_TTS_BASE_URL}/tts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            voice: voiceId,
            rate: formatEdgeTtsRate(rate),
          }),
          signal,
        });
      case 'post-plain-edge':
        return fetch(`${LOCAL_EDGE_TTS_BASE_URL}/tts`, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify({
            text,
            voice: voiceId,
            rate: formatEdgeTtsRate(rate),
            pitch: formatEdgeTtsPitch(pitch),
          }),
          signal,
        });
      case 'post-plain-numeric':
        return fetch(`${LOCAL_EDGE_TTS_BASE_URL}/tts`, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify({ text, voice: voiceId, rate, pitch }),
          signal,
        });
      case 'get-edge': {
        const params = new URLSearchParams({
          text,
          voice: voiceId,
          rate: formatEdgeTtsRate(rate),
          pitch: formatEdgeTtsPitch(pitch),
        });
        return fetch(`${LOCAL_EDGE_TTS_BASE_URL}/tts?${params.toString()}`, {
          method: 'GET',
          signal,
        });
      }
      case 'get-numeric': {
        const params = new URLSearchParams({
          text,
          voice: voiceId,
          rate: String(rate),
          pitch: String(pitch),
        });
        return fetch(`${LOCAL_EDGE_TTS_BASE_URL}/tts?${params.toString()}`, {
          method: 'GET',
          signal,
        });
      }
    }
  }

  private async requestTtsArrayBuffer(
    text: string,
    voiceId: string,
    rate: number,
    pitch: number,
    signal: AbortSignal
  ): Promise<ArrayBuffer> {
    const order: TtsRequestStrategy[] = this.workingStrategy
      ? [this.workingStrategy, ...TTS_STRATEGIES.filter((s) => s !== this.workingStrategy)]
      : TTS_STRATEGIES;

    let lastError = 'TTS request failed';

    for (const strategy of order) {
      if (signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      try {
        const res = await this.executeStrategy(strategy, text, voiceId, rate, pitch, signal);
        if (!res.ok) {
          const msg = await res.text().catch(() => '');
          lastError = `HTTP ${res.status} (${strategy})${msg ? `: ${msg.slice(0, 120)}` : ''}`;
          continue;
        }
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        const buf = await res.arrayBuffer();
        if (buf.byteLength === 0) {
          lastError = `Empty audio response (${strategy})`;
          continue;
        }
        if (contentType.includes('application/json') || contentType.includes('text/html')) {
          const txt = new TextDecoder().decode(buf).slice(0, 140);
          lastError = `Unexpected ${contentType} (${strategy}): ${txt}`;
          continue;
        }
        this.workingStrategy = strategy;
        return buf;
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
        lastError = err instanceof Error ? `${err.message} (${strategy})` : String(err);
      }
    }

    throw new Error(lastError);
  }

  private getOrFetchAudioBuffer(
    text: string,
    voiceId: string,
    rate: number,
    pitch: number,
    sessionId: number
  ): Promise<AudioBuffer> {
    const cacheKey = `${sessionId}|${voiceId}|${rate}|${pitch}|${text}`;
    const existing = this.prefetchCache.get(cacheKey);
    if (existing) {
      return existing;
    }

    const controller = new AbortController();
    this.activeControllers.add(controller);

    const promise = (async () => {
      try {
        const ctx = this.ensureAudioContext();
        const rawBuffer = await this.requestTtsArrayBuffer(
          text,
          voiceId,
          rate,
          pitch,
          controller.signal
        );
        if (sessionId !== this.sessionId) {
          throw new DOMException('Aborted', 'AbortError');
        }
        return await ctx.decodeAudioData(rawBuffer.slice(0));
      } catch (err) {
        this.prefetchCache.delete(cacheKey);
        throw err;
      } finally {
        this.activeControllers.delete(controller);
      }
    })();

    // Prevent unhandled rejection if prefetched chunk is never awaited due to stop()
    promise.catch(() => {});
    this.prefetchCache.set(cacheKey, promise);
    return promise;
  }

  private prefetchChunk(
    text: string,
    voiceId: string,
    rate: number,
    pitch: number,
    sessionId: number
  ): void {
    if (sessionId !== this.sessionId) return;
    void this.getOrFetchAudioBuffer(text, voiceId, rate, pitch, sessionId);
  }

  public async playChunks(options: PlayChunksOptions): Promise<void> {
    const {
      chunks,
      startIndex,
      voiceId,
      rate,
      pitch,
      volume,
      onChunkStart,
      onComplete,
      onError,
    } = options;

    this.stop();
    const mySession = this.sessionId;
    this.liveVolume = Math.max(0, Math.min(2, volume));

    if (!chunks.length || startIndex >= chunks.length) {
      onComplete?.();
      return;
    }

    try {
      const ctx = this.ensureAudioContext();
      if (!this.isPaused && ctx.state === 'suspended') {
        await ctx.resume();
      }
    } catch (err) {
      if (mySession === this.sessionId) {
        onError?.(err instanceof Error ? err : new Error(String(err)));
      }
      return;
    }

    try {
      for (let i = startIndex; i < chunks.length; i++) {
        if (mySession !== this.sessionId) return;
        await this.waitIfPaused(mySession);
        if (mySession !== this.sessionId) return;

        onChunkStart?.(i);

        const audioBuffer = await this.getOrFetchAudioBuffer(
          chunks[i],
          voiceId,
          rate,
          pitch,
          mySession
        );

        if (mySession !== this.sessionId) return;
        await this.waitIfPaused(mySession);
        if (mySession !== this.sessionId) return;

        const ctx = this.ensureAudioContext();
        if (!this.isPaused && ctx.state === 'suspended') {
          await ctx.resume();
        }
        if (this.isPaused) {
          await this.waitIfPaused(mySession);
          if (ctx.state === 'suspended') {
            await ctx.resume();
          }
        }
        if (mySession !== this.sessionId) return;

        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        source.buffer = audioBuffer;
        gain.gain.value = this.liveVolume;

        source.connect(gain);
        gain.connect(ctx.destination);

        this.currentSource = source;
        this.currentGain = gain;

        const playDone = new Promise<void>((resolve) => {
          this.stopResolve = resolve;
          source.onended = () => {
            if (this.stopResolve === resolve) {
              this.stopResolve = null;
            }
            resolve();
          };
          try {
            source.start(0);
          } catch {
            if (this.stopResolve === resolve) {
              this.stopResolve = null;
            }
            resolve();
          }
        });

        // Prefetch the next chunk in the background once current chunk begins playing
        if (i + 1 < chunks.length) {
          this.prefetchChunk(chunks[i + 1], voiceId, rate, pitch, mySession);
        }

        await playDone;

        // Clean up references after chunk completes
        if (this.currentSource === source) {
          try {
            source.disconnect();
          } catch {
            // ignore
          }
          this.currentSource = null;
        }
        if (this.currentGain === gain) {
          try {
            gain.disconnect();
          } catch {
            // ignore
          }
          this.currentGain = null;
        }

        if (mySession !== this.sessionId) return;
      }

      if (mySession === this.sessionId) {
        this.isPaused = false;
        this.prefetchCache.clear();
        onComplete?.();
      }
    } catch (err: unknown) {
      if (mySession !== this.sessionId) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  }
}
