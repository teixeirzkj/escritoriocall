import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verificação do link de entrada da Comunidade (Academy Connect v1).
 *
 * O link é um JWT HS256 assinado com ACADEMY_CONNECT_SECRET. Esta função é PURA
 * (recebe o segredo, os slugs aceitos e o "agora") para ser testável sem rede
 * nem banco: valida assinatura, iss, aud, exp (com 30 s de tolerância) e os
 * campos que o resto do fluxo precisa. Quem consome o jti (uso único) é o
 * chamador — aqui só devolvemos o payload já conferido.
 */

export const ACADEMY_ISSUER = "academy.teteatete.com.br";

/** Tolerância de relógio para o exp (segundos). */
const CLOCK_SKEW_S = 30;

export type AcademyRole = "MANAGER" | "ATTENDANT";

export interface AcademyPayload {
  iss: string;
  aud: string;
  sub: string;
  jti: string;
  iat: number;
  exp: number;
  email: string;
  name: string;
  role: AcademyRole;
  company: { id: string; name: string };
  community?: string;
  feature: string;
}

export type AcademyTokenCode =
  | "bad_format"
  | "bad_alg"
  | "bad_signature"
  | "expired"
  | "bad_iss"
  | "bad_aud"
  | "missing_claims";

export class AcademyTokenError extends Error {
  constructor(public readonly code: AcademyTokenCode, message: string) {
    super(message);
    this.name = "AcademyTokenError";
  }
}

function b64urlToBuf(s: string): Buffer {
  return Buffer.from(s, "base64url");
}

function b64urlJson(s: string): unknown {
  return JSON.parse(b64urlToBuf(s).toString("utf8"));
}

interface VerifyOptions {
  /** Slugs aceitos no claim `aud` (ex.: escritorio-virtual, escritorio-virtual-duda). */
  audiences: string[];
  secret: string;
  /** "Agora" em segundos (epoch). Injetável para teste; padrão = relógio real. */
  nowSeconds?: number;
}

/**
 * Confere o token e devolve o payload. Lança AcademyTokenError (com `code`) em
 * qualquer problema — o chamador decide a página de erro.
 */
export function verifyAcademyToken(token: string, opts: VerifyOptions): AcademyPayload {
  const now = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!opts.secret) throw new AcademyTokenError("bad_signature", "Segredo de integração ausente.");

  const parts = token.split(".");
  if (parts.length !== 3) throw new AcademyTokenError("bad_format", "Token malformado.");
  const [headerB64, payloadB64, signatureB64] = parts;

  let header: { alg?: string; typ?: string };
  let payload: Partial<AcademyPayload>;
  try {
    header = b64urlJson(headerB64) as { alg?: string };
    payload = b64urlJson(payloadB64) as Partial<AcademyPayload>;
  } catch {
    throw new AcademyTokenError("bad_format", "Token malformado.");
  }

  if (header.alg !== "HS256") throw new AcademyTokenError("bad_alg", "Algoritmo de assinatura não aceito.");

  // Assinatura: HMAC-SHA256 sobre "header.payload", comparação de tempo constante.
  const expected = createHmac("sha256", opts.secret).update(`${headerB64}.${payloadB64}`).digest();
  const got = b64urlToBuf(signatureB64);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) {
    throw new AcademyTokenError("bad_signature", "Assinatura inválida.");
  }

  if (payload.iss !== ACADEMY_ISSUER) throw new AcademyTokenError("bad_iss", "Emissor inválido.");
  if (typeof payload.aud !== "string" || !opts.audiences.includes(payload.aud)) {
    throw new AcademyTokenError("bad_aud", "Este link não é deste projeto.");
  }
  if (typeof payload.exp !== "number" || now > payload.exp + CLOCK_SKEW_S) {
    throw new AcademyTokenError("expired", "Este link expirou.");
  }

  // Campos obrigatórios para o resto do fluxo.
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const role = payload.role;
  if (
    !payload.sub ||
    !payload.jti ||
    !email ||
    !payload.company?.id ||
    !payload.company?.name ||
    typeof payload.feature !== "string" ||
    (role !== "MANAGER" && role !== "ATTENDANT")
  ) {
    throw new AcademyTokenError("missing_claims", "Token incompleto.");
  }

  return {
    iss: payload.iss,
    aud: payload.aud,
    sub: String(payload.sub),
    jti: String(payload.jti),
    iat: Number(payload.iat ?? 0),
    exp: payload.exp,
    email,
    name: typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : email.split("@")[0],
    role,
    company: { id: String(payload.company.id), name: String(payload.company.name) },
    community: typeof payload.community === "string" ? payload.community : undefined,
    feature: payload.feature,
  };
}

/** Helper de teste/uso interno: assina um token HS256 no mesmo formato da Comunidade. */
export function signAcademyToken(payload: Record<string, unknown>, secret: string): string {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o), "utf8").toString("base64url");
  const head = enc({ alg: "HS256", typ: "JWT" });
  const body = enc(payload);
  const sig = createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}
