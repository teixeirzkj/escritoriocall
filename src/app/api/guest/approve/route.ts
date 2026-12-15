import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { assertUser, HttpError } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { assertOfficeMember } from "@/lib/office-access";
import { canAcceptGuest } from "@/lib/guest/capability";
import { countActiveGuests, decideGuest, loadGuest } from "@/lib/guest/guests";
import { rateLimit } from "@/lib/rate-limit";
import { publishServer } from "@/lib/realtime/ably-server";
import { ch, type ControlMsg } from "@/lib/realtime/channels";
import { onlineMembers } from "@/lib/server-presence";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const body = z.object({ guestId: z.uuid(), accept: z.boolean() });

/**
 * Um membro libera (ou recusa) a entrada de um convidado. Quem recebe o aviso é
 * filtrado no cliente (quem gerou o link e quem está na sala indicada); aqui a
 * exigência de segurança é ser membro ativo da sede do convidado. Na aprovação,
 * confere os limites: convidados NÃO contam no limite de usuários (max_members),
 * mas CONTAM no de pessoas online (max_online), e no máximo 10 convidados por
 * sede. Fecha o aviso para todos publicando "guest-resolved".
 */
export async function POST(req: NextRequest) {
  try {
    const { user, supabase } = await assertUser();
    if (!rateLimit(`guest-approve:${user.id}`, 60, 60_000).ok) throw new HttpError(429, "Calma! Tente de novo em instantes.");
    const input = body.parse(await req.json());

    const admin = supabaseAdmin();
    const guest = await loadGuest(admin, input.guestId);
    if (!guest) throw new HttpError(404, "Pedido não encontrado.");
    // Precisa ser membro ativo da sede do convidado.
    const { office } = await assertOfficeMember(supabase, guest.office_id, user.id);

    if (input.accept) {
      const [online, guests] = await Promise.all([
        onlineMembers(office.id).then((m) => m.size).catch(() => 0),
        countActiveGuests(admin, office.id),
      ]);
      const cap = canAcceptGuest({ onlineCount: online, guestCount: guests, maxOnline: office.max_online });
      if (!cap.ok) {
        throw new HttpError(
          409,
          cap.reason === "too_many_guests"
            ? "Já há 10 convidados neste escritório. Tente mais tarde."
            : "O escritório está cheio no momento.",
        );
      }
    }

    const result = await decideGuest(admin, { guestId: input.guestId, approverId: user.id, accept: input.accept });
    if (!result.ok) throw new HttpError(409, "Este pedido já foi respondido.");

    const msg: ControlMsg = { type: "guest-resolved", guestId: input.guestId };
    try {
      await publishServer(office.id, ch.control(office.id), "control", msg);
    } catch {
      /* sem Ably */
    }
    return NextResponse.json({ ok: true, status: result.guest.status }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleRouteError(e);
  }
}
