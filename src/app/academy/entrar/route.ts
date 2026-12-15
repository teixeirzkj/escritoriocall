import { NextResponse, type NextRequest } from "next/server";
import { academyConfig, academyEnabled } from "@/lib/academy/config";
import { connectPerson, consumeJti } from "@/lib/academy/connect";
import { AcademyTokenError, verifyAcademyToken } from "@/lib/academy/jwt";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * GET /academy/entrar?token=<JWT> — porta de entrada vinda da Comunidade.
 *
 * Confere o link assinado, garante sede+conta+vínculo, abre a sessão do Supabase
 * (sem senha) e redireciona para a sede. Qualquer problema vira /academy/erro.
 * Sem ACADEMY_CONNECT_SECRET, responde a página de erro (nada quebra).
 */
export const dynamic = "force-dynamic";

function erro(origin: string, motivo: string) {
  return NextResponse.redirect(new URL(`/academy/erro?motivo=${encodeURIComponent(motivo)}`, origin), { status: 303 });
}

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  if (!academyEnabled()) return erro(origin, "desligado");
  const cfg = academyConfig();

  const token = req.nextUrl.searchParams.get("token");
  if (!token) return erro(origin, "invalido");

  let payload;
  try {
    payload = verifyAcademyToken(token, { audiences: cfg.featureSlugs, secret: cfg.secret });
  } catch (e) {
    const code = e instanceof AcademyTokenError ? e.code : "bad_format";
    return erro(origin, code === "expired" ? "expirado" : code === "bad_aud" ? "projeto" : "invalido");
  }

  const admin = supabaseAdmin();

  // jti de uso único (5 min). Já usado => link reaproveitado.
  let fresh: boolean;
  try {
    fresh = await consumeJti(admin, payload.jti);
  } catch (e) {
    console.error("[academy/entrar] jti", e);
    return erro(origin, "erro");
  }
  if (!fresh) return erro(origin, "reaproveitado");

  // Sede + conta + vínculo (respeitando o limite de pessoas).
  let result;
  try {
    result = await connectPerson(admin, payload, cfg.defaultMaxMembers);
  } catch (e) {
    console.error("[academy/entrar] connect", e);
    return erro(origin, "erro");
  }
  if (!result.ok) return erro(origin, "cheio");

  // Abre a sessão do Supabase para a pessoa: generateLink (magiclink) + verifyOtp
  // no servidor, gravando os cookies do @supabase/ssr nesta resposta.
  try {
    const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: result.email });
    const tokenHash = data?.properties?.hashed_token;
    if (error || !tokenHash) throw error ?? new Error("sem hashed_token");
    const sb = await supabaseServer();
    const { error: vErr } = await sb.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
    if (vErr) throw vErr;
  } catch (e) {
    console.error("[academy/entrar] sessão", e);
    return erro(origin, "sessao");
  }

  return NextResponse.redirect(new URL(`/escritorio/${result.slug}`, origin), { status: 303 });
}
