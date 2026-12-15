import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Cookie de sessão do convidado: httpOnly, assinado (HMAC-SHA256) com o segredo
 * do servidor. Guarda só o id da linha em office_guests — nada sensível. O
 * servidor sempre reconfere no banco (status approved + link válido) antes de
 * liberar qualquer acesso; o cookie só diz "este navegador é este convidado".
 *
 * Funções puras (recebem o segredo) para serem testáveis sem env. Formato:
 * "<guestId>.<assinatura base64url>".
 */

export const GUEST_COOKIE = "ev_guest";

/** Prefixo do clientId (Ably) / identity (mídia) de um convidado. */
const GUEST_PREFIX = "guest:";

/** clientId usado na presença/Ably/mídia para um convidado (não é um uuid de conta). */
export function guestClientId(guestId: string): string {
  return `${GUEST_PREFIX}${guestId}`;
}

export function isGuestClientId(id: string): boolean {
  return id.startsWith(GUEST_PREFIX);
}

export function guestIdFromClientId(clientId: string): string | null {
  return clientId.startsWith(GUEST_PREFIX) ? clientId.slice(GUEST_PREFIX.length) : null;
}

function sign(guestId: string, secret: string): string {
  return createHmac("sha256", secret).update(`guest:${guestId}`).digest("base64url");
}

/** Monta o valor do cookie assinado. */
export function signGuestCookie(guestId: string, secret: string): string {
  return `${guestId}.${sign(guestId, secret)}`;
}

/** Confere o cookie e devolve o id do convidado, ou null se inválido/adulterado. */
export function verifyGuestCookie(value: string | undefined | null, secret: string): string | null {
  if (!value) return null;
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const guestId = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  if (!guestId || !sig) return null;
  const want = Buffer.from(sign(guestId, secret));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  return guestId;
}
