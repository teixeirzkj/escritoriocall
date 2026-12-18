"use client";

import {
  createClient,
  type PresenceMessage,
  type PubSubClient,
  type RealtimeChannel,
  type TokenRequest,
} from "@ably/pubsub-device";
import { useCallback, useEffect, useRef, useState } from "react";
import { parseAvatar } from "@/lib/avatar";
import { statusInfo } from "@/lib/status";
import type { GameBridge } from "@/lib/game/bridge";
import type { MusicEvent } from "@/lib/music";
import type { BoardMsg } from "@/lib/board";
import type { MuralEvent } from "@/lib/mural";
import type { ChatMessage } from "@/lib/types";
import {
  ch,
  DIR_CODES,
  type ControlMsg,
  type GameMsg,
  type KnockAnswerMsg,
  type KnockMsg,
  type MoveMsg,
  type PresenceData,
  type ReactionMsg,
  type RingMsg,
} from "./channels";

export type RealtimeState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "offline"
  | "failed"
  | "unconfigured"
  | "duplicate"
  | "kicked"
  | "full";

export interface RosterEntry {
  id: string;
  connectionId: string;
  data: PresenceData;
}

export type ChatScope = "office" | "room" | "dm";

interface Options {
  officeId: string;
  myId: string;
  maxOnline: number;
  bridge: GameBridge;
  /** Convidado: token sem DM nem canal de controle (esses canais não são assinados). */
  guest?: boolean;
  /** Estado de presença inicial/atual do jogador local. */
  initialPresence: PresenceData;
  onChat: (scope: ChatScope, msg: ChatMessage) => void;
  onControl: (msg: ControlMsg) => void;
  /** Alguém (outra pessoa) acabou de entrar no escritório. */
  onPeerJoin?: (id: string, name: string) => void;
  /** Caixa de som da sala atual mudou. */
  onMusic?: (e: MusicEvent) => void;
  /** Caixa de som de uma área do mapa (corredor, lazer) mudou. */
  onZoneMusic?: (zone: string, e: MusicEvent) => void;
  /** Canal da sala conectado (eventos a partir daqui chegam em tempo real). */
  onRoomReady?: (roomId: string) => void;
  /** Reação (emoji) de alguém — inclusive a sua. */
  onReaction?: (fromId: string, msg: ReactionMsg) => void;
  /** Alguém está te chamando. */
  onRing?: (msg: RingMsg) => void;
  /** Alguém bateu na porta da sala em que você está. */
  onKnock?: (msg: KnockMsg) => void;
  /** Alguém de dentro respondeu a uma batida (fecha o pedido para todos). */
  onKnockResolved?: (fromId: string) => void;
  /** Resposta à sua batida. */
  onKnockAnswer?: (msg: KnockAnswerMsg) => void;
  /** Soco de brincadeira (de quem, em quem). */
  onPunch?: (fromId: string, toId: string) => void;
  /** Alguém pulou. */
  onJump?: (fromId: string) => void;
  /** Mensagem de jogo (mesas de jogos). */
  onGame?: (fromId: string, data: GameMsg) => void;
  /** Quadro branco da reunião. */
  onBoard?: (fromId: string, data: BoardMsg) => void;
  /** Alguém mexeu no mural da sede (aviso publicado pelo servidor). */
  onMural?: (ev: MuralEvent) => void;
}

/** Emoji(s) antes do nome no mapa: status (se não for "disponível") e mão levantada. O item vai na mão do boneco. */
export function badgeOf(d: { status?: string; hand?: boolean }): string {
  const st = d.status && d.status !== "disponivel" ? statusInfo(d.status).emoji : "";
  return `${d.hand ? "✋" : ""}${st}`;
}

// No máximo 4 atualizações/s, e só quando há mudança. Quem recebe continua o movimento
// entre uma e outra (a cena prevê a posição), então fica suave gastando menos mensagens.
const MOVE_INTERVAL_MS = 250;
const PRESENCE_POS_DEBOUNCE_MS = 1200;

