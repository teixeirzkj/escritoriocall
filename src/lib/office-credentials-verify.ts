import "server-only";
import { RoomServiceClient } from "livekit-server-sdk";
import { cfClient } from "@/lib/cf-realtime";
import type { CloudflareCreds } from "@/lib/office-credentials";
import { ablyRestFor } from "@/lib/realtime/ably-server";

/**
 * Testa uma chave no provedor com uma chamada barata de leitura, para o admin
 * saber na hora se ela funciona. Devolve { ok, error? } — nunca lança.
 */

export type VerifyResult = { ok: boolean; error?: string };

/** Ably: pede 1 item de estatística (autentica a chave). */
export async function verifyAbly(apiKey: string): Promise<VerifyResult> {
  try {
    await ablyRestFor(apiKey).stats({ limit: 1 });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

/** LiveKit: lista as salas (autentica a API key/secret). */
export async function verifyLiveKit(cfg: { httpUrl: string; apiKey: string; apiSecret: string }): Promise<VerifyResult> {
  try {
    await new RoomServiceClient(cfg.httpUrl, cfg.apiKey, cfg.apiSecret).listRooms();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

/** Cloudflare Realtime: cria uma sessão vazia (barato; valida App ID + Secret). */
export async function verifyCloudflare(cfg: CloudflareCreds): Promise<VerifyResult> {
  try {
    await cfClient(cfg).newSession();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

function msg(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.slice(0, 160);
}
