/**
 * Supressor de ruído do microfone (parecido com o do Discord).
 *
 * Duas camadas:
 * - Base, sempre ligada: o filtro do próprio navegador (noiseSuppression,
 *   echoCancellation e autoGainControl do getUserMedia).
 * - Camada forte, no botão do menu superior: RNNoise (rede neural da Xiph) em
 *   WebAssembly, rodando numa AudioWorklet (thread de áudio, fora da tela e do
 *   mapa). Grátis, sem servidor e sem custo por minuto: funciona igual no
 *   Cloudflare e no LiveKit. O WASM (~150 KB) só é baixado quando alguém liga o
 *   microfone com o supressor ativo.
 *
 * O áudio passa por: microfone → RNNoise → faixa nova (MediaStreamDestination).
 * Ligar/desligar troca a faixa enviada com replaceTrack (sem renegociar a sala).
 */

import type { AudioProcessorOptions, Track, TrackProcessor } from "livekit-client";

/** Versão da biblioteca copiada para /public (troque junto ao atualizar o pacote). */
export const NOISE_LIB_VERSION = "0.4.2";
const BASE = `/noise/${NOISE_LIB_VERSION}`;
export const NOISE_ASSETS = {
  worklet: `${BASE}/rnnoise-worklet.js`,
  wasm: `${BASE}/rnnoise.wasm`,
  simd: `${BASE}/rnnoise_simd.wasm`,
} as const;

/** Filtro do navegador: base que vale com ou sem o supressor forte. */
export function micConstraints(deviceId?: string | null): MediaTrackConstraints {
  return {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    ...(deviceId ? { deviceId: { ideal: deviceId } } : {}),
  };
}

// -----------------------------------------------------------------------------
// Preferência (por pessoa, neste navegador). Padrão: ligado.
// -----------------------------------------------------------------------------

export const NOISE_PREF_PREFIX = "fredy:supressor-ruido:";

export function noisePrefKey(userId: string): string {
  return `${NOISE_PREF_PREFIX}${userId}`;
}

/** Lê o valor salvo: só "off" desliga (qualquer outra coisa = ligado). */
export function parseNoisePref(v: string | null | undefined): boolean {
  return v !== "off";
}

export function loadNoisePref(userId: string): boolean {
  try {
    return parseNoisePref(window.localStorage.getItem(noisePrefKey(userId)));
  } catch {
    return true;
  }
}

export function saveNoisePref(userId: string, on: boolean) {
  try {
    window.localStorage.setItem(noisePrefKey(userId), on ? "on" : "off");
  } catch {
    /* modo privado: vale só nesta aba */
  }
}

// -----------------------------------------------------------------------------
// Estado mostrado no botão
// -----------------------------------------------------------------------------

/**
 * - strong: RNNoise ativo no microfone;
 * - starting: ligado, preparando (baixando o WASM ou esperando o navegador liberar o áudio);
 * - ready: ligado, entra em ação quando o microfone ligar;
 * - basic: ligado, mas este navegador não roda o RNNoise (fica só o filtro do navegador);
 * - off: desligado pela pessoa (o filtro do navegador continua).
 */
export type NoiseState = "strong" | "starting" | "ready" | "basic" | "off";

export interface NoiseStatus {
  enabled: boolean;
  state: NoiseState;
}

export function noiseState(o: {
  enabled: boolean;
  supported: boolean;
  failed: boolean;
  hasMic: boolean;
  processing: boolean;
  pending: boolean;
}): NoiseState {
  if (!o.enabled) return "off";
  if (!o.supported || o.failed) return "basic";
  if (!o.hasMic) return "ready";
  if (o.processing) return "strong";
  return o.pending ? "starting" : "ready";
}

// -----------------------------------------------------------------------------
// Motor (carregado sob demanda e compartilhado)
// -----------------------------------------------------------------------------

type AudioContextCtor = typeof AudioContext;

