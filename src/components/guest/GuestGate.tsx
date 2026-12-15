"use client";

import { Building2, Loader2, UserPlus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Logo } from "@/components/Logo";
import { OfficeClient, type OfficeClientProps } from "@/components/office/OfficeClient";
import type { UserSettings } from "@/lib/types";

type Bootstrap = Pick<OfficeClientProps, "office" | "layout" | "rooms" | "me">;

type Stage =
  | { k: "form" }
  | { k: "sending" }
  | { k: "waiting" }
  | { k: "denied" }
  | { k: "timeout" }
  | { k: "ended"; reason: string }
  | { k: "office"; boot: Bootstrap };

function defaultSettings(userId: string): UserSettings {
  return {
    user_id: userId,
    mic_on_join: false,
    cam_on_join: false,
    audio_input_id: null,
    video_input_id: null,
    audio_output_id: null,
    master_volume: 1,
    show_names: true,
  };
}

/**
 * Porta do convidado: formulário (só o nome) → sala de espera (aguardando
 * alguém liberar) → escritório como visitante. Trata recusa, "ninguém liberou
 * em 5 min" e o encerramento (link vencido/cancelado, saída).
 */
export function GuestGate({ code, officeName }: { code: string; officeName: string }) {
  const [stage, setStage] = useState<Stage>({ k: "form" });
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);

  const stopPoll = useCallback(() => {
    if (pollRef.current) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const enterOffice = useCallback(async () => {
    try {
      const r = await fetch("/api/guest/bootstrap", { cache: "no-store" });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        setStage({ k: "ended", reason: j.error ?? "Não foi possível entrar." });
        return;
      }
      const boot = (await r.json()) as Bootstrap;
      setStage({ k: "office", boot });
    } catch {
      setStage({ k: "ended", reason: "Sem conexão com o escritório." });
    }
  }, []);

  // Sala de espera: pergunta o estado a cada 2,5 s.
  const startWaiting = useCallback(() => {
    setStage({ k: "waiting" });
    stopPoll();
    const tick = async () => {
      try {
        const r = await fetch("/api/guest/status", { cache: "no-store" });
        const j = (await r.json()) as { status: string };
        if (j.status === "approved") {
          stopPoll();
          await enterOffice();
        } else if (j.status === "denied") {
          stopPoll();
          setStage({ k: "denied" });
        } else if (j.status === "timeout") {
          stopPoll();
          setStage({ k: "timeout" });
        } else if (j.status === "none" || j.status === "expired" || j.status === "left") {
          stopPoll();
          setStage({ k: "ended", reason: "Sua sessão terminou. Peça a entrada de novo." });
        }
      } catch {
        /* rede instável: tenta no próximo ciclo */
      }
    };
    void tick();
    pollRef.current = window.setInterval(tick, 2500);
  }, [enterOffice, stopPoll]);

  const request = useCallback(async () => {
    const trimmed = name.trim();
    if (trimmed.length < 1) {
      setError("Diga seu nome para pedir a entrada.");
      return;
    }
    setError(null);
    setStage({ k: "sending" });
    try {
      const r = await fetch("/api/guest/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ linkId: code, name: trimmed }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setError(j.error ?? "Não foi possível pedir a entrada.");
        setStage({ k: "form" });
        return;
      }
      startWaiting();
    } catch {
      setError("Sem conexão. Tente de novo.");
      setStage({ k: "form" });
    }
  }, [name, code, startWaiting]);

  // Já está no escritório: vigia o estado (link vencido/cancelado derruba).
  useEffect(() => {
    if (stage.k !== "office") return;
    const tick = async () => {
      try {
        const r = await fetch("/api/guest/status", { cache: "no-store" });
        const j = (await r.json()) as { status: string };
        if (j.status !== "approved") {
          setStage({ k: "ended", reason: "Sua entrada foi encerrada." });
        }
      } catch {
        /* ignora falhas pontuais */
      }
    };
    const id = window.setInterval(tick, 20_000);
    return () => window.clearInterval(id);
  }, [stage.k]);

  useEffect(() => () => stopPoll(), [stopPoll]);

  const exit = useCallback(async () => {
    stopPoll();
    try {
      await fetch("/api/guest/leave", { method: "POST" });
    } catch {
      /* mesmo offline, encerra a tela */
    }
    setStage({ k: "ended", reason: "Você saiu do escritório." });
  }, [stopPoll]);

  if (stage.k === "office") {
    return (
      <OfficeClient
        key={stage.boot.office.id}
        guest
        office={stage.boot.office}
        layout={stage.boot.layout}
        rooms={stage.boot.rooms}
        desks={[]}
        me={stage.boot.me}
        settings={defaultSettings(stage.boot.me.id)}
        onExit={() => void exit()}
      />
    );
  }

  return (
    <div className="relative grid min-h-dvh place-items-center px-4 py-10">
      <div className="pixel-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
      <div className="relative w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <div className="card p-6 text-center shadow-2xl shadow-black/40 sm:p-8">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#5b6ee1]/15 text-[#9fb6ff]">
            <Building2 size={26} />
          </span>
          <p className="mt-4 text-sm text-[var(--muted)]">Você foi convidado(a) a visitar</p>
          <h1 className="mt-1 font-pixel text-3xl text-white">{officeName}</h1>

          {(stage.k === "form" || stage.k === "sending") && (
            <form
              className="mt-6 space-y-3 text-left"
              onSubmit={(e) => {
                e.preventDefault();
                void request();
              }}
            >
              <label className="block text-sm text-[var(--muted)]">
                Seu nome
                <input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={40}
                  disabled={stage.k === "sending"}
                  placeholder="Como quer aparecer no escritório?"
                  className="input mt-1 h-11 w-full text-sm"
                />
              </label>
              {error && <p className="text-sm text-[#ffb4ad]">{error}</p>}
              <button type="submit" disabled={stage.k === "sending"} className="btn-primary h-11 w-full">
                {stage.k === "sending" ? <Loader2 size={16} className="animate-spin" /> : <UserPlus size={16} />}
                {stage.k === "sending" ? "Pedindo entrada…" : "Pedir para entrar"}
              </button>
              <p className="text-xs text-[var(--muted)]">
                Você entra como convidado(a) temporário(a). Não precisa criar conta.
              </p>
            </form>
          )}

          {stage.k === "waiting" && (
            <div className="mt-6 space-y-3">
              <p className="flex items-center justify-center gap-2 text-sm text-white">
                <Loader2 size={16} className="animate-spin" /> Aguardando alguém liberar sua entrada…
              </p>
              <p className="text-xs text-[var(--muted)]">Avisamos as pessoas do escritório. Isso pode levar um instante.</p>
            </div>
          )}

          {stage.k === "denied" && (
            <div className="mt-6 space-y-4">
              <p className="text-sm text-[var(--muted)]">Sua entrada não foi liberada desta vez.</p>
              <button type="button" onClick={() => setStage({ k: "form" })} className="btn-ghost h-11 w-full">
                Tentar de novo
              </button>
            </div>
          )}

          {stage.k === "timeout" && (
            <div className="mt-6 space-y-4">
              <p className="text-sm text-[var(--muted)]">Ninguém liberou sua entrada. Tente de novo.</p>
              <button type="button" onClick={() => void request()} className="btn-primary h-11 w-full">
                Pedir de novo
              </button>
            </div>
          )}

          {stage.k === "ended" && (
            <div className="mt-6 space-y-4">
              <p className="text-sm text-[var(--muted)]">{stage.reason}</p>
              <button type="button" onClick={() => { setName((n) => n); setStage({ k: "form" }); }} className="btn-primary h-11 w-full">
                Pedir entrada de novo
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
