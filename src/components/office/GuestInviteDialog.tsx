"use client";

import { Check, Copy, Loader2, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";

interface Props {
  officeId: string;
  /** Sala atual (o link indica onde o convidado vai aparecer e quem aprova). */
  roomId: string | null;
  onClose: () => void;
}

interface LinkInfo {
  url: string;
  expiresAt: string;
  roomName: string | null;
}

/** Gera e mostra um link de visitante: copia o link e informa a validade. */
export function GuestInviteDialog({ officeId, roomId, onClose }: Props) {
  const [link, setLink] = useState<LinkInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const r = await fetch("/api/guest/link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ officeId, roomId }),
        });
        const j = (await r.json().catch(() => ({}))) as LinkInfo & { error?: string };
        if (!alive) return;
        if (!r.ok) setError(j.error ?? "Não foi possível gerar o link.");
        else setLink({ url: j.url, expiresAt: j.expiresAt, roomName: j.roomName });
      } catch {
        if (alive) setError("Sem conexão: não foi possível gerar o link.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [officeId, roomId]);

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard bloqueado: a pessoa copia manualmente do campo */
    }
  };

  const validade = link
    ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(link.expiresAt))
    : null;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-3 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Convidar visitante"
        className="panel-in w-full max-w-lg rounded-2xl border border-white/10 bg-[#131c42] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="flex items-center gap-2 font-semibold text-white">
          <UserPlus size={18} className="text-[#9fb6ff]" /> Convidar visitante
        </h2>
        <p className="mb-4 mt-1 text-sm text-[var(--muted)]">
          Mande este link para alguém de fora (um cliente, por exemplo). A pessoa abre, informa o nome e espera alguém
          daqui liberar a entrada. Ela entra como convidada e não precisa de conta.
        </p>

        {error ? (
          <p className="rounded-xl border border-[var(--coral)]/30 bg-[var(--coral)]/10 px-3 py-2 text-sm text-[#ffb4ad]">{error}</p>
        ) : !link ? (
          <p className="flex items-center gap-2 text-sm text-[var(--muted)]">
            <Loader2 size={16} className="animate-spin" /> Gerando o link…
          </p>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <input readOnly value={link.url} className="input h-10 flex-1 text-sm" aria-label="Link de visitante" onFocus={(e) => e.currentTarget.select()} />
              <button type="button" onClick={copy} className="btn-primary h-10 shrink-0 px-3 text-sm" aria-label="Copiar link">
                {copied ? <Check size={16} /> : <Copy size={16} />}
                {copied ? "Copiado" : "Copiar"}
              </button>
            </div>
            <p className="mt-3 text-xs text-[var(--muted)]">
              Vale até <span className="text-white">{validade}</span> (24 h) e pode ser usado por mais de uma pessoa — cada
              uma pede aprovação. {link.roomName ? `Aprovação vai para quem está em “${link.roomName}”.` : "A aprovação vai para quem gerou o link."}
            </p>
          </>
        )}

        <div className="mt-5 flex justify-end">
          <button type="button" onClick={onClose} className="btn-ghost h-9 px-4 text-sm">
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
