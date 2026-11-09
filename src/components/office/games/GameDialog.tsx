"use client";

import { Bot, Eye, Users, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GameMsg } from "@/lib/realtime/channels";
import type { RosterEntry } from "@/lib/realtime/useOfficeRealtime";
import { ArcadeGame, type ArcadeNet } from "./ArcadeGame";
import { PaddleGame, type PaddleNet, type PaddleRole } from "./PaddleGame";
import { Pool8Game, type PoolNet } from "./Pool8Game";

export interface GameTable {
  /** Identifica a mesa (ex.: "pingPong-12"). */
  key: string;
  type: "pingPong" | "foosball" | "poolTable" | "arcade";
  label: string;
}

export type GameBus = Set<(fromId: string, msg: GameMsg) => void>;

type Phase = "matching" | "waiting" | "playing" | "watching";

/** Janela de jogo de uma mesa. Pingue-pongue e totó são para 2 pessoas (ou contra o computador). */
export function GameDialog({
  table,
  me,
  roster,
  bus,
  send,
  onClose,
  onWatching,
}: {
  table: GameTable;
  me: { id: string; name: string };
  roster: RosterEntry[];
  bus: GameBus;
  send: (msg: GameMsg) => void;
  onClose: () => void;
  /** Avisa se a pessoa está só assistindo (assim não "ocupa" a mesa na presença). */
  onWatching?: (watching: boolean) => void;
}) {
  const twoPlayer = table.type === "pingPong" || table.type === "foosball" || table.type === "poolTable";
  const isPool = table.type === "poolTable";
  // Quem já está nesta mesa quando eu chego. Mesa cheia (2 jogando, ou alguém no fliperama): assiste.
  const [players] = useState(() => roster.filter((r) => r.id !== me.id && r.data.game === table.key));
  const [watching] = useState(() => (twoPlayer ? players.length >= 2 : players.length >= 1));
  const [host] = useState(() => (twoPlayer && !watching ? players[0] ?? null : null));
  const [phase, setPhase] = useState<Phase>(watching ? "watching" : host ? "matching" : twoPlayer ? "waiting" : "playing");
  /** Assistindo: quem é o anfitrião (jogador 1) — descoberto pelas mensagens. */
  const [watchHost, setWatchHost] = useState<string | null>(null);
  const watchIds = useRef(new Set(players.map((p) => p.id)));
  const listenersArcade = useRef(new Set<(d: unknown) => void>());

  useEffect(() => {
    onWatching?.(watching);
  }, [watching, onWatching]);
  const [role, setRole] = useState<PaddleRole>("cpu");
  const [opponent, setOpponent] = useState<{ id: string; name: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const opponentRef = useRef<string | null>(null);
  const phaseRef = useRef(phase);
  const roleRef = useRef(role);
  const listeners = useRef(new Set<{ onState?: (s: number[]) => void; onPaddle?: (y: number) => void; onPool?: (d: unknown) => void }>());

  useEffect(() => {
    phaseRef.current = phase;
    roleRef.current = role;
  }, [phase, role]);

  const nameOf = useCallback((id: string) => roster.find((r) => r.id === id)?.data.name ?? "Adversário", [roster]);

  // Mensagens da mesa.
  useEffect(() => {
    const handler = (fromId: string, msg: GameMsg) => {
      if (msg.table !== table.key) return;
      // Assistindo: recebe tudo o que os jogadores trocam nesta mesa (o canal é o mesmo para todos).
      if (watching) {
        // Pedidos de outros espectadores não interessam.
        if (fromId === me.id || (msg.k === "pool" && msg.to === "*")) return;
        if (!watchIds.current.has(fromId) && !roster.some((r) => r.id === fromId && r.data.game === table.key)) return;
        watchIds.current.add(fromId);
        if (msg.k === "state") {
          setWatchHost((h) => h ?? fromId);
          for (const l of listeners.current) l.onState?.(msg.s);
        } else if (msg.k === "pool") {
          const t = (msg.d as { t?: string } | null)?.t;
          if (t === "view") setWatchHost((h) => h ?? fromId);
          for (const l of listeners.current) l.onPool?.(msg.d);
        } else if (msg.k === "arcade") {
          for (const l of listenersArcade.current) l(msg.d);
        }
        return;
      }
      // Pedido de quem está assistindo (endereçado a todos da mesa).
      if (msg.to === "*") {
        if (msg.k === "pool") for (const l of listeners.current) l.onPool?.(msg.d);
        if (msg.k === "arcade") for (const l of listenersArcade.current) l(msg.d);
        return;
      }
      if (msg.to !== me.id) return;
      if (msg.k === "join") {
        // Aceita adversário se estou esperando ou jogando contra o computador.
        if (opponentRef.current || phaseRef.current === "matching") return;
        opponentRef.current = fromId;
        setOpponent({ id: fromId, name: nameOf(fromId) });
        setRole("host");
        setPhase("playing");
        setNotice(null);
        send({ k: "start", table: table.key, to: fromId });
      } else if (msg.k === "start") {
        if (phaseRef.current !== "matching") return;
        opponentRef.current = fromId;
        setOpponent({ id: fromId, name: nameOf(fromId) });
        setRole("guest");
        setPhase("playing");
      } else if (msg.k === "state") {
        if (fromId === opponentRef.current) for (const l of listeners.current) l.onState?.(msg.s);
      } else if (msg.k === "paddle") {
        if (fromId === opponentRef.current) for (const l of listeners.current) l.onPaddle?.(msg.y);
      } else if (msg.k === "pool") {
        if (fromId === opponentRef.current) for (const l of listeners.current) l.onPool?.(msg.d);
      } else if (msg.k === "leave") {
        if (fromId !== opponentRef.current) return;
        opponentRef.current = null;
        setOpponent(null);
        setRole("cpu");
        setPhase("waiting");
        setNotice(`${nameOf(fromId)} saiu da mesa.`);
      }
    };
    bus.add(handler);
    return () => {
      bus.delete(handler);
    };
  }, [bus, me.id, table.key, send, nameOf, watching, roster]);

  // Chegando numa mesa com alguém: pede para jogar. Sem resposta em 4s, a mesa está ocupada.
  useEffect(() => {
    if (!host || watching) return;
    send({ k: "join", table: table.key, to: host.id });
    const t = window.setTimeout(() => {
      if (phaseRef.current === "matching") {
        setPhase("waiting");
        setNotice(`${host.data.name} já está jogando com outra pessoa.`);
      }
    }, 4000);
    return () => window.clearTimeout(t);
  }, [host, send, table.key, watching]);

  // Ao fechar, avisa o adversário.
  useEffect(() => {
    return () => {
      if (opponentRef.current) send({ k: "leave", table: table.key, to: opponentRef.current });
    };
  }, [send, table.key]);

  const net = useMemo<PaddleNet>(
    () => ({
      sendState: (s) => opponentRef.current && send({ k: "state", table: table.key, to: opponentRef.current, s }),
      sendPaddle: (y) => opponentRef.current && send({ k: "paddle", table: table.key, to: opponentRef.current, y }),
      listen: (h) => {
        listeners.current.add(h);
        return () => {
          listeners.current.delete(h);
        };
      },
    }),
    [send, table.key],
  );

  const poolNet = useMemo<PoolNet>(
    () => ({
      send: (d) => {
        // Espectador só fala com a mesa toda (pedido de estado).
        if (watching) send({ k: "pool", table: table.key, to: "*", d });
        else if (opponentRef.current) send({ k: "pool", table: table.key, to: opponentRef.current, d });
      },
      listen: (h) => {
        const l = { onPool: h };
        listeners.current.add(l);
        return () => {
          listeners.current.delete(l);
        };
      },
    }),
    [send, table.key, watching],
  );

  /** Fliperama: o jogador transmite para "*"; o espectador pede a transmissão ao jogador. */
  const arcadeNet = useMemo<ArcadeNet>(
    () => ({
      send: (d) => {
        send({ k: "arcade", table: table.key, to: "*", d });
      },
      listen: (h) => {
        listenersArcade.current.add(h);
        return () => {
          listenersArcade.current.delete(h);
        };
      },
    }),
    [send, table.key],
  );

  // Nomes de quem está jogando (para quem assiste).
  const p1 = watchHost ?? players[0]?.id ?? null;
  const p2 = players.find((p) => p.id !== p1)?.id ?? null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3">
      <div role="dialog" aria-label={table.label} className={`panel-in w-full ${isPool ? "max-w-3xl" : "max-w-2xl"} max-h-[calc(100dvh-24px)] overflow-y-auto rounded-2xl border border-white/10 bg-[var(--panel)] shadow-2xl`}>
        <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <h2 className="font-semibold text-white">{table.label}</h2>
            <p className="text-xs text-[var(--muted)]">
              {watching
                ? `Assistindo ${players.map((p) => p.data.name).join(" × ")}`
                : twoPlayer
                ? opponent
                  ? `Partida contra ${opponent.name}`
                  : phase === "playing"
                    ? isPool
                      ? "Treino sozinho — se alguém chegar na mesa, vira partida de verdade"
                      : "Contra o computador — se alguém sentar na mesa, vira partida de verdade"
                    : isPool
                    ? "8 ball para 2 pessoas: lisas contra listradas"
                    : "Mesa para 2 pessoas"
                : "Jogo individual com recorde"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg text-[var(--muted)] hover:bg-white/10 hover:text-white"
            aria-label="Sair do jogo"
          >
            <X size={18} />
          </button>
        </header>
        <div className="p-4">
          {phase === "matching" && (
            <div className="grid h-56 place-items-center text-center text-sm text-[var(--muted)]">
              <div>
                <span className="loader-pixel mx-auto mb-4" aria-hidden />
                Chamando {host?.data.name} para jogar…
              </div>
            </div>
          )}
          {phase === "waiting" && (
            <div className="grid h-56 place-items-center text-center">
              <div className="space-y-3">
                {notice && <p className="text-sm text-[#ffcf8a]">{notice}</p>}
                <p className="flex items-center justify-center gap-2 text-sm text-white">
                  <Users size={16} /> Aguardando alguém chegar na mesa para jogar com você…
                </p>
                <p className="text-xs text-[var(--muted)]">Quem clicar nesta mesa entra direto na sua partida.</p>
                <button
                  type="button"
                  onClick={() => {
                    setRole("cpu");
                    setPhase("playing");
                  }}
                  className="btn-primary h-10 px-4 text-sm"
                >
                  <Bot size={16} /> {isPool ? "Treinar sozinho" : "Jogar contra o computador"}
                </button>
              </div>
            </div>
          )}
          {phase === "playing" && (table.type === "pingPong" || table.type === "foosball") && (
            <PaddleGame
              key={`${role}-${opponent?.id ?? "cpu"}`}
              theme={table.type === "pingPong" ? "pingpong" : "foosball"}
              role={role}
              myName={me.name}
              opponentName={opponent?.name ?? "Computador"}
              net={role === "cpu" ? null : net}
            />
          )}
          {phase === "playing" && isPool && (
            <Pool8Game
              key={`${role}-${opponent?.id ?? "solo"}`}
              role={role === "cpu" ? "solo" : role}
              myName={me.name}
              opponentName={opponent?.name ?? ""}
              net={role === "cpu" ? null : poolNet}
            />
          )}
          {phase === "playing" && table.type === "arcade" && <ArcadeGame net={arcadeNet} />}
          {phase === "watching" && (
            <>
              <p className="mb-2 flex items-center gap-1.5 text-xs text-[var(--muted)]">
                <Eye size={13} /> Você está assistindo. Quando a mesa vagar, clique de novo nela para jogar.
              </p>
              {(table.type === "pingPong" || table.type === "foosball") && (
                <PaddleGame
                  key={`watch-${p1}`}
                  theme={table.type === "pingPong" ? "pingpong" : "foosball"}
                  role="watch"
                  myName={p1 ? nameOf(p1) : "Jogador 1"}
                  opponentName={p2 ? nameOf(p2) : "Jogador 2"}
                  net={net}
                />
              )}
              {isPool && (
                <Pool8Game role="watch" myName={p1 ? nameOf(p1) : "Jogador 1"} opponentName={p2 ? nameOf(p2) : "Jogador 2"} net={poolNet} />
              )}
              {table.type === "arcade" && (
                <ArcadeGame net={arcadeNet} watch playerId={players[0]?.id ?? null} playerName={players[0]?.data.name ?? "a pessoa"} />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
