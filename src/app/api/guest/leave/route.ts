import { NextResponse, type NextRequest } from "next/server";
import { handleRouteError } from "@/lib/http";
import { leaveGuest } from "@/lib/guest/guests";
import { clearGuestCookie, guestIdFromRequest } from "@/lib/guest/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * O convidado saiu (clicou em "Sair"). Encerra a sessão na hora e apaga o
 * cookie: o mesmo navegador precisará pedir aprovação de novo.
 */
export async function POST(req: NextRequest) {
  try {
    const guestId = guestIdFromRequest(req);
    if (guestId) await leaveGuest(supabaseAdmin(), guestId);
    const res = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    clearGuestCookie(res);
    return res;
  } catch (e) {
    return handleRouteError(e);
  }
}
