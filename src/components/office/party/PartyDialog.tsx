"use client";

import { Crown, Eye, Map as MapIcon, Pencil, Search, Type, Users, X } from "lucide-react";
import { useEffect, useState } from "react";
import { GARTIC_THEME_KEYS, STOP_CATEGORIES, STOP_DEFAULT } from "@/lib/party/logic";
import { HIDE_SECS, PARTY_LABEL, type PartyApi, type PartyKind, SEEK_SECS } from "@/lib/party/useParty";
import { GarticGame } from "./GarticGame";
import { StopGame } from "./StopGame";

const GAMES: { kind: PartyKind; icon: React.ReactNode; desc: string }[] = [
  { kind: "gartic", icon: <Pencil size={22} />, desc: "Um desenha a palavra sorteada, os outros adivinham no chat. Vários temas." },
  { kind: "stop", icon: <Type size={22} />, desc: "Adedonha: sai uma letra e todo mundo preenche as categorias. Quem completar grita STOP." },
  { kind: "hide", icon: <Search size={22} />, desc: "No mapa do escritório, com as luzes apagadas. Quem procura enxerga pouco mas corre mais." },
];

/** Sala de jogos em grupo: escolhe o jogo, junta a turma e joga. */
export function PartyDialog({ party, me, onClose }: { party: PartyApi; me: { id: string; name: string }; onClose: () => void }) {
  const st = party.state;
  const [theme, setTheme] = useState("Tudo misturado");
  const [rounds, setRounds] = useState(1);
  const [turnSecs, setTurnSecs] = useState(80);
  const [cats, setCats] = useState<string[]>(STOP_DEFAULT);
  const [stopRounds, setStopRounds] = useState(5);

  // Ao abrir, pergunta se já existe uma sala aberta.
  useEffect(() => {
    party.hello();
  }, [party]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const joined = party.joined;
  const hostName = st?.players.find((p) => p.id === st.host)?.name ?? "Alguém";
  const ranking = st ? [...st.players].sort((a, b) => b.score - a.score) : [];

  const start = () => {
    if (!st) return;
    const opts = st.kind === "gartic" ? { theme, rounds, turnSecs } : st.kind === "stop" ? { categories: cats, rounds: stopRounds } : {};
    party.act({ type: "start", opts });
    if (st.kind === "hide") onClose();
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3">
      <div role="dialog" aria-label="Sala de jogos" className="panel-in max-h-[calc(100dvh-24px)] w-full max-w-5xl overflow-y-auto rounded-2xl border border-white/10 bg-[var(--panel)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <h2 className="font-semibold text-white">🎲 Sala de jogos{st ? ` · ${PARTY_LABEL[st.kind]}` : ""}</h2>
            <p className="text-xs text-[var(--muted)]">
              {!st
                ? "Escolha um jogo e chame a turma."
                : st.phase === "lobby"
                  ? `Sala de ${hostName} · ${st.players.length} ${st.players.length === 1 ? "pessoa" : "pessoas"}`
                  : st.phase === "playing"
                    ? joined
                      ? "Partida em andamento"
                      : "Partida em andamento (você está assistindo)"
                    : "Fim de jogo"}
            </p>
          </div>
          <button type="button" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-lg text-[var(--muted)] hover:bg-white/10 hover:text-white" aria-label="Fechar">
            <X size={18} />
          </button>
        </header>

        <div className="p-4">
          {!st && (
            <div className="grid gap-3 sm:grid-cols-3">
              {GAMES.map((g) => (
                <div key={g.kind} className="flex flex-col rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                  <span className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-[var(--amber)]/15 text-[var(--amber)]">{g.icon}</span>
                  <h3 className="font-semibold text-white">{PARTY_LABEL[g.kind]}</h3>
                  <p className="mt-1 flex-1 text-sm text-[var(--muted)]">{g.desc}</p>
                  <button type="button" onClick={() => party.create(g.kind)} className="btn-primary mt-4 h-10 px-4 text-sm">
                    Criar sala
                  </button>
                </div>
              ))}
            </div>
          )}

          {st && st.phase === "lobby" && (
            <div className="grid gap-4 md:grid-cols-[1fr_280px]">
              <div className="space-y-4">
                {party.isHost ? (
                  <>
                    {st.kind === "gartic" && (
                      <div className="grid gap-3 sm:grid-cols-3">
                        <label className="block">
                          <span className="mb-1 block text-xs text-[var(--muted)]">Tema</span>
                          <select value={theme} onChange={(e) => setTheme(e.target.value)} className="input h-10 text-sm">
                            {GARTIC_THEME_KEYS.map((t) => (
                              <option key={t}>{t}</option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs text-[var(--muted)]">Vezes de cada um desenhar</span>
                          <select value={rounds} onChange={(e) => setRounds(Number(e.target.value))} className="input h-10 text-sm">
                            {[1, 2, 3].map((n) => (
                              <option key={n} value={n}>{n}</option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs text-[var(--muted)]">Tempo para desenhar</span>
                          <select value={turnSecs} onChange={(e) => setTurnSecs(Number(e.target.value))} className="input h-10 text-sm">
                            {[60, 80, 100, 120].map((n) => (
                              <option key={n} value={n}>{n} segundos</option>
                            ))}
                          </select>
                        </label>
                      </div>
                    )}
                    {st.kind === "stop" && (
                      <div className="space-y-3">
                        <div>
                          <span className="mb-1 block text-xs text-[var(--muted)]">Categorias (3 a 10)</span>
                          <div className="flex flex-wrap gap-1.5">
                            {STOP_CATEGORIES.map((c) => {
                              const on = cats.includes(c);
                              return (
                                <button
                                  key={c}
                                  type="button"
                                  onClick={() => setCats((x) => (on ? (x.length > 3 ? x.filter((y) => y !== c) : x) : x.length < 10 ? [...x, c] : x))}
                                  className={`rounded-lg px-2.5 py-1 text-sm ${on ? "bg-[var(--amber)] text-white" : "bg-white/5 text-[var(--muted)] hover:bg-white/10"}`}
                                >
                                  {c}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <label className="block max-w-[200px]">
                          <span className="mb-1 block text-xs text-[var(--muted)]">Rodadas</span>
                          <select value={stopRounds} onChange={(e) => setStopRounds(Number(e.target.value))} className="input h-10 text-sm">
                            {[3, 5, 7, 10].map((n) => (
                              <option key={n} value={n}>{n}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                    )}
                    {st.kind === "hide" && (
                      <p className="rounded-xl bg-white/5 p-3 text-sm text-[var(--muted)]">
                        Um sorteado procura. Os outros têm {HIDE_SECS} segundos para se esconder pelo escritório (quem procura fica parado e no escuro).
                        Depois as luzes apagam: quem procura enxerga pouco mas corre mais; quem se esconde enxerga mais, com escuro em volta, e anda mais
                        devagar. Chegue perto e clique em <strong className="text-white">Pegar</strong> (ou tecla F). Quem é pego fica assistindo. Se o
                        tempo ({SEEK_SECS / 60} minutos) acabar, quem se escondeu vence.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={start} disabled={st.players.length < 2} className="btn-primary h-10 px-5 text-sm disabled:opacity-40">
                        Começar ({st.players.length} {st.players.length === 1 ? "pessoa" : "pessoas"})
                      </button>
                      <button type="button" onClick={party.close} className="btn-ghost h-10 px-4 text-sm">
                        Fechar sala
                      </button>
                    </div>
                    {st.players.length < 2 && <p className="text-xs text-[var(--muted)]">Precisa de pelo menos 2 pessoas. Chame alguém para clicar na porta da sala de jogos.</p>}
                  </>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm text-white">
                      {hostName} abriu uma sala de <strong>{PARTY_LABEL[st.kind]}</strong>. {joined ? "Aguardando começar…" : "Quer entrar?"}
                    </p>
                    {joined ? (
                      <button type="button" onClick={party.close} className="btn-ghost h-10 px-4 text-sm">
                        Sair da sala
                      </button>
                    ) : (
                      <button type="button" onClick={() => party.act({ type: "join", name: me.name })} className="btn-primary h-10 px-5 text-sm">
                        <Users size={16} /> Entrar na sala
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="rounded-xl bg-white/5 p-3">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Na sala</h3>
                <ul className="space-y-1 text-sm">
                  {st.players.map((p) => (
                    <li key={p.id} className="flex items-center gap-1.5 text-white">
                      {p.id === st.host && <Crown size={13} className="text-[var(--amber)]" />}
                      {p.name}
                      {p.id === me.id ? <span className="text-xs text-[var(--muted)]">(você)</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {st && st.phase === "playing" && st.kind === "gartic" && st.gartic && <GarticGame party={party} meId={me.id} />}
          {st && st.phase === "playing" && st.kind === "stop" && st.stop && <StopGame party={party} meId={me.id} />}
          {st && st.phase === "playing" && st.kind === "hide" && (
            <div className="grid place-items-center gap-3 py-8 text-center">
              <p className="text-white">O esconde-esconde está rolando no mapa do escritório.</p>
              <button type="button" onClick={onClose} className="btn-primary h-10 px-5 text-sm">
                <MapIcon size={16} /> {joined ? "Voltar para o jogo" : "Ver o mapa"}
              </button>
            </div>
          )}

          {st && st.phase === "over" && (
            <div className="mx-auto max-w-md space-y-4 py-4 text-center">
              <div className="font-pixel text-3xl text-white">
                {st.kind === "hide" && st.hide?.winner ? (st.hide.winner === "seeker" ? "Quem procurou venceu! 🔦" : "Quem se escondeu venceu! 🙈") : "Fim de jogo! 🏆"}
              </div>
              <ol className="space-y-1 text-left">
                {ranking.map((p, i) => (
                  <li key={p.id} className={`flex justify-between rounded-lg px-3 py-1.5 ${i === 0 ? "bg-[var(--amber)]/20 text-white" : "bg-white/5 text-white"}`}>
                    <span>
                      {i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `${i + 1}.`} {p.name}
                    </span>
                    <span className="tabular-nums">{p.score} pts</span>
                  </li>
                ))}
              </ol>
              {party.isHost ? (
                <div className="flex justify-center gap-2">
                  <button type="button" onClick={() => party.act({ type: "lobby" })} className="btn-primary h-10 px-5 text-sm">
                    Jogar de novo
                  </button>
                  <button type="button" onClick={party.close} className="btn-ghost h-10 px-4 text-sm">
                    Fechar sala
                  </button>
                </div>
              ) : (
                <p className="text-xs text-[var(--muted)]">{hostName} decide se joga de novo.</p>
              )}
            </div>
          )}

          {st && !joined && st.phase === "playing" && st.kind !== "hide" && (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-[var(--muted)]">
              <Eye size={13} /> Você está assistindo. Na próxima partida, entre na sala para jogar.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
