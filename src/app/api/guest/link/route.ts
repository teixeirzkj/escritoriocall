import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { assertUser, HttpError, isOfficeManager } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { assertOfficeMember } from "@/lib/office-access";
import { cancelGuestLink, createGuestLink, loadLink } from "@/lib/guest/guests";
import { rateLimit } from "@/lib/rate-limit";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const postBody = z.object({ officeId: z.uuid(), roomId: z.uuid().nullish() });

/**
 * Cria um link de convidado para a sede. Qualquer membro pode gerar (decisão do
 * dono). O link pode indicar a sala em que a pessoa está (para a aprovação e
 * para o convidado aparecer perto). Vale por 24 h.
 */
export async function POST(req: NextRequest) {
  try {
    const { user, supabase } = await assertUser();
    if (!rateLimit(`guest-link:${user.id}`, 20, 60_000).ok) throw new HttpError(429, "Calma! Tente de novo em instantes.");
    const input = postBody.parse(await req.json());
    await assertOfficeMember(supabase, input.officeId, user.id);

    const admin = supabaseAdmin();
    let roomId: string | null = input.roomId ?? null;
    let roomName: string | null = null;
    if (roomId) {
      const { data: room } = await admin.from("rooms").select("id, name, office_id, is_private").eq("id", roomId).maybeSingle();
      // Só indica a sala se ela existir na sede e for aberta (não faz sentido indicar sala privada).
      if (!room || room.office_id !== input.officeId || room.is_private) roomId = null;
      else roomName = room.name as string;
    }

    const link = await createGuestLink(admin, { officeId: input.officeId, createdBy: user.id, roomId });
    const url = `${req.nextUrl.origin}/convidado/${link.id}`;
    return NextResponse.json({ id: link.id, url, expiresAt: link.expires_at, roomName }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleRouteError(e);
  }
}

const delBody = z.object({ officeId: z.uuid(), linkId: z.uuid() });

/** Cancela um link antes do vencimento: quem gerou ou o gestor/admin da sede. */
export async function DELETE(req: NextRequest) {
  try {
    const { user, supabase } = await assertUser();
    const input = delBody.parse(await req.json());
    const admin = supabaseAdmin();
    const link = await loadLink(admin, input.linkId);
    if (!link || link.office_id !== input.officeId) throw new HttpError(404, "Link não encontrado.");
    const allowed = link.created_by === user.id || (await isOfficeManager(supabase, input.officeId));
    if (!allowed) throw new HttpError(403, "Você não pode cancelar este link.");
    await cancelGuestLink(admin, input.linkId, input.officeId);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleRouteError(e);
  }
}
