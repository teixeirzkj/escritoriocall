import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { serverOfficeKeysSecret } from "@/lib/env";

/**
 * Cifra/decifra os segredos das sedes (chaves do Ably, Cloudflare e LiveKit)
 * com AES-256-GCM. A chave de 32 bytes vem de OFFICE_KEYS_ENCRYPTION_KEY
 * (segredo do servidor) derivada por SHA-256 — aceita qualquer comprimento de
 * passphrase. O valor cifrado NUNCA vai para o navegador; só mostramos os 4
 * últimos caracteres (ver last4).
 *
 * Formato do texto cifrado: "v1.<iv>.<tag>.<dados>" (cada parte em base64url).
 */

const PREFIX = "v1";

function key(): Buffer {
  // SHA-256 da passphrase => 32 bytes exatos para o AES-256.
  return createHash("sha256").update(serverOfficeKeysSecret()).digest();
}

/** Cifra um segredo (texto claro). Devolve a string "v1.iv.tag.dados". */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIX, iv.toString("base64url"), tag.toString("base64url"), data.toString("base64url")].join(".");
}

/** Decifra o que encryptSecret gerou. Lança se o texto foi adulterado/estragado. */
export function decryptSecret(blob: string): string {
  const parts = blob.split(".");
  if (parts.length !== 4 || parts[0] !== PREFIX) throw new Error("Formato de segredo inválido");
  const iv = Buffer.from(parts[1], "base64url");
  const tag = Buffer.from(parts[2], "base64url");
  const data = Buffer.from(parts[3], "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

/** Os 4 últimos caracteres de um segredo (para mostrar na tela sem vazar o resto). */
export function last4(plain: string): string {
  return plain.slice(-4);
}
