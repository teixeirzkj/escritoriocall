import { NextResponse, type NextRequest } from "next/server";
import { handleRouteError } from "@/lib/http";
import { HttpError } from "@/lib/auth";
import { DEFAULT_AVATAR, OUTFIT_COLORS, type AvatarConfig } from "@/lib/avatar";
import { GUEST_UNAVAILABLE_MESSAGE, resolveApprovedGuest } from "@/lib/guest/guests";
import { guestClientId } from "@/lib/guest/cookie";
import { guestIdFromRequest } from "@/lib/guest/server";
import { officeActivation } from "@/lib/office-credentials";
import { layoutSpecFor } from "@/lib/office-layout";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { Office, Room, RoomInfo } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Avatar simples e variado por convidado (cor da roupa a partir do id). */
function guestAvatar(guestId: string): AvatarConfig {
  let h = 0;
  for (const c of guestId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { ...DEFAULT_AVATAR, outfit: OUTFIT_COLORS[h % OUTFIT_COLORS.length] };
}

/**
 * Dados do escritório para um convidado JÁ aprovado, montados com o service role
 * (o convidado não tem sessão do Supabase). Devolve o mesmo formato que a página
 * da sede passa ao OfficeClient, porém como visitante: sem mesas, salas privadas
 * aparecem mas sem acesso, e a identidade é "guest:<id>".
 */
export async function GET(req: NextRequest) {
  try {
    const guestId = guestIdFromRequest(req);
    if (!guestId) throw new HttpError(401, "Sessão de convidado ausente.");
    const admin = supabaseAdmin();
    const resolved = await resolveApprovedGuest(admin, guestId);
    if (!resolved) throw new HttpError(403, "Sua entrada ainda não foi liberada.");
    const { guest } = resolved;

    const { data: officeRow } = await admin.from("offices").select("*").eq("id", guest.office_id).maybeSingle();
    if (!officeRow) throw new HttpError(404, GUEST_UNAVAILABLE_MESSAGE);
    const office = officeRow as Office;

    const activation = await officeActivation(office.id);
    if (!activation.activated || office.academy_suspended) throw new HttpError(503, GUEST_UNAVAILABLE_MESSAGE);

    const { data: roomRows } = await admin.from("rooms").select("*").eq("office_id", office.id).order("name");
    const rooms = (roomRows ?? []) as Room[];
    const roomInfos: RoomInfo[] = rooms.map((r) => ({
      id: r.id,
      zoneKey: r.zone_key,
      name: r.name,
      capacity: r.capacity,
      isPrivate: r.is_private,
      // Convidado só entra em sala aberta. Trancada é bloqueada na entrada.
      canAccess: !r.is_private,
      lockedBy: ((r as unknown as { locked_by?: string | null }).locked_by ?? null) || null,
      theme: r.theme || null,
      logoUrl: r.logo_url || null,
    }));
    const layout = layoutSpecFor(office.layout, rooms);
    const provider = activation.provider ?? "cloudflare";

    return NextResponse.json(
      {
        office: {
          id: office.id,
          slug: office.slug,
          name: office.name,
          proximityRadius: office.proximity_radius,
          proximityMode: office.proximity_mode,
          maxOnline: office.max_online,
          inviteCode: null,
          logoUrl: office.logo_url || null,
          brandBackgrounds: office.slug === "sede",
          partyGames: Boolean((office as unknown as { party_games?: boolean }).party_games),
          mediaProvider: provider,
        },
        layout,
        rooms: roomInfos,
        me: { id: guestClientId(guest.id), name: guest.name, avatar: guestAvatar(guest.id), isAdmin: false, isManager: false },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return handleRouteError(e);
  }
}
