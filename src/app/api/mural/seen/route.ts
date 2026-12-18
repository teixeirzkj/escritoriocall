import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handleRouteError } from "@/lib/http";
import { markSeen, muralStatus } from "@/lib/mural-server";
import { muralAccessFor } from "@/lib/mural-http";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/** Para a bolinha de novidade: card mais novo de outra pessoa × última visita ao mural. */
export async function GET(req: NextRequest) {
  try {
    const officeId = z.uuid().parse(req.nextUrl.searchParams.get("officeId"));
    const admin = supabaseAdmin();
    const access = await muralAccessFor(req, admin, officeId);
    const s = await muralStatus(admin, access);
    return NextResponse.json(s, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleRouteError(e);
  }
}

/** Abriu o mural: marca como visto (convidado: só no navegador). */
export async function POST(req: NextRequest) {
  try {
    const { officeId } = z.object({ officeId: z.uuid() }).parse(await req.json());
    const admin = supabaseAdmin();
    const access = await muralAccessFor(req, admin, officeId);
    await markSeen(admin, access);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleRouteError(e);
  }
}