function audioContextCtor(): AudioContextCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/** O navegador consegue rodar o RNNoise (AudioWorklet + WebAssembly)? */
export function rnnoiseSupported(): boolean {
  const AC = audioContextCtor();
  if (!AC) return false;
  return (
    typeof WebAssembly === "object" &&
    typeof AudioWorkletNode === "function" &&
    "audioWorklet" in AC.prototype &&
    "createMediaStreamDestination" in AC.prototype
  );
}

type RnnoiseLib = typeof import("@sapphi-red/web-noise-suppressor");

interface Engine {
  lib: RnnoiseLib;
  wasm: ArrayBuffer;
}

let enginePromise: Promise<Engine> | null = null;
const contexts = new Map<string, Promise<AudioContext>>();
const users = new Map<AudioContext, number>();

function loadEngine(): Promise<Engine> {
  enginePromise ??= (async () => {
    const lib = await import("@sapphi-red/web-noise-suppressor");
    const wasm = await lib.loadRnnoise({ url: NOISE_ASSETS.wasm, simdUrl: NOISE_ASSETS.simd });
    if (!wasm.byteLength) throw new Error("rnnoise.wasm vazio");
    return { lib, wasm };
  })().catch((e) => {
    enginePromise = null;
    throw e;
  });
  return enginePromise;
}

/**
 * Contexto de áudio do supressor. O RNNoise trabalha em 48 kHz; se o navegador não
 * aceitar misturar taxas (Firefox com placa de som em 44,1 kHz), usa a taxa do aparelho.
 */
function getContext(kind: "48k" | "device"): Promise<AudioContext> {
  let p = contexts.get(kind);
  if (!p) {
    p = (async () => {
      const AC = audioContextCtor();
      if (!AC) throw new Error("sem AudioContext");
      const ctx =
        kind === "48k" ? new AC({ sampleRate: 48000, latencyHint: "interactive" }) : new AC({ latencyHint: "interactive" });
      try {
        await ctx.audioWorklet.addModule(NOISE_ASSETS.worklet);
      } catch (e) {
        void ctx.close().catch(() => {});
        throw e;
      }
      return ctx;
    })();
    p.catch(() => contexts.delete(kind));
    contexts.set(kind, p);
  }
  return p;
}

/** Libera o áudio do supressor depois de um clique/tecla (regra de autoplay dos navegadores). */
export function resumeNoiseAudio() {
  for (const p of contexts.values()) {
    void p.then((ctx) => (users.get(ctx) && ctx.state === "suspended" ? ctx.resume() : undefined)).catch(() => {});
  }
}

async function retain(ctx: AudioContext) {
  users.set(ctx, (users.get(ctx) ?? 0) + 1);
  if (ctx.state !== "suspended") return;
  // Sem clique ainda o navegador pode não liberar: não espera para sempre.
  await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
}

function release(ctx: AudioContext) {
  const n = (users.get(ctx) ?? 1) - 1;
  if (n > 0) users.set(ctx, n);
  else {
    users.delete(ctx);
    // Nenhum microfone usando: pausa a thread de áudio (economiza CPU).
    if (ctx.state === "running") void ctx.suspend().catch(() => {});
  }
}

export interface NoisePipeline {
  /** Faixa filtrada, para enviar no lugar da original. */
  readonly track: MediaStreamTrack;
  /** O áudio está rodando? (antes do primeiro clique o navegador pode segurá-lo) */
  readonly running: boolean;
  /** Avisa quando o áudio começar a rodar (se ainda não estiver). Devolve o cancelamento. */
  onRunning(cb: () => void): () => void;
  destroy(): void;
}

const WARMUP_MS = 150;

