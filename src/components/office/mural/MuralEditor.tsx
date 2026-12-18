"use client";

import { Check, ImagePlus, Pin, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  colorInfo,
  DEFAULT_MURAL_COLOR,
  endOfDayIso,
  isExpired,
  MURAL_BODY_MAX,
  MURAL_COLORS,
  MURAL_TITLE_MAX,
  normalizeLink,
  ymdIn,
  ymdOf,
  type MuralCard,
  type MuralCardInput,
  type MuralColor,
} from "@/lib/mural";
import { prepareImage } from "./api";

type ExpiryMode = "none" | "1" | "7" | "30" | "custom";
const EXPIRY_CHIPS: { mode: ExpiryMode; label: string }[] = [
  { mode: "none", label: "Sem validade" },
  { mode: "1", label: "Até amanhã" },
  { mode: "7", label: "1 semana" },
  { mode: "30", label: "1 mês" },
  { mode: "custom", label: "Escolher dia" },
];

export interface EditorResult {
  card: MuralCardInput;
  image: Blob | null;
  removeImage: boolean;
}

interface Props {
  /** null = card novo. */
  card: MuralCard | null;
  now: number;
  onSave: (r: EditorResult) => Promise<string | null>;
  onClose: () => void;
}

/** Formulário de criar/editar card. Poucos campos, todos opcionais menos o título. */
export function MuralEditor({ card, now, onSave, onClose }: Props) {
  const expiredBefore = card ? isExpired(card, now) : false;
  const [title, setTitle] = useState(card?.title ?? "");
  const [body, setBody] = useState(card?.body ?? "");
  const [color, setColor] = useState<MuralColor>(card?.color ?? DEFAULT_MURAL_COLOR);
  const [link, setLink] = useState(card?.linkUrl ?? "");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [mode, setMode] = useState<ExpiryMode>(card?.expiresAt && !expiredBefore ? "custom" : "none");
  const [date, setDate] = useState(card?.expiresAt && !expiredBefore ? ymdOf(card.expiresAt) : ymdIn(7, now));
  const [pinned, setPinned] = useState(card?.pinned ?? false);
  const [image, setImage] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(card?.imageUrl ?? null);
  const [removeImage, setRemoveImage] = useState(false);
  const [imgBusy, setImgBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const c = colorInfo(color);

  // Prévia local da imagem escolhida (liberada ao trocar ou fechar).
  const localUrl = useRef<string | null>(null);
  const setLocalPreview = (blob: Blob | null) => {
    if (localUrl.current) URL.revokeObjectURL(localUrl.current);
    localUrl.current = blob ? URL.createObjectURL(blob) : null;
    setPreview(localUrl.current);
  };
  useEffect(
    () => () => {
      if (localUrl.current) URL.revokeObjectURL(localUrl.current);
    },
    [],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const expiresAt = useMemo(() => {
    if (mode === "none") return null;
    if (mode === "custom") return endOfDayIso(date);
    return endOfDayIso(ymdIn(Number(mode), now));
  }, [mode, date, now]);

  async function pickFile(f: File | undefined) {
    if (!f) return;
    setError(null);
    setImgBusy(true);
    try {
      const blob = await prepareImage(f);
      setImage(blob);
      setLocalPreview(blob);
      setRemoveImage(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não consegui usar essa imagem.");
    } finally {
      setImgBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function clearImage() {
    setImage(null);
    setLocalPreview(null);
    setRemoveImage(Boolean(card?.imageUrl));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError("Dê um título para o card.");
      return;
    }
    const l = normalizeLink(link);
    if (!l.ok) {
      setLinkError(l.error);
      return;
    }
    if (mode === "custom" && (!expiresAt || new Date(expiresAt).getTime() <= Date.now())) {
      setError("Escolha um dia de hoje em diante para a validade.");
      return;
    }
    setBusy(true);
    const err = await onSave({
      card: { title, body, color, linkUrl: l.url, expiresAt, pinned },
      image,
      removeImage: removeImage && !image,
    });
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 sm:p-3" onClick={onClose}>
      <form
        role="dialog"
        aria-label={card ? "Editar card" : "Novo card"}
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="panel-in flex h-[100dvh] w-full max-w-lg flex-col overflow-hidden bg-[var(--panel)] shadow-2xl sm:h-auto sm:max-h-[calc(100dvh-24px)] sm:rounded-2xl sm:border sm:border-white/10"
      >
        <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <h2 className="font-semibold text-white">{card ? "Editar card" : "Novo card no mural"}</h2>
          <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-lg text-[var(--muted)] hover:bg-white/10 hover:text-white" aria-label="Fechar sem salvar">
            <X size={18} />
          </button>
        </header>

        <div className="scroll-thin flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {expiredBefore && (
            <p className="rounded-lg bg-[#3a2f17] px-3 py-2 text-xs text-[#ffd58a]">
              Este card tinha vencido. Ao salvar, ele volta para o mural — escolha uma nova validade ou deixe sem validade.
            </p>
          )}
          {/* Título e texto num "post-it" com a cor escolhida */}
          <div className="rounded-lg p-3 shadow-inner" style={{ background: c.bg, color: c.ink, borderTop: `6px solid ${c.edge}` }}>
            <label className="block">
              <span className="sr-only">Título</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={MURAL_TITLE_MAX}
                placeholder="Título (ex.: Reunião geral sexta 10h)"
                aria-label="Título do card"
                autoFocus
                className="w-full bg-transparent text-base font-bold outline-none placeholder:text-black/40"
              />
            </label>
            <label className="mt-2 block">
              <span className="sr-only">Texto</span>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                maxLength={MURAL_BODY_MAX}
                rows={4}
                placeholder="Escreva o recado (opcional)"
                aria-label="Texto do card"
                className="w-full resize-y bg-transparent text-sm leading-relaxed outline-none placeholder:text-black/40"
              />
            </label>
            <div className="flex justify-end text-[11px] opacity-60">
              {title.length}/{MURAL_TITLE_MAX} · {body.length}/{MURAL_BODY_MAX}
            </div>
          </div>

          <fieldset>
            <legend className="mb-1.5 text-xs font-medium text-[var(--muted)]">Cor</legend>
            <div className="flex flex-wrap gap-2">
              {MURAL_COLORS.map((k) => {
                const on = k.key === color;
                return (
                  <button
                    key={k.key}
                    type="button"
                    onClick={() => setColor(k.key)}
                    aria-pressed={on}
                    aria-label={`Cor ${k.label}`}
                    title={k.label}
                    className={`grid h-10 w-10 place-items-center rounded-full border-2 transition ${on ? "scale-110 border-white" : "border-transparent hover:scale-105"}`}
                    style={{ background: k.bg }}
                  >
                    {on && <Check size={18} style={{ color: k.ink }} />}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-[var(--muted)]">Imagem (opcional)</span>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => void pickFile(e.target.files?.[0])} aria-label="Escolher imagem" />
            {preview ? (
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- prévia local */}
                <img src={preview} alt="Prévia da imagem" className="h-20 w-28 rounded-lg border border-white/10 object-cover" />
                <div className="flex flex-col gap-1.5">
                  <button type="button" onClick={() => fileRef.current?.click()} className="btn-ghost h-8 px-3 text-xs" disabled={imgBusy}>
                    Trocar imagem
                  </button>
                  <button type="button" onClick={clearImage} className="btn-danger h-8 px-3 text-xs">
                    Remover
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={imgBusy}
                className="flex h-14 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-white/15 text-sm text-[var(--muted)] hover:border-white/30 hover:text-white"
              >
                <ImagePlus size={18} /> {imgBusy ? "Preparando a imagem…" : "Adicionar imagem"}
              </button>
            )}
            <p className="mt-1 text-[11px] text-[var(--muted)]">Fotos grandes são reduzidas automaticamente.</p>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-[var(--muted)]">Link (opcional)</span>
            <input
              className="input h-10"
              type="text"
              inputMode="url"
              value={link}
              onChange={(e) => {
                setLink(e.target.value);
                setLinkError(null);
              }}
              onBlur={() => {
                const l = normalizeLink(link);
                setLinkError(l.ok ? null : l.error);
              }}
              placeholder="Cole aqui um link: https://…"
              aria-label="Link"
              aria-invalid={Boolean(linkError)}
            />
            {linkError ? (
              <span className="mt-1 block text-xs text-[#ff9b92]" role="alert">{linkError}</span>
            ) : (
              <span className="mt-1 block text-[11px] text-[var(--muted)]">Aparece no card como o botão “Abrir link”.</span>
            )}
          </label>

          <fieldset>
            <legend className="mb-1.5 text-xs font-medium text-[var(--muted)]">Validade (opcional)</legend>
            <div className="flex flex-wrap gap-1.5">
              {EXPIRY_CHIPS.map((ch) => (
                <button
                  key={ch.mode}
                  type="button"
                  aria-pressed={mode === ch.mode}
                  onClick={() => setMode(ch.mode)}
                  className={`h-9 rounded-full px-3 text-xs font-medium transition ${mode === ch.mode ? "bg-[var(--amber)] text-white" : "bg-white/5 text-[var(--text)] hover:bg-white/10"}`}
                >
                  {ch.label}
                </button>
              ))}
            </div>
            {mode === "custom" && (
              <input type="date" className="input mt-2 h-10" value={date} min={ymdIn(0, now)} onChange={(e) => setDate(e.target.value)} aria-label="Dia em que o card sai do mural" />
            )}
            <p className="mt-1 text-[11px] text-[var(--muted)]">
              {mode === "none" ? "O card fica no mural até alguém apagar." : "Depois desse dia o card sai do mural sozinho (fica em “Vencidos”)."}
            </p>
          </fieldset>

          <label className="flex cursor-pointer items-center gap-2 text-sm text-white">
            <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} className="h-4 w-4 accent-[var(--amber)]" />
            <Pin size={14} className="text-[var(--muted)]" /> Fixar no topo do mural
          </label>

          {error && (
            <p className="rounded-lg bg-[#3a2228] px-3 py-2 text-sm text-[#ff9b92]" role="alert">
              {error}
            </p>
          )}
        </div>

        <footer className="flex justify-end gap-2 border-t border-white/10 px-4 py-3">
          <button type="button" onClick={onClose} className="btn-ghost h-11 px-4 text-sm">
            Cancelar
          </button>
          <button type="submit" disabled={busy || imgBusy} className="btn-primary h-11 px-5 text-sm">
            {busy ? "Salvando…" : card ? "Salvar alterações" : "Publicar no mural"}
          </button>
        </footer>
      </form>
    </div>
  );
}
