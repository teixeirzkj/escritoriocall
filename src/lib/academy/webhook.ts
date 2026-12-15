import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Aviso na hora (Comunidade → projeto), item 3 da especificação.
 *
 * A assinatura é HMAC-SHA256(segredo, `${timestamp}.${corpo}`) em hex, no
 * cabeçalho `X-Academy-Signature: sha256=<hex>`, com `X-Academy-Timestamp`.
 * Recusa se o timestamp tiver mais de 5 min (anti-replay). Função PURA, testável.
 */

const TOLERANCE_S = 5 * 60;

export type WebhookEventType = "access.granted" | "access.revoked" | "member.removed";

export interface WebhookEvent {
  id: string;
  type: WebhookEventType;
  feature: string;
  company: { id: string; name?: string };
  sub?: string;
  email?: string;
}

export interface VerifyInput {
  secret: string;
  timestamp: string | null;
  signature: string | null;
  body: string;
  nowSeconds?: number;
}

/** Confere a assinatura e a janela de tempo. true = aceito. */
export function verifyWebhookSignature(input: VerifyInput): boolean {
  const { secret, timestamp, signature, body } = input;
  if (!secret || !timestamp || !signature) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > TOLERANCE_S) return false;

  const hex = signature.startsWith("sha256=") ? signature.slice("sha256=".length) : signature;
  let got: Buffer;
  try {
    got = Buffer.from(hex, "hex");
  } catch {
    return false;
  }
  const expected = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest();
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** Valida a forma do corpo do evento. Devolve null se estiver fora do formato. */
export function parseWebhookEvent(raw: unknown): WebhookEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  const type = e.type;
  if (type !== "access.granted" && type !== "access.revoked" && type !== "member.removed") return null;
  if (typeof e.id !== "string" || !e.id) return null;
  const company = e.company as { id?: unknown; name?: unknown } | undefined;
  if (!company || typeof company.id !== "string" || !company.id) return null;
  return {
    id: e.id,
    type,
    feature: typeof e.feature === "string" ? e.feature : "",
    company: { id: company.id, name: typeof company.name === "string" ? company.name : undefined },
    sub: typeof e.sub === "string" ? e.sub : undefined,
    email: typeof e.email === "string" ? e.email.trim().toLowerCase() : undefined,
  };
}

/** Helper de teste: assina um corpo como a Comunidade faria. */
export function signWebhook(secret: string, timestamp: string, body: string): string {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}
