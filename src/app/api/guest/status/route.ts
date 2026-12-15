import { NextResponse, type NextRequest } from "next/server";
import { handleRouteError } from "@/lib/http";
import { effectiveGuestStatus, loadGuest, loadLink, touchGuest } from "@/lib/guest/guests";
import { guestIdFromRequest } from "@/lib/guest/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Estado do convidado (poll da sala de espera e "batimento" de quem já está
 * dentro). Sem cookie válido -> "none". Aprovado -> registra sinal de vida.
 * "timeout" (5 min sem resposta) e "expired" (link vencido/cancelado ou aba
 * fechada) são calculados aqui a partir dos horários.
 */
export async function GET(req: NextRequest) {
  try {
    const guestId = guestIdFromRequest(req);
    if (!guestId) return NextResponse.json({ status: "none" }, { headers: { "Cache-Control": "no-store" } });

    const admin = supabaseAdmin();
    const guest = await loadGuest(admin, guestId);
    if (!guest) return NextResponse.json({ status: "none" }, { headers: { "Cache-Control": "no-store" } });
    const link = await loadLink(admin, guest.link_id);
    const status = effectiveGuestStatus(guest, link, Date.now());
    if (status === "approved") await touchGuest(admin, guestId);
    return NextResponse.json({ status }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleRouteError(e);
  }
}
