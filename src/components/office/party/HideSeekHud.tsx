"use client";

import { Hand } from "lucide-react";
import { useEffect, useState } from "react";
import type { PartyApi } from "@/lib/party/useParty";

/** Painel do esconde-esconde por cima do mapa: papel, tempo, quem falta e o botão Pegar. */
export function HideSeekHud({ party, meId, onOpen }: { party: PartyApi; meId: string; onOpen: () => void }) {
  const st = party.state!;
  const h = st.hide!;
  const [now, setNow] = useState(() => Date.now());
  const seeker = h.seeker === meId;
  const caught = h.caught.includes(meId);
  const canCatch = seeker && h.phase === "seeking";

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, []);
  // Tecla F = pegar.
  useEffect(() => {
    if (!canCatch) return;
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return;
      if (e.key === "f" || e.key === "F") party.act({ type: "catch" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canCatch, party]);

  const secs = Math.max(0, Math.ceil((h.endsAt + party.offset - now) / 1000));
  const left = st.players.filter((p) => p.id !== h.seeker && !h.caught.includes(p.id)).length;
  const seekerName = st.players.find((p) => p.id === h.seeker)?.name ?? "Alguém";
  const mm = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-20 z-30 flex flex-col items-center gap-2 px-3">
      <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-white/10 bg-[var(--panel)]/95 px-4 py-2 text-sm text-white shadow-2xl">
        <span className="font-semibold">
          {h.phase === "over"
            ? h.winner === "seeker"
              ? "Quem procurou venceu!"
              : "Quem se escondeu venceu!"
            : seeker
              ? h.phase === "hiding"
                ? "Você procura · contando… (olhos fechados)"
                : "Você procura 🔦"
              : caught
                ? "Você foi pego · assistindo 👻"
                : h.phase === "hiding"
                  ? `Esconda-se! ${seekerName} vai procurar`
                  : `${seekerName} está procurando 🙈`}
        </span>
        {h.phase !== "over" && <span className="rounded-lg bg-white/10 px-2 py-0.5 tabular-nums">⏱ {mm}</span>}
        <span className="text-[var(--muted)]">faltam {left}</span>
        <button type="button" onClick={onOpen} className="rounded-lg px-2 py-0.5 text-xs text-[var(--muted)] hover:bg-white/10 hover:text-white">
          {h.phase === "over" ? "Ver resultado" : "Sala"}
        </button>
      </div>
      {canCatch && (
        <button type="button" onClick={() => party.act({ type: "catch" })} className="pointer-events-auto btn-primary h-12 px-6 text-base shadow-2xl">
          <Hand size={18} /> Pegar <kbd className="ml-1 rounded bg-black/20 px-1.5 text-xs">F</kbd>
        </button>
      )}
    </div>
  );
}
