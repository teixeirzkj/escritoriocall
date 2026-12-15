/**
 * Semeia as chaves das sedes JÁ EXISTENTES com as chaves globais atuais
 * (decisão do dono em docs/decisao-chaves-iniciais.md): no dia da publicação,
 * os escritórios que já existem continuam funcionando, sem interrupção; só as
 * sedes NOVAS exigem as chaves da conta do cliente.
 *
 * Idempotente: pula sedes que já têm linha em office_credentials. Como roda UMA
 * VEZ logo após a migração, "sedes existentes" = exatamente as de hoje; as
 * criadas depois NÃO são semeadas (nascem "não ativadas").
 *
 * NÃO roda sozinho. Aplique a migração 16 antes, e rode só com aprovação:
 *
 *   node --env-file=.env.seed scripts/seed-office-credentials.mjs            # grava
 *   node --env-file=.env.seed scripts/seed-office-credentials.mjs --dry-run  # só mostra
 *
 * .env.seed precisa de:
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, OFFICE_KEYS_ENCRYPTION_KEY,
 *   ABLY_API_KEY e (CF_REALTIME_APP_ID + CF_REALTIME_APP_SECRET [+ CF_TURN_KEY_ID
 *   + CF_TURN_KEY_TOKEN]) OU (LIVEKIT_URL + LIVEKIT_API_KEY + LIVEKIT_API_SECRET).
 */
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const DRY = process.argv.includes("--dry-run");

function need(name) {
  const v = process.env[name];
  if (!v) {
    console.error(`Falta a variável ${name}.`);
    process.exit(1);
  }
  return v;
}

// Mesma cifra de src/lib/crypto/office-keys.ts (v1.iv.tag.dados, AES-256-GCM).
const KEY = createHash("sha256").update(need("OFFICE_KEYS_ENCRYPTION_KEY")).digest();
function encryptSecret(plain) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", KEY, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), data.toString("base64url")].join(".");
}
const last4 = (s) => s.slice(-4);

function globalMedia() {
  if (process.env.CF_REALTIME_APP_ID && process.env.CF_REALTIME_APP_SECRET) {
    return {
      media_provider: "cloudflare",
      cf_app_id: process.env.CF_REALTIME_APP_ID,
      cf_app_secret_cipher: encryptSecret(process.env.CF_REALTIME_APP_SECRET),
      cf_app_secret_last4: last4(process.env.CF_REALTIME_APP_SECRET),
      cf_turn_key_id: process.env.CF_TURN_KEY_ID || null,
      cf_turn_token_cipher: process.env.CF_TURN_KEY_TOKEN ? encryptSecret(process.env.CF_TURN_KEY_TOKEN) : null,
      cf_turn_token_last4: process.env.CF_TURN_KEY_TOKEN ? last4(process.env.CF_TURN_KEY_TOKEN) : null,
    };
  }
  if (process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET) {
    return {
      media_provider: "livekit",
      livekit_url: process.env.LIVEKIT_URL,
      livekit_api_key: process.env.LIVEKIT_API_KEY,
      livekit_api_secret_cipher: encryptSecret(process.env.LIVEKIT_API_SECRET),
      livekit_api_secret_last4: last4(process.env.LIVEKIT_API_SECRET),
    };
  }
  console.error("Nenhuma chave global de mídia encontrada (Cloudflare ou LiveKit).");
  process.exit(1);
}

async function main() {
  const url = need("NEXT_PUBLIC_SUPABASE_URL");
  const secret = need("SUPABASE_SECRET_KEY");
  const ablyKey = need("ABLY_API_KEY");
  const media = globalMedia();
  const base = {
    ably_key_cipher: encryptSecret(ablyKey),
    ably_key_last4: last4(ablyKey),
    ...media,
  };

  const sb = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: offices, error: oe } = await sb.from("offices").select("id, slug, name");
  if (oe) throw oe;
  const { data: existing, error: ee } = await sb.from("office_credentials").select("office_id");
  if (ee) throw ee;
  const have = new Set((existing ?? []).map((r) => r.office_id));

  const todo = (offices ?? []).filter((o) => !have.has(o.id));
  console.log(`${offices?.length ?? 0} sedes; ${have.size} já têm chaves; ${todo.length} a semear. Provedor: ${media.media_provider}.`);
  if (DRY) {
    for (const o of todo) console.log(`  [dry-run] semearia: ${o.name} (/${o.slug})`);
    console.log("Dry-run: nada gravado.");
    return;
  }
  for (const o of todo) {
    const { error } = await sb.from("office_credentials").insert({ office_id: o.id, ...base });
    if (error) {
      console.error(`  ERRO em ${o.name} (/${o.slug}): ${error.message}`);
      continue;
    }
    console.log(`  OK: ${o.name} (/${o.slug})`);
  }
  console.log("Pronto.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