/** Monta microfone → RNNoise → faixa nova. Lança erro se não der (aí fica só o filtro do navegador). */
export async function createNoisePipeline(raw: MediaStreamTrack): Promise<NoisePipeline> {
  if (!rnnoiseSupported()) throw new Error("RNNoise não suportado");
  const engine = await loadEngine();
  let ctx = await getContext("48k");
  let src: MediaStreamAudioSourceNode;
  try {
    src = ctx.createMediaStreamSource(new MediaStream([raw]));
  } catch (e) {
    const dev = await getContext("device");
    if (dev.sampleRate !== 48000 && dev.sampleRate !== 44100) throw e;
    ctx = dev;
    src = ctx.createMediaStreamSource(new MediaStream([raw]));
  }
  const node = new engine.lib.RnnoiseWorkletNode(ctx, { maxChannels: 1, wasmBinary: engine.wasm });
  // Mono: o RNNoise filtra um canal; estéreo vira mono antes de entrar.
  node.channelCount = 1;
  node.channelCountMode = "explicit";
  node.channelInterpretation = "speakers";
  const dest = ctx.createMediaStreamDestination();
  dest.channelCount = 1;
  src.connect(node);
  node.connect(dest);
  const track = dest.stream.getAudioTracks()[0];
  if (!track) {
    src.disconnect();
    node.destroy();
    throw new Error("sem faixa de saída");
  }
  await retain(ctx);
  // O RNNoise compila o WASM na thread de áudio: espera um instante antes de usar a faixa.
  if (ctx.state === "running") await new Promise((r) => setTimeout(r, WARMUP_MS));

  let destroyed = false;
  const c = ctx;
  return {
    track,
    get running() {
      return !destroyed && c.state === "running";
    },
    onRunning(cb) {
      if (c.state === "running") {
        cb();
        return () => {};
      }
      let timer = 0;
      const h = () => {
        if (c.state !== "running" || destroyed) return;
        c.removeEventListener("statechange", h);
        timer = window.setTimeout(() => !destroyed && cb(), WARMUP_MS);
      };
      c.addEventListener("statechange", h);
      return () => {
        c.removeEventListener("statechange", h);
        window.clearTimeout(timer);
      };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      try {
        src.disconnect();
        node.disconnect();
      } catch {
        /* ignora */
      }
      node.destroy();
      track.stop();
      release(c);
    },
  };
}

/**
 * Controla o supressor num microfone: recebe a faixa do microfone, decide se envia ela
 * ou a filtrada e troca a enviada pelo `send` (replaceTrack, sem renegociar).
 * Ligar/desligar várias vezes seguidas é seguro: só vale o último pedido.
 */
/** Quanto tempo o filtro continua aquecido depois de desligado (religar vale na hora). */
const KEEP_WARM_MS = 60_000;

