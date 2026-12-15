import "server-only";
import { HttpError } from "@/lib/auth";
import { decryptSecret, encryptSecret } from "@/lib/crypto/office-keys";
import { allowGlobalKeysFallback, type MediaProvider } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * Chaves de cada sede (Ably + Cloudflare/LiveKit), lidas da tabela
 * office_credentials com a chave secreta do Supabase e decifradas aqui no
 * servidor. NUNCA devolvemos segredo ao navegador.
 *
 * Uma sede está "ativada" quando tem a chave do Ably E um serviço de mídia
 * completo (Cloudflare ou LiveKit). Sem isso, as rotas lançam
 * OfficeNotActivatedError e a sede não funciona — nunca cai nas chaves globais
 * (salvo OFFICE_KEYS_FALLBACK_GLOBAL=1, que é só para teste local).
 */

export const NOT_ACTIVATED_MESSAGE = "Este escritório ainda não foi ativado. Fale com o administrador.";

export class OfficeNotActivatedError extends HttpError {
  constructor() {
    super(503, NOT_ACTIVATED_MESSAGE);
  }
}

export interface CloudflareCreds {
  appId: string;
  appSecret: string;
  turnKeyId: string | null;
  turnToken: string | null;
}
export interface LiveKitCreds {
  url: string;
  httpUrl: string;
  apiKey: string;
  apiSecret: string;
}
export interface OfficeMediaCreds {
  provider: MediaProvider;
  cloudflare?: CloudflareCreds;
  livekit?: LiveKitCreds;
}

interface CredsRow {
  media_provider: MediaProvider | null;
  ably_key_cipher: string | null;
  cf_app_id: string | null;
  cf_app_secret_cipher: string | null;
  cf_turn_key_id: string | null;
  cf_turn_token_cipher: string | null;
  livekit_url: string | null;
  livekit_api_key: string | null;
  livekit_api_secret_cipher: string | null;
}

const ROW_COLUMNS =
  "media_provider, ably_key_cipher, cf_app_id, cf_app_secret_cipher, cf_turn_key_id, cf_turn_token_cipher, livekit_url, livekit_api_key, livekit_api_secret_cipher";

async function loadRow(officeId: string): Promise<CredsRow | null> {
  const { data } = await supabaseAdmin().from("office_credentials").select(ROW_COLUMNS).eq("office_id", officeId).maybeSingle();
  if (data) return data as CredsRow;
  return seedLegacyOffice(officeId);
}

/**
 * Sedes que já existiam antes das SEDES (decisão do dono, docs/decisao-chaves-iniciais.md):
 * continuam com as chaves que a plataforma já usava. LEGACY_OFFICE_IDS (secret do Worker,
 * ids separados por vírgula) lista essas sedes; na primeira leitura sem linha, as chaves
 * globais atuais são cifradas e gravadas como chaves da sede. Sedes novas não estão na
 * lista e nunca recebem as chaves globais.
 */
async function seedLegacyOffice(officeId: string): Promise<CredsRow | null> {
  const legacy = (process.env.LEGACY_OFFICE_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!legacy.includes(officeId)) return null;
  const ably = process.env.ABLY_API_KEY;
  if (!ably) return null;
  const last4 = (v: string) => v.slice(-4);
  let media: Record<string, string | null> | null = null;
  const cfId = process.env.CF_REALTIME_APP_ID;
  const cfSecret = process.env.CF_REALTIME_APP_SECRET;
  const turnToken = process.env.CF_TURN_KEY_TOKEN || null;
  if (cfId && cfSecret) {
    media = {
      media_provider: "cloudflare",
      cf_app_id: cfId,
      cf_app_secret_cipher: encryptSecret(cfSecret),
      cf_app_secret_last4: last4(cfSecret),
      cf_turn_key_id: process.env.CF_TURN_KEY_ID || null,
      cf_turn_token_cipher: turnToken ? encryptSecret(turnToken) : null,
      cf_turn_token_last4: turnToken ? last4(turnToken) : null,
    };
  } else if (process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET) {
    media = {
      media_provider: "livekit",
      livekit_url: process.env.LIVEKIT_URL,
      livekit_api_key: process.env.LIVEKIT_API_KEY,
      livekit_api_secret_cipher: encryptSecret(process.env.LIVEKIT_API_SECRET),
      livekit_api_secret_last4: last4(process.env.LIVEKIT_API_SECRET),
    };
  }
  if (!media) return null;
  const sb = supabaseAdmin();
  // ignoreDuplicates: duas leituras ao mesmo tempo não sobrescrevem nada.
  await sb
    .from("office_credentials")
    .upsert({ office_id: officeId, ably_key_cipher: encryptSecret(ably), ably_key_last4: last4(ably), ...media }, { onConflict: "office_id", ignoreDuplicates: true });
  const { data } = await sb.from("office_credentials").select(ROW_COLUMNS).eq("office_id", officeId).maybeSingle();
  return (data as CredsRow | null) ?? null;
}

