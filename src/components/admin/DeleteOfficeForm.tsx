"use client";

import { useActionState, useState } from "react";

import type { ActionResult } from "@/app/admin/actions";

type Action = (prev: ActionResult, fd: FormData) => Promise<ActionResult>;

/** Excluir sede: só libera o botão depois de digitar o nome exato da sede (o servidor confere de novo). */
export function DeleteOfficeForm({ action, officeId, officeName }: { action: Action; officeId: string; officeName: string }) {
  const [state, formAction, pending] = useActionState(action, null);
  const [typed, setTyped] = useState("");
  const matches = typed.trim() === officeName.trim();
  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="officeId" value={officeId} />
      <label className="block text-sm text-[var(--muted)]">
        Para confirmar, digite o nome da sede: <strong className="select-all text-white">{officeName}</strong>
        <input
          name="confirmName"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder={officeName}
          className="input mt-2 h-10 w-full max-w-md"
          aria-label="Nome da sede para confirmar a exclusão"
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={!matches || pending} className="btn-danger h-10 px-4 text-sm disabled:cursor-not-allowed disabled:opacity-40">
          {pending ? "Excluindo…" : "Excluir sede definitivamente"}
        </button>
        {state && !state.ok && (
          <span role="status" className="text-sm text-[#ffb4ad]">
            {state.message}
          </span>
        )}
      </div>
    </form>
  );
}
