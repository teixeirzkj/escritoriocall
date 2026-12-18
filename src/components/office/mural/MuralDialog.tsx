"use client";

import { Archive, Plus, StickyNote, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { isExpired, sortCards, type MuralCard } from "@/lib/mural";
import type { MuralApi } from "./api";
import { MuralCardView } from "./MuralCardView";
import { MuralEditor, type EditorResult } from "./MuralEditor";

interface Props {
  api: MuralApi;
  /** Quem pode mexer (membro). O servidor confere de novo; convidado só vê. */
  canEdit: boolean;
  /** Muda quando chega um aviso em tempo real (alguém mexeu no mural): recarrega a lista. */
  version: number;
  /** Mensagem curta de sucesso/erro (toast do escritório). */
  notify: (text: string, tone: "success" | "error" | "info") => void;
  onClose: () => void;
}

type View = "active" | "expired";

/** Mural da equipe: cards em grade, com criar, editar, fixar, vencidos e apagar. */
export function MuralDialog({ api, canEdit: canEditProp, version, notify, onClose }: Props) {
  const [view, setView] = useState<View>("active");
  const [cards, setCards] = useState<MuralCard[] | null>(null);
  const [canEdit, setCanEdit] = useState(canEditProp);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [editing, setEditing] = useState<{ card: MuralCard | null } | null>(null);
  const [confirm, setConfirm] = useState<MuralCard | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expiredCount, setExpiredCount] = useState<number | null>(null);
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  const switchView = (v: View) => {
    if (v === view) return;
    viewRef.current = v;
    setCards(null);
    setView(v);
  };

  const load = useCallback(
    (v: View) =>
      api.list(v).then(
        (r) => {
          if (viewRef.current !== v) return;
          setCards(r.cards);
          setCanEdit(r.canEdit);
          setError(null);
          if (v === "expired") setExpiredCount(r.cards.length);
        },
        (e: unknown) => setError(e instanceof Error ? e.message : "Não foi possível carregar o mural."),
      ),
    [api],
  );

  // Abre, troca de filtro ou alguém mexeu no mural: recarrega.
  useEffect(() => {
    void load(view);
  }, [load, view, version]);

  // Quantos vencidos (para o rótulo do filtro), só para quem edita.
  useEffect(() => {
    if (!canEdit || view === "expired") return;
    let alive = true;
    api
      .list("expired")
      .then((r) => alive && setExpiredCount(r.cards.length))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [api, canEdit, view, version]);

  // O tempo passa: card que venceu com o mural aberto some sozinho.
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !editing && !confirm) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, editing, confirm]);

  const shown = cards ? sortCards(cards.filter((c) => (view === "active" ? !isExpired(c, now) : true))) : null;

  const replace = (card: MuralCard) =>
    setCards((list) => {
      if (!list) return list;
      const stays = view === "active" ? !isExpired(card, Date.now()) : isExpired(card, Date.now());
      const rest = list.filter((c) => c.id !== card.id);
      return stays ? [card, ...rest] : rest;
    });

  async function save(r: EditorResult): Promise<string | null> {
    const target = editing?.card ?? null;
    try {
      const card = target ? await api.edit(target.id, r.card, r.image, r.removeImage) : await api.create(r.card, r.image);
      if (!target && view === "expired") switchView("active");
      else replace(card);
      setEditing(null);
      notify(target ? "Card atualizado." : "Card publicado no mural!", "success");
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "Não foi possível salvar agora.";
    }
  }

  async function act(card: MuralCard, fn: () => Promise<MuralCard | void>, ok: string) {
    setBusyId(card.id);
    try {
      const res = await fn();
      if (res) replace(res);
      else setCards((l) => l?.filter((c) => c.id !== card.id) ?? l);
      notify(ok, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Não deu certo. Tente de novo.", "error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 sm:p-3" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Mural da equipe"
        onClick={(e) => e.stopPropagation()}
        className="panel-in flex h-[100dvh] w-full max-w-6xl flex-col overflow-hidden bg-[var(--panel)] shadow-2xl sm:h-[min(90dvh,960px)] sm:rounded-2xl sm:border sm:border-white/10"
      >
        <header className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#c9975a] text-xl" aria-hidden>
            📌
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-semibold text-white">Mural da equipe</h2>
            <p className="hidden truncate text-xs text-[var(--muted)] sm:block">
              {canEdit ? "Recados, avisos e links para todo mundo da sede." : "Você está vendo o mural como convidado."}
            </p>
          </div>
          {canEdit && (
            <button type="button" onClick={() => setEditing({ card: null })} aria-label="Novo card" className="btn-primary h-10 shrink-0 px-3 text-sm sm:px-4">
              <Plus size={17} /> <span className="sm:hidden">Novo</span>
              <span className="hidden sm:inline">Novo card</span>
            </button>
          )}
          <button type="button" onClick={onClose} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-[var(--muted)] hover:bg-white/10 hover:text-white" aria-label="Fechar o mural">
            <X size={20} />
          </button>
        </header>

        {canEdit && (
          <nav className="flex gap-1.5 border-b border-white/10 px-4 py-2" aria-label="Filtro do mural">
            <FilterBtn on={view === "active"} onClick={() => switchView("active")} icon={<StickyNote size={14} />}>
              No mural
            </FilterBtn>
            <FilterBtn on={view === "expired"} onClick={() => switchView("expired")} icon={<Archive size={14} />}>
              Vencidos{expiredCount ? ` (${expiredCount})` : ""}
            </FilterBtn>
          </nav>
        )}

        <div
          className="scroll-thin flex-1 overflow-y-auto px-4 pb-6 pt-6 sm:px-6"
          style={{
            backgroundColor: "#8f6a44",
            backgroundImage: "radial-gradient(rgba(0,0,0,0.12) 1px, transparent 1.4px), radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1.4px)",
            backgroundSize: "9px 9px, 13px 13px",
            backgroundPosition: "0 0, 4px 6px",
          }}
        >
          {view === "expired" && (
            <p className="mb-4 rounded-lg bg-black/35 px-3 py-2 text-xs text-white">
              Cards que passaram da validade e saíram do mural. Reative para voltar a mostrar, ou apague de vez.
            </p>
          )}
          {error && (
            <div className="mx-auto max-w-md rounded-xl bg-[var(--panel)] p-4 text-center text-sm text-white shadow-xl">
              <p className="mb-3">{error}</p>
              <button type="button" onClick={() => void load(view)} className="btn-ghost h-9 px-4 text-sm">
                Tentar de novo
              </button>
            </div>
          )}
          {!error && !shown && (
            <div className="grid h-40 place-items-center">
              <span className="loader-pixel" aria-label="Carregando o mural" />
            </div>
          )}
          {!error && shown && shown.length === 0 && (
            <div className="mx-auto mt-6 max-w-sm rotate-[-1deg] rounded-md bg-[#fff3a6] p-5 text-center text-[#3d3510] shadow-xl">
              <p className="text-3xl" aria-hidden>
                {view === "active" ? "🗒️" : "🗂️"}
              </p>
              <p className="mt-2 font-semibold">{view === "active" ? "O mural está vazio" : "Nenhum card vencido"}</p>
              <p className="mt-1 text-sm opacity-80">
                {view === "active"
                  ? canEdit
                    ? "Que tal postar o primeiro recado para a equipe?"
                    : "Ainda não tem nenhum recado por aqui."
                  : "Quando um card passar da validade, ele aparece aqui."}
              </p>
              {view === "active" && canEdit && (
                <button type="button" onClick={() => setEditing({ card: null })} className="btn-primary mt-4 h-10 px-4 text-sm">
                  <Plus size={16} /> Novo card
                </button>
              )}
            </div>
          )}
          {!error && shown && shown.length > 0 && (
            <div className="grid grid-cols-1 items-start gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {shown.map((c) => (
                <MuralCardView
                  key={c.id}
                  card={c}
                  now={now}
                  canEdit={canEdit}
                  expired={view === "expired"}
                  busy={busyId === c.id}
                  onEdit={() => setEditing({ card: c })}
                  onDelete={() => setConfirm(c)}
                  onPin={() => void act(c, () => api.pin(c.id, !c.pinned), c.pinned ? "Card desafixado." : "Card fixado no topo.")}
                  onReactivate={() => void act(c, () => api.reactivate(c.id), "Card de volta no mural (sem validade).")}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {editing && <MuralEditor card={editing.card} now={now} onSave={save} onClose={() => setEditing(null)} />}
      {confirm && (
        <ConfirmDelete
          title={confirm.title}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const c = confirm;
            setConfirm(null);
            void act(c, () => api.remove(c.id), "Card apagado.");
          }}
        />
      )}
    </div>
  );
}

function FilterBtn({ on, onClick, icon, children }: { on: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition ${on ? "bg-white text-[#131c42]" : "text-[var(--muted)] hover:bg-white/10 hover:text-white"}`}
    >
      {icon} {children}
    </button>
  );
}

/** "Tem certeza?" antes de apagar. */
function ConfirmDelete({ title, onCancel, onConfirm }: { title: string; onCancel: () => void; onConfirm: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/60 p-4" onClick={onCancel}>
      <div role="alertdialog" aria-label="Apagar card" onClick={(e) => e.stopPropagation()} className="panel-in w-full max-w-sm rounded-2xl border border-white/10 bg-[var(--panel)] p-5 shadow-2xl">
        <h3 className="font-semibold text-white">Apagar este card?</h3>
        <p className="mt-1 break-words text-sm text-[var(--muted)]">
          “{title}” sai do mural para todo mundo. Não dá para desfazer.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn-ghost h-10 px-4 text-sm" autoFocus>
            Cancelar
          </button>
          <button type="button" onClick={onConfirm} className="btn-danger h-10 px-4 text-sm">
            Apagar card
          </button>
        </div>
      </div>
    </div>
  );
}