export function useOfficeRealtime(opts: Options) {
  const { officeId, myId, maxOnline, bridge } = opts;
  const guest = Boolean(opts.guest);
  const [state, setState] = useState<RealtimeState>("connecting");
  const [roster, setRoster] = useState<RosterEntry[]>([]);

  const clientRef = useRef<PubSubClient | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const roomChannelRef = useRef<RealtimeChannel | null>(null);
  const roomIdRef = useRef<string | null>(null);
  const presenceRef = useRef<PresenceData>(opts.initialPresence);
  /** Já entrou na presença (antes disso, o enter leva o estado atual). */
  const enteredRef = useRef(false);
  const rosterRef = useRef(new Map<string, RosterEntry>());
  const latestMoveRef = useRef<MoveMsg | null>(null);
  const sentMoveRef = useRef<MoveMsg | null>(null);
  const finalStateRef = useRef<RealtimeState | null>(null);
  const cbRef = useRef(opts);

  useEffect(() => {
    cbRef.current = opts;
  });

  const publishRoster = useCallback(() => {
    setRoster(Array.from(rosterRef.current.values()));
  }, []);

  const applyMember = useCallback(
    (m: PresenceMessage, positionFromPresence: boolean) => {
      if (!m.clientId || m.clientId === myId) return;
      const data = m.data as PresenceData;
      if (!data || typeof data !== "object") return;
      rosterRef.current.set(m.clientId, { id: m.clientId, connectionId: m.connectionId ?? "", data });
      const existing = bridge.remotes.get(m.clientId);
      bridge.upsertRemote(m.clientId, {
        name: String(data.name ?? "Pessoa").slice(0, 32),
        avatar: parseAvatar(data.avatar),
        mic: Boolean(data.mic),
        inMeeting: Boolean(data.roomId),
        badge: badgeOf(data),
        guest: Boolean(data.guest),
        item: typeof data.item === "string" && data.item ? data.item.slice(0, 8) : null,
      });
      const stale = !existing || Date.now() - existing.updatedAt > 1500;
      if ((positionFromPresence || stale) && Number.isFinite(data.x) && Number.isFinite(data.y)) {
        const r = bridge.remotes.get(m.clientId)!;
        r.tx = data.x;
        r.ty = data.y;
        r.dir = data.dir ?? r.dir;
        r.moving = false;
      }
    },
    [bridge, myId],
  );

  useEffect(() => {
    let disposed = false;
    finalStateRef.current = null;
    const tab = crypto.randomUUID();
    presenceRef.current = { ...presenceRef.current, tab };
    const rosterMap = rosterRef.current;

    const client = createClient({
      authCallback: async (_params, cb) => {
        try {
          const qs = new URLSearchParams({ officeId });
          if (roomIdRef.current) qs.set("roomId", roomIdRef.current);
          const res = await fetch(`/api/ably/token?${qs}`, { cache: "no-store" });
          if (res.status === 503) {
            finalStateRef.current = "unconfigured";
            setState("unconfigured");
            cb("Ably não configurado no servidor", null);
            setTimeout(() => client.close(), 0);
            return;
          }
          if (res.status === 401 || res.status === 403) {
            finalStateRef.current = "kicked";
            setState("kicked");
            cb("Acesso negado", null);
            setTimeout(() => client.close(), 0);
            return;
          }
          if (!res.ok) {
            cb(`Falha ao obter token (${res.status})`, null);
            return;
          }
          cb(null, (await res.json()) as TokenRequest);
        } catch (e) {
          cb(e instanceof Error ? e.message : String(e), null);
        }
      },
      echoMessages: false,
      closeOnUnload: true,
    });
    clientRef.current = client;

    let wasConnected = false;
    client.connection.on((change) => {
      if (disposed || finalStateRef.current) return;
      switch (change.current) {
        case "connected":
          setState("connected");
          if (wasConnected) {
            void resync();
            // Garante que os outros vejam o estado atual (mudanças feitas durante a queda).
            if (enteredRef.current) channelRef.current?.presence.update(presenceRef.current).catch(() => {});
          }
          wasConnected = true;
          break;
        case "connecting":
        case "disconnected":
          setState(wasConnected ? "reconnecting" : "connecting");
          break;
        case "suspended":
          setState("offline");
          break;
        case "failed":
          setState("failed");
          break;
      }
    });

    const channel = client.channels.get(ch.office(officeId));
    channelRef.current = channel;

    async function resync() {
      try {
        const members = await channel.presence.get();
        rosterMap.clear();
        const ids = new Set<string>();
        for (const m of members) {
          applyMember(m, false);
          if (m.clientId) ids.add(m.clientId);
        }
        for (const id of Array.from(bridge.remotes.keys())) if (!ids.has(id)) bridge.removeRemote(id);
        publishRoster();
      } catch {
        /* tentará de novo na próxima reconexão */
      }
    }

    void (async () => {
      try {
        await channel.subscribe("move", (msg) => {
          if (!msg.clientId || msg.clientId === myId) return;
          const m = msg.data as MoveMsg;
          if (!m || !Number.isFinite(m.x) || !Number.isFinite(m.y)) return;
          bridge.moveRemote(msg.clientId, m.x, m.y, DIR_CODES[m.d] ?? "down", m.m === 1, msg.timestamp ?? Date.now());
        });
        await channel.subscribe("takeover", (msg) => {
          // Outra aba do MESMO usuário entrou: esta aba encerra.
          if (msg.clientId === myId && (msg.data as { tab?: string })?.tab !== tab) {
            finalStateRef.current = "duplicate";
            setState("duplicate");
            client.close();
          }
        });
        await channel.presence.subscribe((pm) => {
          if (pm.action === "leave" || pm.action === "absent") {
            const cur = pm.clientId ? rosterMap.get(pm.clientId) : undefined;
            if (pm.clientId && cur && cur.connectionId === pm.connectionId) {
              rosterMap.delete(pm.clientId);
              bridge.removeRemote(pm.clientId);
            }
          } else {
            const isNew = pm.action === "enter" && !!pm.clientId && pm.clientId !== myId && !rosterMap.has(pm.clientId);
            applyMember(pm, pm.action === "enter");
            if (isNew && pm.clientId) {
              const name = rosterMap.get(pm.clientId)?.data.name ?? "Alguém";
              cbRef.current.onPeerJoin?.(pm.clientId, name);
            }
          }
          publishRoster();
        });

        const before = await channel.presence.get();
        const others = new Set(before.filter((m) => m.clientId !== myId).map((m) => m.clientId));
        if (others.size >= maxOnline) {
          finalStateRef.current = "full";
          setState("full");
          client.close();
          return;
        }
        await channel.presence.enter(presenceRef.current);
        enteredRef.current = true;
        if (before.some((m) => m.clientId === myId && m.connectionId !== client.connection.id)) {
          await channel.publish("takeover", { tab });
        }
        await resync();

        const chat = client.channels.get(ch.chat(officeId));
        await chat.subscribe("message", (m) => cbRef.current.onChat("office", m.data as ChatMessage));
        await chat.subscribe("mural", (m) => {
          const d = m.data as MuralEvent | null;
          if (d && typeof d.id === "string" && typeof d.k === "string") cbRef.current.onMural?.(d);
        });
        // Convidado não tem caixa de DM (sem capability): pula a assinatura.
        if (!guest) {
          const dm = client.channels.get(ch.dm(officeId, myId));
          await dm.subscribe("message", (m) => cbRef.current.onChat("dm", m.data as ChatMessage));
          await dm.subscribe("ring", (m) => cbRef.current.onRing?.(m.data as RingMsg));
          await dm.subscribe("knock-answer", (m) => cbRef.current.onKnockAnswer?.(m.data as KnockAnswerMsg));
        }
        await channel.subscribe("jump", (m) => {
          if (m.clientId && m.clientId !== myId) cbRef.current.onJump?.(m.clientId);
        });
        await channel.subscribe("game", (m) => {
          if (m.clientId && m.clientId !== myId && m.data && typeof m.data === "object") cbRef.current.onGame?.(m.clientId, m.data as GameMsg);
        });
        await channel.subscribe("zone-music", (m) => {
          const d = m.data as (MusicEvent & { zone?: unknown }) | null;
          if (d && typeof d.zone === "string") cbRef.current.onZoneMusic?.(d.zone, d);
        });
        await channel.subscribe("board", (m) => {
          if (m.clientId && m.clientId !== myId && m.data && typeof m.data === "object") cbRef.current.onBoard?.(m.clientId, m.data as BoardMsg);
        });
        await channel.subscribe("punch", (m) => {
          const to = (m.data as { to?: unknown })?.to;
          if (m.clientId && m.clientId !== myId && typeof to === "string") cbRef.current.onPunch?.(m.clientId, to);
        });
        await channel.subscribe("react", (m) => {
          const d = m.data as ReactionMsg;
          if (m.clientId && m.clientId !== myId && d && typeof d.e === "string") cbRef.current.onReaction?.(m.clientId, d);
        });
        // Convidado não assina o canal de controle (sem capability).
        if (!guest) {
          const control = client.channels.get(ch.control(officeId));
          await control.subscribe((m) => {
            const data = m.data as ControlMsg;
            if (data?.type === "kick" && data.userId === myId) {
              finalStateRef.current = "kicked";
              setState("kicked");
              client.close();
            }
            cbRef.current.onControl(data);
          });
        }
      } catch (e) {
        if (!disposed && !finalStateRef.current) {
          console.warn("[realtime]", e);
        }
      }
    })();

    // Envio de movimento: no máximo 4/s e apenas quando algo mudou.
    const moveTimer = window.setInterval(() => {
      const latest = latestMoveRef.current;
      const sent = sentMoveRef.current;
      if (!latest || client.connection.state !== "connected") return;
      if (
        sent &&
        Math.abs(sent.x - latest.x) < 1 &&
        Math.abs(sent.y - latest.y) < 1 &&
        sent.d === latest.d &&
        sent.m === latest.m
      ) {
        return;
      }
      sentMoveRef.current = latest;
      channel.publish("move", latest).catch(() => {});
    }, MOVE_INTERVAL_MS);

    // Grava a posição na presença quando o jogador fica parado (para quem entrar depois).
    let lastPresencePos = { x: presenceRef.current.x, y: presenceRef.current.y };
    const presenceTimer = window.setInterval(() => {
      const latest = latestMoveRef.current;
      if (!latest || latest.m === 1 || client.connection.state !== "connected") return;
      if (Date.now() - latest.t < PRESENCE_POS_DEBOUNCE_MS) return;
      if (Math.abs(lastPresencePos.x - latest.x) < 2 && Math.abs(lastPresencePos.y - latest.y) < 2) return;
      lastPresencePos = { x: latest.x, y: latest.y };
      presenceRef.current = { ...presenceRef.current, x: Math.round(latest.x), y: Math.round(latest.y), dir: DIR_CODES[latest.d] };
      channel.presence.update(presenceRef.current).catch(() => {});
    }, 500);

    return () => {
      disposed = true;
      enteredRef.current = false;
      window.clearInterval(moveTimer);
      window.clearInterval(presenceTimer);
      try {
        channel.presence.leave().catch(() => {});
      } catch {
        /* conexão já encerrada */
      }
      client.close();
      clientRef.current = null;
      channelRef.current = null;
      roomChannelRef.current = null;
      rosterMap.clear();
      for (const id of Array.from(bridge.remotes.keys())) bridge.removeRemote(id);
    };
  }, [officeId, myId, maxOnline, bridge, applyMember, publishRoster, guest]);

  /** Chamado pela cena a cada movimento local (o envio é limitado pelo timer). */
  const reportMove = useCallback(
    (x: number, y: number, dir: PresenceData["dir"], moving: boolean) => {
      latestMoveRef.current = {
        x: Math.round(x),
        y: Math.round(y),
        d: DIR_CODES.indexOf(dir) as MoveMsg["d"],
        m: moving ? 1 : 0,
        t: Date.now(),
      };
    },
    [],
  );

  /** Atualiza campos da presença (mic, câmera, sala, zona...). */
  const updatePresence = useCallback((patch: Partial<PresenceData>) => {
    presenceRef.current = { ...presenceRef.current, ...patch };
    const channel = channelRef.current;
    const st = clientRef.current?.connection.state;
    // Conectando/caiu por um instante: o Ably guarda na fila e envia ao voltar (não perde o aviso).
    // Antes de entrar na presença, o enter já leva o estado atual.
    if (channel && enteredRef.current && (st === "connected" || st === "connecting" || st === "disconnected")) {
      channel.presence.update(presenceRef.current).catch(() => {});
    }
  }, []);

  /** Entra/sai do canal de chat da sala (pede novo token com a permissão). */
  const setRoomChannel = useCallback(
    async (roomId: string | null) => {
      const client = clientRef.current;
      const prev = roomChannelRef.current;
      if (prev) {
        prev.unsubscribe();
        prev.detach().catch(() => {});
        roomChannelRef.current = null;
      }
      roomIdRef.current = roomId;
      if (!client || !roomId) return;
      try {
        await client.auth.authorize();
        const rc = client.channels.get(ch.room(officeId, roomId));
        roomChannelRef.current = rc;
        await rc.subscribe("message", (m) => cbRef.current.onChat("room", m.data as ChatMessage));
        await rc.subscribe("music", (m) => cbRef.current.onMusic?.(m.data as MusicEvent));
        await rc.subscribe("knock", (m) => cbRef.current.onKnock?.(m.data as KnockMsg));
        await rc.subscribe("knock-resolved", (m) =>
          cbRef.current.onKnockResolved?.((m.data as { fromId?: string })?.fromId ?? ""),
        );
        if (roomIdRef.current === roomId) cbRef.current.onRoomReady?.(roomId);
      } catch (e) {
        console.warn("[realtime] chat da sala indisponível", e);
      }
    },
    [officeId],
  );

  /** Envia uma reação (emoji) para quem está por perto / na mesma sala. */
  const sendReaction = useCallback(
    (e: string) => {
      const msg: ReactionMsg = { e, roomId: presenceRef.current.roomId ?? null };
      cbRef.current.onReaction?.(myId, msg);
      const channel = channelRef.current;
      if (channel && clientRef.current?.connection.state === "connected") channel.publish("react", msg).catch(() => {});
    },
    [myId],
  );

  /** Soco de brincadeira em alguém por perto. */
  const sendPunch = useCallback(
    (to: string) => {
      cbRef.current.onPunch?.(myId, to);
      const channel = channelRef.current;
      if (channel && clientRef.current?.connection.state === "connected") channel.publish("punch", { to }).catch(() => {});
    },
    [myId],
  );

  const publishOffice = useCallback((name: string, data: unknown) => {
    const channel = channelRef.current;
    if (channel && clientRef.current?.connection.state === "connected") channel.publish(name, data).catch(() => {});
  }, []);
  const sendJump = useCallback(() => publishOffice("jump", {}), [publishOffice]);
  const sendGame = useCallback((data: GameMsg) => publishOffice("game", data), [publishOffice]);
  const sendBoard = useCallback((data: BoardMsg) => publishOffice("board", data), [publishOffice]);

  return { state, roster, reportMove, updatePresence, setRoomChannel, sendReaction, sendPunch, sendJump, sendGame, sendBoard };
}
