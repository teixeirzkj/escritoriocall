"use client";

import { Hand } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { validAnswer } from "@/lib/party/logic";
import type { PartyApi } from "@/lib/party/useParty";

/** Stop (adedonha): letra sorteada, todo mundo preenche; quem completar pode gritar STOP. */
export function StopGame({ party, meId }: { party: PartyApi; meId: string }) {
  const st = party.state!;
  const s = st.stop!;
  const joined = st.players.some((p) => p.id === meId);
  const [answers, setAnswers] = useState<string[]>(() => s.categories.map(() => ""));
  const [now, setNow] = useState(() => Date.now());
  const sentRef = useRef<string>("");
  const roundKey = `${s.round}-${s.letter}`;

  // Rodada nova: campos em branco.
  const [lastRound, setLastRound] = useState(roundKey);
  if (lastRound !== roundKey) {
    setLastRound(roundKey);
    setAnswers(s.categories.map(() => ""));
  }

  // Alguém gritou STOP (ou acabou o tempo): manda as respostas na hora.
  useEffect(() => {
    if (!joined || s.phase !== "collecting" || sentRef.current === roundKey) return;
    sentRef.current = roundKey;
    party.act({ type: "answers", list: answers });
  }, [s.phase, joined, roundKey, answers, party]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, []);

  const secs = Math.max(0, Math.ceil((s.endsAt + party.offset - now) / 1000));
  const allFilled = answers.every((a) => validAnswer(a, s.letter));
  const total = (pid: string) => (s.scores[pid] ?? []).reduce((a, b) => a + b, 0);
  const ranking = [...st.players].sort((a, b) => b.score - a.score);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/5 px-4 py-3">
        <div className="flex items-center gap-4">
          <div className="grid h-16 w-16 place-items-center rounded-2xl bg-[var(--amber)] font-pixel text-4xl text-white shadow-lg">{s.letter}</div>
          <div className="text-sm text-[var(--muted)]">
            Rodada {s.round} de {s.rounds}
            <div className="text-white">
              {s.phase === "answering" && "Preencha tudo com a letra sorteada."}
              {s.phase === "collecting" && "STOP! Recolhendo as respostas…"}
              {s.phase === "review" && "Conferência da rodada"}
            </div>
          </div>
        </div>
        {s.phase === "answering" && (
          <span className={`rounded-lg px-2 py-0.5 text-sm font-semibold tabular-nums ${secs <= 15 ? "bg-[#3a2228] text-[#ff9b92]" : "bg-white/10 text-white"}`}>⏱ {secs}s</span>
        )}
      </div>

      {s.phase !== "review" ? (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            {s.categories.map((c, i) => (
              <label key={c} className="block">
                <span className="mb-1 block text-xs text-[var(--muted)]">{c}</span>
                <input
                  value={answers[i] ?? ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    setAnswers((a) => a.map((x, j) => (j === i ? v : x)));
                  }}
                  disabled={!joined || s.phase !== "answering"}
                  maxLength={40}
                  placeholder={`${s.letter}…`}
                  className={`input h-10 text-sm ${answers[i] && !validAnswer(answers[i], s.letter) ? "ring-1 ring-[var(--coral)]" : ""}`}
                />
              </label>
            ))}
          </div>
          {joined && (
            <button
              type="button"
              disabled={s.phase !== "answering" || !allFilled}
              onClick={() => party.act({ type: "stop" })}
              className="btn-primary h-12 w-full text-lg disabled:opacity-40"
              title={allFilled ? "Parar a rodada" : "Preencha todos os campos com a letra para poder dar STOP"}
            >
              <Hand size={20} /> STOP!
            </button>
          )}
        </>
      ) : (
        <div className="space-y-2">
          <div className="overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-white/5 text-left text-xs text-[var(--muted)]">
                <tr>
                  <th className="px-2 py-2 font-medium">Categoria</th>
                  {st.players.map((p) => (
                    <th key={p.id} className="px-2 py-2 font-medium">
                      {p.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {s.categories.map((c, ci) => (
                  <tr key={c}>
                    <td className="px-2 py-1.5 text-[var(--muted)]">{c}</td>
                    {st.players.map((p) => {
                      const ans = s.answers[p.id]?.[ci] ?? "";
                      const pts = s.scores[p.id]?.[ci] ?? 0;
                      const annulled = Boolean(s.invalid[`${p.id}:${ci}`]);
                      return (
                        <td key={p.id} className="px-2 py-1.5">
                          <button
                            type="button"
                            disabled={!party.isHost || !ans}
                            onClick={() => party.act({ type: "invalid", pid: p.id, c: ci })}
                            title={party.isHost ? "Clique para anular/validar esta resposta" : undefined}
                            className={`text-left ${annulled ? "line-through opacity-50" : ""} ${party.isHost && ans ? "hover:underline" : ""}`}
                          >
                            <span className="text-white">{ans || "—"}</span>{" "}
                            <span className={pts === 10 ? "text-emerald-300" : pts === 5 ? "text-[#ffcf8a]" : "text-[var(--muted)]"}>+{pts}</span>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr className="bg-white/5 font-semibold">
                  <td className="px-2 py-1.5 text-white">Rodada</td>
                  {st.players.map((p) => (
                    <td key={p.id} className="px-2 py-1.5 text-white">
                      +{total(p.id)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-xs text-[var(--muted)]">
            Única: 10 pontos · repetida: 5 · vazia ou com outra letra: 0.
            {party.isHost ? " Você comanda a partida: clique numa resposta para anular (ex.: palavra que não existe)." : " Quem criou a sala pode anular respostas."}
          </p>
          {party.isHost && (
            <button type="button" onClick={() => party.act({ type: "next" })} className="btn-primary h-10 px-5">
              {s.round >= s.rounds ? "Ver resultado final" : "Próxima rodada"}
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2 text-sm">
        {ranking.map((p, i) => (
          <span key={p.id} className="rounded-lg bg-white/5 px-2 py-1 text-white">
            {i + 1}. {p.name} <span className="text-[var(--muted)]">{p.score}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
