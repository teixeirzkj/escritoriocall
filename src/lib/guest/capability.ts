import { ch } from "@/lib/realtime/channels";
import { MAX_CONCURRENT_GUESTS } from "@/lib/guest/guests";

/**
 * Regras do que um CONVIDADO pode fazer — puras e testáveis, usadas pelas rotas
 * de token e pela aprovação. Convidado é visitante: presença e canais públicos
 * da sede e das salas abertas que ele pode entrar; NUNCA DMs, canal de controle
 * (admin/expulsão) ou salas privadas/trancadas.
 */

export type AblyCapability = Record<string, ("publish" | "subscribe" | "presence" | "history")[]>;

/** Uma sala é acessível ao convidado se existir na sede e NÃO for privada. */
export function guestCanAccessRoom(room: { office_id: string; is_private: boolean } | null, officeId: string): boolean {
  return Boolean(room) && room!.office_id === officeId && !room!.is_private;
}

/**
 * Capability mínima do token Ably do convidado:
 *  - canal do escritório: presença, publicar e assinar (andar/ver todo mundo);
 *  - chat geral: só assinar;
 *  - chat de UMA sala pública que ele pode entrar: só assinar.
 * Sem DM, sem controle. roomId só entra se estiver em `accessibleRoomIds`.
 */
export function guestAblyCapability(officeId: string, roomId: string | null, accessibleRoomIds: Set<string>): AblyCapability {
  const cap: AblyCapability = {
    [ch.office(officeId)]: ["publish", "subscribe", "presence"],
    [ch.chat(officeId)]: ["subscribe"],
  };
  if (roomId && accessibleRoomIds.has(roomId)) {
    cap[ch.room(officeId, roomId)] = ["subscribe"];
  }
  return cap;
}

/**
 * Pode aceitar mais um convidado agora? Limites do dono:
 *  - convidados NÃO contam no limite de pessoas da sede (max_members), mas
 *    CONTAM no limite de pessoas online (max_online);
 *  - no máximo 10 convidados simultâneos por sede.
 * `onlineCount` já inclui membros + convidados online (presença). `guestCount`
 * é quantos convidados já estão dentro.
 */
export function canAcceptGuest(args: {
  onlineCount: number;
  guestCount: number;
  maxOnline: number | null | undefined;
  maxGuests?: number;
}): { ok: true } | { ok: false; reason: "office_full" | "too_many_guests" } {
  const maxGuests = args.maxGuests ?? MAX_CONCURRENT_GUESTS;
  if (args.guestCount >= maxGuests) return { ok: false, reason: "too_many_guests" };
  if (args.maxOnline != null && args.onlineCount >= args.maxOnline) return { ok: false, reason: "office_full" };
  return { ok: true };
}
