"use client";

/** Dica que aparece quando o personagem chega perto do mural na parede. */
export function MuralPrompt({ hasNew, onOpen }: { hasNew: boolean; onOpen: () => void }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-24 z-30 flex justify-center px-3 sm:bottom-28">
      <div className="panel-in pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-2xl border border-white/10 bg-[#131c42]/95 p-3 shadow-2xl backdrop-blur">
        <div className="relative grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#c9975a] text-xl" aria-hidden>
          📌
          {hasNew && <span className="absolute -right-1 -top-1 h-3.5 w-3.5 rounded-full border-2 border-[#131c42] bg-[#ff4d4f]" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-white">Mural da equipe</div>
          <div className="truncate text-xs text-[var(--muted)]">{hasNew ? "Tem recado novo!" : "Recados, avisos e links da sede"}</div>
        </div>
        <button type="button" onClick={onOpen} className="btn-primary h-10 shrink-0 px-3 text-sm sm:px-4">
          Abrir mural
          <kbd className="ml-1 hidden rounded bg-black/15 px-1.5 text-[10px] sm:inline">E</kbd>
        </button>
      </div>
    </div>
  );
}
