import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { HttpError } from "@/lib/auth";
import { serverSigningSecret } from "@/lib/env";
import type { CloudflareCreds } from "@/lib/office-credentials";

/**
 * Cloudflare Realtime (SFU): chamadas à API com o App Secret DA SEDE (só no
 * servidor) e os passes de sessão que ligam cada sessão de mídia a uma pessoa,
 * sede e sala. A config (appId/appSecret/TURN) vem das chaves da sede.
 */

const API = "https://rtc.live.cloudflare.com/v1";

export interface SessionDescription {
  type: "offer" | "answer";
  sdp: string;
}

export interface CfTrackResult {
  location?: "local" | "remote";
  mid?: string;
  trackName?: string;
  sessionId?: string;
  errorCode?: string;
  errorDescription?: string;
}

export interface CfTracksResponse {
  requiresImmediateRenegotiation?: boolean;
  sessionDescription?: SessionDescription;
  tracks?: CfTrackResult[];
  errorCode?: string;
  errorDescription?: string;
}

async function call<T>(cfg: CloudflareCreds, method: "GET" | "POST" | "PUT", path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}/apps/${cfg.appId}${path}`, {
    method,
    headers: { Authorization: `Bearer ${cfg.appSecret}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { errorCode: "bad_response", errorDescription: text.slice(0, 200) };
  }
  const err = json as { errorCode?: string; errorDescription?: string };
  if (!res.ok || (err.errorCode && !(json as CfTracksResponse).tracks)) {
    console.error("[cf-realtime]", method, path.replace(/sessions\/[^/]+/, "sessions/…"), res.status, err.errorCode, err.errorDescription);
    // O código do Cloudflare ajuda a diagnosticar (não é segredo).
    const code = [err.errorCode, err.errorDescription].filter(Boolean).join(": ").slice(0, 160) || String(res.status);
    throw new HttpError(502, `Falha no servidor de áudio/vídeo (${code}). Tente de novo.`);
  }
  return json as T;
}

/** Cliente da API do Cloudflare Realtime para as chaves de UMA sede. */
export function cfClient(cfg: CloudflareCreds) {
  return {
    newSession: () => call<{ sessionId: string }>(cfg, "POST", "/sessions/new"),
    pushTracks: (sessionId: string, offer: SessionDescription, tracks: { mid: string; trackName: string }[]) =>
      call<CfTracksResponse>(cfg, "POST", `/sessions/${sessionId}/tracks/new`, {
        sessionDescription: offer,
        tracks: tracks.map((t) => ({ location: "local", mid: t.mid, trackName: t.trackName })),
      }),
    pullTracks: (
      sessionId: string,
      tracks: { sessionId: string; trackName: string; simulcast?: { preferredRid: string } }[],
    ) =>
      call<CfTracksResponse>(cfg, "POST", `/sessions/${sessionId}/tracks/new`, {
        tracks: tracks.map((t) => ({
          location: "remote",
          sessionId: t.sessionId,
          trackName: t.trackName,
          ...(t.simulcast
            ? { simulcast: { preferredRid: t.simulcast.preferredRid, priorityOrdering: "asciibetical", ridNotAvailable: "asciibetical" } }
            : {}),
        })),
      }),
    renegotiate: (sessionId: string, answer: SessionDescription) =>
      call<CfTracksResponse>(cfg, "PUT", `/sessions/${sessionId}/renegotiate`, { sessionDescription: answer }),
    closeTracks: (sessionId: string, mids: string[], offer: SessionDescription | null) =>
      call<CfTracksResponse>(cfg, "PUT", `/sessions/${sessionId}/tracks/close`, {
        tracks: mids.map((mid) => ({ mid })),
        ...(offer ? { sessionDescription: offer, force: false } : { force: true }),
      }),
    updateTracks: (
      sessionId: string,
      tracks: { sessionId: string; trackName: string; mid: string; preferredRid: string }[],
    ) =>
      call<CfTracksResponse>(cfg, "PUT", `/sessions/${sessionId}/tracks/update`, {
        tracks: tracks.map((t) => ({
          location: "remote",
          sessionId: t.sessionId,
          trackName: t.trackName,
          mid: t.mid,
          simulcast: { preferredRid: t.preferredRid, priorityOrdering: "asciibetical", ridNotAvailable: "asciibetical" },
        })),
      }),
  };
}
export type CfClient = ReturnType<typeof cfClient>;

/** Servidores STUN/TURN para o navegador (TURN só se a sede tiver chave de TURN). */
export async function iceServers(cfg: CloudflareCreds): Promise<RTCIceServer[]> {
  const stun: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];
  if (!cfg.turnKeyId || !cfg.turnToken) return stun;
  try {
    const res = await fetch(`${API}/turn/keys/${cfg.turnKeyId}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.turnToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: 43_200 }),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(String(res.status));
    const json = (await res.json()) as { iceServers?: { urls: string | string[]; username?: string; credential?: string }[] };
    const list = (json.iceServers ?? []).map((s) => ({
      ...s,
      // A porta 53 costuma travar no navegador.
      urls: (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u) => !/:53(\?|$)/.test(u)),
    }));
    return list.length ? list : stun;
  } catch (e) {
    console.error("[cf-turn]", e instanceof Error ? e.message : e);
    return stun;
  }
}

// ---------------------------------------------------------------------------
// Passe da sessão de mídia: "<dados base64url>.<assinatura>"
// ---------------------------------------------------------------------------

export interface RtcClaims {
  /** id da sessão no Cloudflare */
  s: string;
  /** sede */
  o: string;
  /** sala de reunião (null = proximidade) */
  r: string | null;
  /** pessoa */
  u: string;
  /** expira em (ms) */
  e: number;
}

const TICKET_TTL_MS = 12 * 60 * 60 * 1000;

function sig(data: string) {
  return createHmac("sha256", serverSigningSecret()).update(`rtc:${data}`).digest("base64url");
}

export function issueRtcTicket(c: Omit<RtcClaims, "e">): string {
  const data = Buffer.from(JSON.stringify({ ...c, e: Date.now() + TICKET_TTL_MS })).toString("base64url");
  return `${data}.${sig(data)}`;
}

export function verifyRtcTicket(ticket: string | undefined | null): RtcClaims | null {
  if (!ticket || ticket.length > 600) return null;
  const [data, s] = ticket.split(".");
  if (!data || !s) return null;
  const want = Buffer.from(sig(data));
  const got = Buffer.from(s);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const c = JSON.parse(Buffer.from(data, "base64url").toString()) as RtcClaims;
    if (typeof c.s !== "string" || typeof c.o !== "string" || typeof c.u !== "string" || c.e < Date.now()) return null;
    return c;
  } catch {
    return null;
  }
}
