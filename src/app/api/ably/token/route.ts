import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionUser, HttpError } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { officeAblyKey } from "@/lib/office-credentials";
import { assertOfficeMember } from "@/lib/office-access";
import { rateLimit } from "@/lib/rate-limit";
import { ablyRestFor } from "@/lib/realtime/ably-server";
import { ch } from "@/lib/realtime/channels";
import { guestClientId } from "@/lib/guest/cookie";
import { guestAblyCapability } from "@/lib/guest/capability";
import { accessibleGuestRoomIds, resolveApprovedGuest } from "@/lib/guest/guests";
import { guestIdFromRequest } from "@/lib/guest/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const query = z.object({
  officeId: z.uuid(),
  roomId: z.uuid().optional(),
});

/** Token do convidado (sem sessão do Supabase): capability mínima, chave da sede. */
async function guestToken(req: NextRequest, params: { officeId: string; roomId?: string }) {
  const guestId = guestIdFromRequest(req);
  if (!guestId) throw new HttpError(401, "Não autenticado");
  if (!rateLimit(`ably-guest:${guestId}`, 30, 60_000).ok) throw new HttpError(429, "Muitas solicitações de token");
  const admin = supabaseAdmin();
  const resolved = await resolveApprovedGuest(admin, guestId);
  if (!resolved) throw new HttpError(403, "Sua entrada não está liberada.");
  if (resolved.guest.office_id !== params.officeId) throw new HttpError(403, "Convidado de outro escritório.");

  const apiKey = await officeAblyKey(params.officeId);
  const accessible = await accessibleGuestRoomIds(admin, params.officeId);
  const capability = guestAblyCapability(params.officeId, params.roomId ?? null, accessible);
  const tokenRequest = await ablyRestFor(apiKey).auth.createTokenRequest({
    clientId: guestClientId(guestId),
    capability: JSON.stringify(capability),
    // TTL curto: o link vencido/cancelado derruba o convidado na próxima renovação.
    ttl: 10 * 60 * 1000,
  });
  return NextResponse.json(tokenRequest, { headers: { "Cache-Control": "no-store" } });
}

/**
 * Emite um TokenRequest do Ably com capacidades mínimas:
 *  - canal do escritório: presença, publicar e assinar (movimento);
 *  - chat geral, controle e a própria caixa de DMs: somente assinar;
 *  - chat da sala: somente assinar e apenas se o usuário tiver acesso.
 * O clientId é sempre o id do usuário autenticado (não pode ser forjado).
 */
export async function GET(req: NextRequest) {
  try {
    const params = query.parse({
      officeId: req.nextUrl.searchParams.get("officeId") ?? undefined,
      roomId: req.nextUrl.searchParams.get("roomId") || undefined,
    });

    // Sem sessão de membro -> trata como convidado (capability mínima).
    const { user, supabase } = await getSessionUser();
    if (!user) return guestToken(req, params);

    const rl = rateLimit(`ably:${user.id}`, 30, 60_000);
    if (!rl.ok) throw new HttpError(429, "Muitas solicitações de token");
    await assertOfficeMember(supabase, params.officeId, user.id);
    // Chave do Ably DA SEDE (lança 503 "não ativado" se faltar).
    const apiKey = await officeAblyKey(params.officeId);

    const capability: Record<string, ("publish" | "subscribe" | "presence" | "history")[]> = {
      [ch.office(params.officeId)]: ["publish", "subscribe", "presence"],
      [ch.chat(params.officeId)]: ["subscribe"],
      [ch.control(params.officeId)]: ["subscribe"],
      [ch.dm(params.officeId, user.id)]: ["subscribe"],
    };

    if (params.roomId) {
      const { data: ok } = await supabase.rpc("can_access_room", { rid: params.roomId });
      const { data: room } = await supabase
        .from("rooms")
        .select("office_id")
        .eq("id", params.roomId)
        .maybeSingle();
      if (ok === true && room?.office_id === params.officeId) {
        capability[ch.room(params.officeId, params.roomId)] = ["subscribe"];
      }
    }

    const tokenRequest = await ablyRestFor(apiKey).auth.createTokenRequest({
      clientId: user.id,
      capability: JSON.stringify(capability),
      ttl: 60 * 60 * 1000,
    });
    return NextResponse.json(tokenRequest, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleRouteError(e);
  }
}
