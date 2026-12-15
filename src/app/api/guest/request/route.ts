import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { HttpError } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { officeActivation } from "@/lib/office-credentials";
import {
  createGuestRequest,
  GUEST_UNAVAILABLE_MESSAGE,
  linkUsable,
  loadLink,
} from "@/lib/guest/guests";
import { setGuestCookie } from "@/lib/guest/server";
import { rateLimit } from "@/lib/rate-limit";
import { publishServer } from "@/lib/realtime/ably-server";
import { ch, type ControlMsg } from "@/lib/realtime/channels";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const body = z.object({
  linkId: z.uuid(),
  name: z.string().trim().min(1, "Diga seu nome").max(40, "Nome muito longo"),
});

/**
 * Um visitante pede para entrar. Confere o link (válido, não vencido/cancelado)
 * e a disponibilidade da sede (ativada e não suspensa), cria o pedido (pending),
 * grava o cookie assinado e avisa em tempo real quem pode liberar. A aprovação
 * em si (e o limite de pessoas online/convidados) é conferida em /approve.
 */
export async function POST(req: NextRequest) {
  try {
    if (!rateLimit(`guest-req:${req.headers.get("x-forwarded-for") ?? "anon"}`, 20, 60_000).ok) {
      throw new HttpError(429, "Muitas tentativas. Aguarde um instante.");
    }
    const input = body.parse(await req.json());
    const admin = supabaseAdmin();

    const link = await loadLink(admin, input.linkId);
    if (!link || !linkUsable(link, Date.now())) {
      throw new HttpError(410, "Este link não funciona mais. Peça um novo a quem te convidou.");
    }

    // Sede precisa estar ativada e não suspensa.
    const { data: office } = await admin
      .from("offices")
      .select("id, name, academy_suspended")
      .eq("id", link.office_id)
      .maybeSingle();
    if (!office) throw new HttpError(404, GUEST_UNAVAILABLE_MESSAGE);
    const activation = await officeActivation(link.office_id);
    if (!activation.activated || office.academy_suspended) throw new HttpError(503, GUEST_UNAVAILABLE_MESSAGE);

    const guest = await createGuestRequest(admin, { link, name: input.name });

    // Avisa quem pode liberar (canal de controle; cada cliente filtra: quem gerou
    // o link e quem está na sala indicada). Falha de Ably não derruba o pedido.
    let roomName: string | null = null;
    if (link.room_id) {
      const { data: room } = await admin.from("rooms").select("name").eq("id", link.room_id).maybeSingle();
      roomName = (room?.name as string | undefined) ?? null;
    }
    const msg: ControlMsg = {
      type: "guest-request",
      guestId: guest.id,
      name: guest.name,
      roomId: link.room_id,
      roomName,
      createdBy: link.created_by,
      requestedAt: new Date(guest.requested_at).getTime(),
    };
    try {
      await publishServer(link.office_id, ch.control(link.office_id), "control", msg);
    } catch {
      /* sem Ably: a pessoa ainda pode ser liberada quando alguém abrir a tela */
    }

    const res = NextResponse.json({ guestId: guest.id, status: "pending" }, { headers: { "Cache-Control": "no-store" } });
    setGuestCookie(res, guest.id);
    return res;
  } catch (e) {
    return handleRouteError(e);
  }
}
