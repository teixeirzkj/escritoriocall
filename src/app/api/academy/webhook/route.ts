import { NextResponse, type NextRequest } from "next/server";
import { findUserByEmail } from "@/lib/academy/connect";
import { parseWebhookEvent, verifyWebhookSignature } from "@/lib/academy/webhook";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * POST /api/academy/webhook — aviso na hora da Comunidade (item 3).
 *
 * Confere HMAC + janela de 5 min, ignora eventos repetidos pelo id e aplica:
 *   access.revoked  → suspende a sede da empresa (quem entra vê "não ativo";
 *                     admin da plataforma continua entrando).
 *   access.granted  → reativa a sede.
 *   member.removed  → remove só aquela pessoa da sede.
 * Sem ACADEMY_CONNECT_SECRET responde 503 (não dá para conferir a assinatura).
 */
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const secret = process.env.ACADEMY_CONNECT_SECRET || "";
  if (!secret) return NextResponse.json({ error: "Academy Connect desligado" }, { status: 503 });

  const body = await req.text();
  const ok = verifyWebhookSignature({
    secret,
    timestamp: req.headers.get("x-academy-timestamp"),
    signature: req.headers.get("x-academy-signature"),
    body,
  });
  if (!ok) return NextResponse.json({ error: "Assinatura inválida" }, { status: 401 });

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "Corpo inválido" }, { status: 400 });
  }
  const event = parseWebhookEvent(json);
  if (!event) return NextResponse.json({ error: "Evento inválido" }, { status: 400 });

  const admin = supabaseAdmin();

  // Idempotência: ids já processados são ignorados (respondendo 200).
  const { error: dup } = await admin.from("academy_events").insert({ id: event.id, type: event.type });
  if (dup) {
    if (dup.code === "23505") return NextResponse.json({ ok: true, repeated: true });
    console.error("[academy/webhook] dedup", dup);
    return NextResponse.json({ error: "Falha ao registrar o evento" }, { status: 500 });
  }

  try {
    if (event.type === "access.revoked" || event.type === "access.granted") {
      const suspended = event.type === "access.revoked";
      const { error } = await admin.from("offices").update({ academy_suspended: suspended }).eq("academy_company_id", event.company.id);
      if (error) throw error;
    } else if (event.type === "member.removed") {
      await removeMember(admin, event.company.id, event.sub, event.email);
    }
  } catch (e) {
    console.error("[academy/webhook] apply", e);
    return NextResponse.json({ error: "Falha ao aplicar o evento" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

/** Remove a pessoa (por sub ou e-mail) da sede da empresa. Nunca mexe num admin da plataforma. */
async function removeMember(
  admin: ReturnType<typeof supabaseAdmin>,
  companyId: string,
  sub: string | undefined,
  email: string | undefined,
) {
  const { data: office } = await admin.from("offices").select("id").eq("academy_company_id", companyId).maybeSingle();
  if (!office) return;

  let userId: string | null = null;
  let role: string | null = null;
  if (sub) {
    const { data } = await admin.from("profiles").select("id, role").eq("academy_sub", sub).maybeSingle();
    if (data) {
      userId = data.id as string;
      role = data.role as string;
    }
  }
  if (!userId && email) {
    const u = await findUserByEmail(admin, email);
    if (u) {
      userId = u.id;
      const { data } = await admin.from("profiles").select("role").eq("id", u.id).maybeSingle();
      role = (data?.role as string | undefined) ?? null;
    }
  }
  if (!userId || role === "admin") return; // nunca remove um admin da plataforma

  const { error } = await admin.from("office_members").delete().eq("office_id", office.id).eq("user_id", userId);
  if (error) throw error;
}