export class MicNoiseController {
  private on = true;
  private failed = false;
  private raw: MediaStreamTrack | null = null;
  private sent: MediaStreamTrack | null = null;
  private cur: { raw: MediaStreamTrack; pipe: NoisePipeline } | null = null;
  private seq = 0;
  private wait: (() => void) | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly o: {
      /** Passa a enviar esta faixa (a do microfone ou a filtrada). */
      send: (track: MediaStreamTrack) => Promise<void>;
      /** O estado do botão mudou. */
      onChange: (s: NoiseStatus) => void;
    },
  ) {}

  get enabled() {
    return this.on;
  }

  status(): NoiseStatus {
    const hasMic = Boolean(this.raw && this.raw.readyState !== "ended");
    const processing = Boolean(this.cur && this.sent === this.cur.pipe.track);
    return {
      enabled: this.on,
      state: noiseState({
        enabled: this.on,
        supported: rnnoiseSupported(),
        failed: this.failed,
        hasMic,
        processing,
        pending: hasMic && !processing,
      }),
    };
  }

  private changed() {
    this.o.onChange(this.status());
  }

  private async send(track: MediaStreamTrack) {
    this.sent = track;
    await this.o.send(track);
  }

  /** Preferência lida/alterada. Ligar de novo tenta outra vez, mesmo se tinha falhado. */
  setEnabled(on: boolean): Promise<void> {
    this.on = on;
    if (on) this.failed = false;
    this.changed();
    return this.apply();
  }

  /** Microfone novo (ou nenhum). A faixa crua vai na hora; a filtrada entra logo depois. */
  async setMic(raw: MediaStreamTrack | null): Promise<void> {
    this.raw = raw;
    if (raw && this.sent !== raw && (!this.cur || this.cur.raw !== raw)) await this.send(raw);
    return this.apply();
  }

  private async apply(): Promise<void> {
    const seq = ++this.seq;
    this.wait?.();
    this.wait = null;
    const live = this.raw && this.raw.readyState !== "ended" ? this.raw : null;
    const want = Boolean(live) && this.on && rnnoiseSupported() && !this.failed;
    const cur = this.cur;
    if (cur && (cur.raw !== live || this.failed || !rnnoiseSupported())) {
      this.dropFilter();
      // Volta para o microfone antes de desmontar o filtro (sem buraco no áudio).
      if (live) await this.send(live);
      cur.pipe.destroy();
    } else if (cur && !want) {
      // Desligado pela pessoa: envia o microfone direto, mas mantém o filtro aquecido por
      // um tempo (religar vale na hora, sem o RNNoise reaprender o ruído do ambiente).
      if (live) await this.send(live);
      clearTimeout(this.idleTimer);
      this.idleTimer = setTimeout(() => {
        if (this.cur === cur && this.sent !== cur.pipe.track) {
          this.dropFilter();
          cur.pipe.destroy();
        }
      }, KEEP_WARM_MS);
    }
    if (!want || !live) return this.changed();
    clearTimeout(this.idleTimer);
    if (!this.cur) {
      this.changed();
      let pipe: NoisePipeline;
      try {
        pipe = await createNoisePipeline(live);
      } catch (e) {
        console.warn("[supressor de ruído] usando só o filtro do navegador:", e);
        if (seq === this.seq) this.failed = true;
        return this.changed();
      }
      if (seq !== this.seq || this.raw !== live || !this.on) {
        pipe.destroy();
        return;
      }
      this.cur = { raw: live, pipe };
    }
    const { pipe } = this.cur;
    if (pipe.running) await this.send(pipe.track);
    else {
      // O navegador segura o áudio até o primeiro clique: até lá vai o microfone (filtro do navegador).
      this.wait = pipe.onRunning(() => {
        if (this.cur?.pipe === pipe && seq === this.seq) void this.send(pipe.track).then(() => this.changed());
      });
    }
    if (seq === this.seq) this.changed();
  }

  private dropFilter() {
    clearTimeout(this.idleTimer);
    this.cur = null;
  }

  /** Desmonta tudo (saiu do escritório). Pode ser usado de novo depois. */
  reset() {
    clearTimeout(this.idleTimer);
    this.seq++;
    this.wait?.();
    this.wait = null;
    this.cur?.pipe.destroy();
    this.cur = null;
    this.raw = null;
    this.sent = null;
  }
}

/** Contexto de áudio que o LiveKit exige na faixa antes de aceitar um processador. */
export function noiseAudioContext(): Promise<AudioContext> {
  return getContext("48k");
}

/** RNNoise como processador de áudio do LiveKit (sede usando o LiveKit como reserva). */
export class RnnoiseTrackProcessor implements TrackProcessor<Track.Kind.Audio, AudioProcessorOptions> {
  name = "rnnoise";
  processedTrack?: MediaStreamTrack;
  private pipe: NoisePipeline | null = null;

  get running(): boolean {
    return Boolean(this.pipe?.running);
  }

  async init(opts: AudioProcessorOptions) {
    this.pipe?.destroy();
    this.pipe = await createNoisePipeline(opts.track);
    this.processedTrack = this.pipe.track;
  }

  restart(opts: AudioProcessorOptions) {
    return this.init(opts);
  }

  async destroy() {
    this.pipe?.destroy();
    this.pipe = null;
    this.processedTrack = undefined;
  }
}