function httpUrlOf(wss: string): string {
  return wss.replace(/^wss:\/\//, "https://").replace(/^ws:\/\//, "http://");
}

// --- Fallback global (SÓ teste local) --------------------------------------

function globalAblyKey(): string | null {
  return allowGlobalKeysFallback() ? process.env.ABLY_API_KEY || null : null;
}

function globalMedia(): OfficeMediaCreds | null {
  if (!allowGlobalKeysFallback()) return null;
  if (process.env.CF_REALTIME_APP_ID && process.env.CF_REALTIME_APP_SECRET) {
    return {
      provider: "cloudflare",
      cloudflare: {
        appId: process.env.CF_REALTIME_APP_ID,
        appSecret: process.env.CF_REALTIME_APP_SECRET,
        turnKeyId: process.env.CF_TURN_KEY_ID || null,
        turnToken: process.env.CF_TURN_KEY_TOKEN || null,
      },
    };
  }
  if (process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET) {
    return {
      provider: "livekit",
      livekit: {
        url: process.env.LIVEKIT_URL,
        httpUrl: httpUrlOf(process.env.LIVEKIT_URL),
        apiKey: process.env.LIVEKIT_API_KEY,
        apiSecret: process.env.LIVEKIT_API_SECRET,
      },
    };
  }
  return null;
}

// --- Decifra uma linha em configs utilizáveis -------------------------------

function ablyFromRow(row: CredsRow | null): string | null {
  if (row?.ably_key_cipher) {
    try {
      return decryptSecret(row.ably_key_cipher);
    } catch {
      return null;
    }
  }
  return null;
}

function mediaFromRow(row: CredsRow | null): OfficeMediaCreds | null {
  if (!row?.media_provider) return null;
  try {
    if (row.media_provider === "cloudflare" && row.cf_app_id && row.cf_app_secret_cipher) {
      return {
        provider: "cloudflare",
        cloudflare: {
          appId: row.cf_app_id,
          appSecret: decryptSecret(row.cf_app_secret_cipher),
          turnKeyId: row.cf_turn_key_id || null,
          turnToken: row.cf_turn_token_cipher ? decryptSecret(row.cf_turn_token_cipher) : null,
        },
      };
    }
    if (row.media_provider === "livekit" && row.livekit_url && row.livekit_api_key && row.livekit_api_secret_cipher) {
      return {
        provider: "livekit",
        livekit: {
          url: row.livekit_url,
          httpUrl: httpUrlOf(row.livekit_url),
          apiKey: row.livekit_api_key,
          apiSecret: decryptSecret(row.livekit_api_secret_cipher),
        },
      };
    }
  } catch {
    return null;
  }
  return null;
}

/** Segredos decifrados já cadastrados (para o admin manter o que não reenviou). */
export async function currentSecrets(officeId: string): Promise<{
  ablyKey: string | null;
  cfAppSecret: string | null;
  cfTurnToken: string | null;
  livekitSecret: string | null;
}> {
  const { data } = await supabaseAdmin()
    .from("office_credentials")
    .select("ably_key_cipher, cf_app_secret_cipher, cf_turn_token_cipher, livekit_api_secret_cipher")
    .eq("office_id", officeId)
    .maybeSingle();
  const r = (data ?? {}) as Record<string, string | null>;
  const dec = (c: string | null) => {
    if (!c) return null;
    try {
      return decryptSecret(c);
    } catch {
      return null;
    }
  };
  return {
    ablyKey: dec(r.ably_key_cipher),
    cfAppSecret: dec(r.cf_app_secret_cipher),
    cfTurnToken: dec(r.cf_turn_token_cipher),
    livekitSecret: dec(r.livekit_api_secret_cipher),
  };
}

// --- API pública ------------------------------------------------------------

/** Chave do Ably da sede. Lança OfficeNotActivatedError se faltar. */
export async function officeAblyKey(officeId: string): Promise<string> {
  const key = ablyFromRow(await loadRow(officeId)) ?? globalAblyKey();
  if (!key) throw new OfficeNotActivatedError();
  return key;
}

/** Config do serviço de mídia da sede. Lança OfficeNotActivatedError se faltar. */
export async function officeMedia(officeId: string): Promise<OfficeMediaCreds> {
  const media = mediaFromRow(await loadRow(officeId)) ?? globalMedia();
  if (!media) throw new OfficeNotActivatedError();
  return media;
}

export interface OfficeActivation {
  ably: boolean;
  /** Serviço de mídia pronto (chaves completas), ou null. */
  provider: MediaProvider | null;
  /** Ably + mídia prontos: a sede funciona. */
  activated: boolean;
}

/** Status de ativação (sem decifrar nada sensível para fora). Uma leitura só. */
export async function officeActivation(officeId: string): Promise<OfficeActivation> {
  const row = await loadRow(officeId);
  const ably = Boolean(ablyFromRow(row) ?? globalAblyKey());
  const media = mediaFromRow(row) ?? globalMedia();
  return { ably, provider: media?.provider ?? null, activated: ably && media !== null };
}

// --- Status para a tela do admin (sem segredos: só "tem?" e os 4 últimos) ---

export interface OfficeCredentialsStatus {
  provider: MediaProvider | null;
  ably: { set: boolean; last4: string | null; verifiedAt: string | null };
  cloudflare: {
    appId: string | null;
    secretSet: boolean;
    secretLast4: string | null;
    turnKeyId: string | null;
    turnSet: boolean;
    turnLast4: string | null;
    verifiedAt: string | null;
  };
  livekit: {
    url: string | null;
    apiKey: string | null;
    secretSet: boolean;
    secretLast4: string | null;
    verifiedAt: string | null;
  };
}

/** Status das chaves para a tela do admin. Nunca devolve segredo, só o last4. */
export async function officeCredentialsStatus(officeId: string): Promise<OfficeCredentialsStatus> {
  const { data } = await supabaseAdmin()
    .from("office_credentials")
    .select(
      "media_provider, ably_key_last4, ably_verified_at, cf_app_id, cf_app_secret_cipher, cf_app_secret_last4, cf_turn_key_id, cf_turn_token_cipher, cf_turn_token_last4, cf_verified_at, livekit_url, livekit_api_key, livekit_api_secret_cipher, livekit_api_secret_last4, livekit_verified_at",
    )
    .eq("office_id", officeId)
    .maybeSingle();
  const r = (data ?? {}) as Record<string, string | null>;
  return {
    provider: (r.media_provider as MediaProvider | null) ?? null,
    ably: { set: Boolean(r.ably_key_last4), last4: r.ably_key_last4 ?? null, verifiedAt: r.ably_verified_at ?? null },
    cloudflare: {
      appId: r.cf_app_id ?? null,
      secretSet: Boolean(r.cf_app_secret_cipher),
      secretLast4: r.cf_app_secret_last4 ?? null,
      turnKeyId: r.cf_turn_key_id ?? null,
      turnSet: Boolean(r.cf_turn_token_cipher),
      turnLast4: r.cf_turn_token_last4 ?? null,
      verifiedAt: r.cf_verified_at ?? null,
    },
    livekit: {
      url: r.livekit_url ?? null,
      apiKey: r.livekit_api_key ?? null,
      secretSet: Boolean(r.livekit_api_secret_cipher),
      secretLast4: r.livekit_api_secret_last4 ?? null,
      verifiedAt: r.livekit_verified_at ?? null,
    },
  };
}
