import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile } from "@/lib/types";
import { academyConfig, academyEnabled, academyFeatureSlugs } from "./config";

/**
 * Conferência de acesso (projeto → Comunidade), item 2 da especificação.
 *
 * Ao entrar pela Comunidade e depois no máximo a cada 24 h, perguntamos à
 * Comunidade se a pessoa ainda tem acesso. active=false encerra a sessão;
 * rede/5xx/404 mantém e tenta de novo em 1 h (não derruba por instabilidade).
 * Só conferimos quem entrou pela Comunidade (profiles.academy_sub preenchido).
 */

const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const RETRY_UNKNOWN_MS = 60 * 60 * 1000;

export type CheckStatus = "active" | "inactive" | "unknown";

/** Chama POST {ACADEMY_URL}/api/connect/v1/check. Falha de rede/5xx/404 => unknown. */
export async function academyCheck(feature: string, sub: string, email: string): Promise<CheckStatus> {
  if (!academyEnabled()) return "unknown";
  const cfg = academyConfig();
  try {
    const res = await fetch(`${cfg.url}/api/connect/v1/check`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({ feature, sub, email }),
      // Nunca pendurar a página numa Comunidade lenta.
      signal: AbortSignal.timeout(6000),
    });
    if (res.status === 404 || res.status >= 500) return "unknown";
    if (!res.ok) return "unknown";
    const data = (await res.json()) as { active?: boolean };
    return data.active === false ? "inactive" : "active";
  } catch {
    return "unknown";
  }
}

export type CheckDecision = { action: "allow" } | { action: "block" };

/**
 * Decide se a pessoa pode seguir na sede. Atualiza profiles.academy_checked_at
 * (com o service role) conforme o resultado. Chamada no carregamento da sede.
 */
export async function maybeRunAccessCheck(admin: SupabaseClient, profile: Profile, email: string | null): Promise<CheckDecision> {
  // Equipe/admins/antigos (sem academy_sub) não são conferidos.
  if (!profile.academy_sub || !academyEnabled()) return { action: "allow" };

  const last = profile.academy_checked_at ? Date.parse(profile.academy_checked_at) : 0;
  if (Number.isFinite(last) && Date.now() - last < CHECK_INTERVAL_MS) return { action: "allow" };

  const feature = profile.academy_feature || academyFeatureSlugs()[0];
  const status = await academyCheck(feature, profile.academy_sub, email ?? "");

  if (status === "inactive") return { action: "block" };

  // active => confere agora; unknown => tenta de novo em ~1 h (mantém o acesso).
  const checkedAt =
    status === "active"
      ? new Date()
      : new Date(Date.now() - (CHECK_INTERVAL_MS - RETRY_UNKNOWN_MS));
  await admin.from("profiles").update({ academy_checked_at: checkedAt.toISOString() }).eq("id", profile.id);
  return { action: "allow" };
}
