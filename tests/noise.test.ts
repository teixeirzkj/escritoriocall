import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  micConstraints,
  NOISE_ASSETS,
  NOISE_LIB_VERSION,
  noisePrefKey,
  noiseState,
  parseNoisePref,
  rnnoiseSupported,
} from "@/lib/media/noise";

const root = join(__dirname, "..");
const lib = join(root, "node_modules/@sapphi-red/web-noise-suppressor");

describe("supressor de ruído: preferência", () => {
  it("vem ligado por padrão e só desliga com 'off'", () => {
    expect(parseNoisePref(null)).toBe(true);
    expect(parseNoisePref(undefined)).toBe(true);
    expect(parseNoisePref("on")).toBe(true);
    expect(parseNoisePref("lixo")).toBe(true);
    expect(parseNoisePref("off")).toBe(false);
  });

  it("é guardada por pessoa", () => {
    expect(noisePrefKey("a")).not.toBe(noisePrefKey("b"));
  });
});

describe("supressor de ruído: estado do botão", () => {
  const base = { enabled: true, supported: true, failed: false, hasMic: true, processing: false, pending: false };
  it("desligado vence tudo", () => {
    expect(noiseState({ ...base, enabled: false, processing: true })).toBe("off");
  });
  it("sem suporte ou com falha: modo básico", () => {
    expect(noiseState({ ...base, supported: false })).toBe("basic");
    expect(noiseState({ ...base, failed: true })).toBe("basic");
  });
  it("sem microfone: pronto", () => {
    expect(noiseState({ ...base, hasMic: false })).toBe("ready");
  });
  it("filtrando e preparando", () => {
    expect(noiseState({ ...base, processing: true })).toBe("strong");
    expect(noiseState({ ...base, pending: true })).toBe("starting");
  });
});

describe("supressor de ruído: base do navegador", () => {
  it("sempre pede os filtros nativos", () => {
    const c = micConstraints("mic-1");
    expect(c.noiseSuppression).toBe(true);
    expect(c.echoCancellation).toBe(true);
    expect(c.autoGainControl).toBe(true);
    expect(c.deviceId).toEqual({ ideal: "mic-1" });
    expect(micConstraints(null).deviceId).toBeUndefined();
  });

  it("fora do navegador não tenta o RNNoise", () => {
    expect(rnnoiseSupported()).toBe(false);
  });
});

describe("supressor de ruído: arquivos em /public", () => {
  it("são os da versão instalada da biblioteca", () => {
    const pkg = JSON.parse(readFileSync(join(lib, "package.json"), "utf8")) as { version: string };
    expect(pkg.version).toBe(NOISE_LIB_VERSION);
    const pub = (u: string) => readFileSync(join(root, "public", u));
    expect(pub(NOISE_ASSETS.wasm).equals(readFileSync(join(lib, "dist/rnnoise.wasm")))).toBe(true);
    expect(pub(NOISE_ASSETS.simd).equals(readFileSync(join(lib, "dist/rnnoise_simd.wasm")))).toBe(true);
    // Igual ao da biblioteca, sem a linha do source map (e sem ligar para CRLF do Windows).
    const lf = (t: string) => t.replace(/\r\n/g, "\n");
    const worklet = lf(readFileSync(join(lib, "dist/rnnoise/workletProcessor.js"), "utf8")).replace(/\n\/\/# sourceMappingURL=.*\s*$/, "\n");
    expect(lf(pub(NOISE_ASSETS.worklet).toString("utf8"))).toBe(worklet);
  });
});
