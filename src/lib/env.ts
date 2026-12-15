/**
 * Leitura centralizada de variáveis de ambiente.
 * As funções "server*" só devem ser chamadas no servidor.
 */

export function publicSupabaseUrl(): string {
  return process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
}

export function publicSupabaseKey(): string {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    ""
  );
}

export function isSupabaseConfigured(): boolean {
  return Boolean(publicSupabaseUrl() && publicSupabaseKey());
}

export function siteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return explicit.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

export class MissingEnvError extends Error {
  constructor(public readonly names: string[]) {
    super(`Variáveis de ambiente ausentes: ${names.join(", ")}`);
  }
}

function required(names: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const n of names) {
    const v = process.env[n];
    if (!v) missing.push(n);
    else out[n] = v;
  }
  if (missing.length) throw new MissingEnvError(missing);
  return out;
}

export function serverSupabaseSecret(): string {
  const v = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!v) throw new MissingEnvError(["SUPABASE_SECRET_KEY"]);
  return v;
}

/** Segredo do servidor que cifra as chaves das sedes (AES-256-GCM). */
export function serverOfficeKeysSecret(): string {
  const v = process.env.OFFICE_KEYS_ENCRYPTION_KEY;
  if (!v || v.length < 16) throw new MissingEnvError(["OFFICE_KEYS_ENCRYPTION_KEY"]);
  return v;
}

/**
 * Deixar as sedes SEM chave própria caírem nas chaves globais (env).
 * SÓ para teste local: NÃO ligue em produção. Em produção, cada sede usa as
 * chaves cadastradas no admin; sem elas, a sede não funciona ("não ativada").
 */
export function allowGlobalKeysFallback(): boolean {
  return process.env.OFFICE_KEYS_FALLBACK_GLOBAL === "1";
}

export function serverAbly(): { apiKey: string } {
  return { apiKey: required(["ABLY_API_KEY"]).ABLY_API_KEY };
}

export function serverLiveKit(): { apiKey: string; apiSecret: string; url: string; httpUrl: string } {
  const e = required(["LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "LIVEKIT_URL"]);
  const url = e.LIVEKIT_URL;
  const httpUrl = url.replace(/^wss:\/\//, "https://").replace(/^ws:\/\//, "http://");
  return { apiKey: e.LIVEKIT_API_KEY, apiSecret: e.LIVEKIT_API_SECRET, url, httpUrl };
}

/** Cloudflare Realtime (SFU): App ID e App Secret; TURN é opcional. */
export function serverCloudflareRealtime(): { appId: string; appSecret: string; turnKeyId: string | null; turnToken: string | null } {
  const e = required(["CF_REALTIME_APP_ID", "CF_REALTIME_APP_SECRET"]);
  return {
    appId: e.CF_REALTIME_APP_ID,
    appSecret: e.CF_REALTIME_APP_SECRET,
    turnKeyId: process.env.CF_TURN_KEY_ID || null,
    turnToken: process.env.CF_TURN_KEY_TOKEN || null,
  };
}

export function isCloudflareRealtimeConfigured(): boolean {
  return Boolean(process.env.CF_REALTIME_APP_ID && process.env.CF_REALTIME_APP_SECRET);
}

export type MediaProvider = "cloudflare" | "livekit";

/**
 * Qual serviço de áudio/vídeo usar: Cloudflare quando configurado, senão LiveKit.
 * - MEDIA_PROVIDER=livekit força a volta para o LiveKit (todas as sedes);
 * - CF_ROLLOUT=test liga o Cloudflare só nas sedes de teste (endereço começando
 *   com "e2e-"), para testar ao vivo sem mexer em quem já usa.
 */
export function mediaProvider(officeSlug?: string): MediaProvider {
  if (process.env.MEDIA_PROVIDER === "livekit") return "livekit";
  if (!isCloudflareRealtimeConfigured()) return "livekit";
  if (process.env.CF_ROLLOUT === "test") return officeSlug?.startsWith("e2e-") ? "cloudflare" : "livekit";
  return "cloudflare";
}

/**
 * Segredo do servidor para assinar passes internos (sala trancada, sessões de
 * mídia). É HMAC só do servidor conferindo os próprios passes — por isso usa um
 * segredo GLOBAL e estável, não as chaves da sede (que agora variam por sede).
 */
export function serverSigningSecret(): string {
  const v =
    process.env.OFFICE_KEYS_ENCRYPTION_KEY ??
    process.env.CF_REALTIME_APP_SECRET ??
    process.env.LIVEKIT_API_SECRET ??
    process.env.SUPABASE_SECRET_KEY ??
    process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!v) throw new MissingEnvError(["OFFICE_KEYS_ENCRYPTION_KEY"]);
  return v;
}

/** Status de configuração (sem expor valores), usado na tela de admin. */
export function integrationStatus() {
  return {
    supabase: isSupabaseConfigured(),
    supabaseSecret: Boolean(process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY),
    ably: Boolean(process.env.ABLY_API_KEY),
    livekit: Boolean(
      process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET && process.env.LIVEKIT_URL,
    ),
    cloudflare: isCloudflareRealtimeConfigured(),
    cloudflareTurn: Boolean(process.env.CF_TURN_KEY_ID && process.env.CF_TURN_KEY_TOKEN),
    officeKeys: Boolean(process.env.OFFICE_KEYS_ENCRYPTION_KEY),
    globalFallback: allowGlobalKeysFallback(),
  };
}
