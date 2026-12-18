"use client";

import { Clock, ExternalLink, Pencil, Pin, PinOff, RotateCcw, Trash2 } from "lucide-react";
import { colorInfo, expiryLabel, timeAgo, type MuralCard } from "@/lib/mural";

/** Inclinação leve e diferente para cada card (fica com cara de post-it na cortiça). */
function tilt(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return ((Math.abs(h) % 5) - 2) * 0.45;
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

interface Props {
  card: MuralCard;
  now: number;
  canEdit: boolean;
  /** Filtro "Vencidos": mostra "Reativar" no lugar de "Fixar". */
  expired: boolean;
  busy: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onPin: () => void;
  onReactivate: () => void;
}

/** Um card do mural (post-it). */
export function MuralCardView({ card, now, canEdit, expired, busy, onEdit, onDelete, onPin, onReactivate }: Props) {
  const c = colorInfo(card.color);
  const host = card.linkUrl ? hostOf(card.linkUrl) : "";
  const soon = card.expiresAt && !expired && new Date(card.expiresAt).getTime() - now < 24 * 60 * 60 * 1000;
  return (
    <article
      className="relative flex flex-col gap-2 rounded-md p-3.5 pt-4 shadow-[0_10px_18px_-10px_rgba(0,0,0,0.65)]"
      style={{ background: c.bg, color: c.ink, transform: `rotate(${tilt(card.id)}deg)`, borderTop: `6px solid ${c.edge}` }}
      aria-label={`Card: ${card.title}`}
    >
      {/* alfinete */}
      <span aria-hidden className="absolute -top-2.5 left-1/2 h-4 w-4 -translate-x-1/2 rounded-full border-2 border-white/80 bg-[#e0564c] shadow" />
      {card.pinned && (
        <span className="inline-flex w-fit items-center gap-1 rounded-full bg-black/10 px-2 py-0.5 text-[11px] font-semibold">
          <Pin size={11} /> Fixado no topo
        </span>
      )}
      <h3 className="break-words text-[15px] font-bold leading-snug">{card.title}</h3>
      {card.body && <p className="whitespace-pre-wrap break-words text-sm leading-relaxed opacity-90">{card.body}</p>}
      {card.imageUrl && (
        <a href={card.imageUrl} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded border border-black/10 bg-white/40" title="Ver a imagem inteira">
          {/* eslint-disable-next-line @next/next/no-img-element -- link assinado temporário do Storage */}
          <img src={card.imageUrl} alt={`Imagem do card ${card.title}`} loading="lazy" className="max-h-72 w-full object-cover" />
        </a>
      )}
      {card.linkUrl && (
        <a
          href={card.linkUrl}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="inline-flex w-fit max-w-full items-center gap-1.5 rounded-lg bg-black/80 px-3 py-2 text-sm font-semibold text-white hover:bg-black"
        >
          <ExternalLink size={15} className="shrink-0" /> <span className="shrink-0 whitespace-nowrap">Abrir link</span>
          {host && <span className="min-w-0 truncate text-xs font-normal text-white/70">· {host}</span>}
        </a>
      )}
      {card.expiresAt && (
        <span className={`inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${expired ? "bg-[#7a1f1a]/15 text-[#7a1f1a]" : soon ? "bg-[#b45309]/15" : "bg-black/10"}`}>
          <Clock size={11} /> {expiryLabel(card.expiresAt, now)}
        </span>
      )}
      <footer className="mt-auto pt-1 text-[11.5px] opacity-75">
        por <strong className="font-semibold">{card.authorName}</strong> · {timeAgo(card.createdAt, now)}
        {card.edited && <span title={card.editedByName ? `Editado por ${card.editedByName}` : undefined}> · editado</span>}
      </footer>
      {canEdit && (
        <div className="-mx-1 flex flex-wrap gap-1 border-t border-black/10 pt-2">
          {expired ? (
            <ActionBtn onClick={onReactivate} disabled={busy} label="Reativar" icon={<RotateCcw size={14} />} title="Volta para o mural, sem validade" />
          ) : (
            <ActionBtn
              onClick={onPin}
              disabled={busy}
              label={card.pinned ? "Desafixar" : "Fixar"}
              icon={card.pinned ? <PinOff size={14} /> : <Pin size={14} />}
              title={card.pinned ? "Tirar do topo" : "Deixar no topo do mural"}
            />
          )}
          <ActionBtn onClick={onEdit} disabled={busy} label="Editar" icon={<Pencil size={14} />} />
          <ActionBtn onClick={onDelete} disabled={busy} label="Apagar" icon={<Trash2 size={14} />} danger />
        </div>
      )}
    </article>
  );
}

function ActionBtn({ onClick, disabled, label, icon, title, danger }: { onClick: () => void; disabled: boolean; label: string; icon: React.ReactNode; title?: string; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title ?? label}
      className={`inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-semibold transition disabled:opacity-40 ${danger ? "hover:bg-[#b91c1c]/15 hover:text-[#7f1d1d]" : "hover:bg-black/10"}`}
    >
      {icon} {label}
    </button>
  );
}
