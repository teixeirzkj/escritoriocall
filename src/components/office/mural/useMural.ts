"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GameBridge } from "@/lib/game/bridge";
import { INTERACTIONS } from "@/lib/game/map";
import { hasNews, type MuralEvent } from "@/lib/mural";
import type { ToastAction, ToastTone } from "../Toasts";
import { httpMuralApi, type MuralApi } from "./api";

/** Distância (px) do ponto na frente do quadro para aparecer a dica "Abrir mural". */
const NEAR_PX = 72;

interface Options {
  officeId: string;
  meId: string;
  isGuest: boolean;
  bridge: GameBridge;
  toast: (text: string, tone?: ToastTone, action?: ToastAction) => void;
  /** Falso quando a pessoa está numa reunião (não mostra a dica nem abre pelo "E"). */
  enabled: boolean;
  /** Troca a API (prévia de desenvolvimento). */
  api?: MuralApi;
}

/**
 * Estado do mural no escritório: abrir/fechar, bolinha de novidade (último visto por
 * pessoa), aviso "Fulana postou no mural" e a dica quando o personagem chega perto.
 */
export function useMural({ officeId, meId, isGuest, bridge, toast, enabled, api: apiOverride }: Options) {
  const api = useMemo(() => apiOverride ?? httpMuralApi(officeId), [apiOverride, officeId]);
  const [open, setOpen] = useState(false);
  const [hasNew, setHasNew] = useState(false);
  const [version, setVersion] = useState(0);
  const [near, setNear] = useState(false);
  const openRef = useRef(false);
  const seenKey = `mural-visto:${officeId}`;

  const markSeen = useCallback(() => {
    setHasNew(false);
    if (isGuest) {
      try {
        localStorage.setItem(seenKey, new Date().toISOString());
      } catch {
        /* navegador sem armazenamento: só some nesta visita */
      }
      return;
    }
    void api.markSeen().catch(() => {});
  }, [api, isGuest, seenKey]);

  const openMural = useCallback(() => {
    openRef.current = true;
    setOpen(true);
    markSeen();
  }, [markSeen]);

  const closeMural = useCallback(() => {
    openRef.current = false;
    setOpen(false);
  }, []);

  // Ao entrar: tem card novo desde a última visita?
  useEffect(() => {
    let alive = true;
    api
      .status()
      .then((s) => {
        if (!alive || openRef.current) return;
        let seen = s.seenAt;
        if (isGuest) {
          try {
            seen = localStorage.getItem(seenKey);
          } catch {
            seen = null;
          }
        }
        setHasNew(hasNews(s.latestAt, seen));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [api, isGuest, seenKey]);

  // Bolinha no quadro do mapa.
  useEffect(() => {
    bridge.setMuralNew(hasNew);
  }, [bridge, hasNew]);

  // Com o mural aberto, o teclado é do mural (o personagem não anda).
  useEffect(() => {
    if (!open) return;
    bridge.setInputEnabled(false);
    return () => bridge.setInputEnabled(true);
  }, [bridge, open]);

  /** Aviso em tempo real: atualiza a lista aberta; card novo de outra pessoa → toast + bolinha. */
  const onMural = useCallback(
    (ev: MuralEvent) => {
      setVersion((v) => v + 1);
      if (ev.k !== "created" || ev.by === meId) return;
      if (openRef.current) {
        markSeen();
        return;
      }
      setHasNew(true);
      const title = ev.title.length > 60 ? `${ev.title.slice(0, 57)}…` : ev.title;
      toast(`${ev.byName} postou no mural: ${title}`, "mural", { label: "Ver", onClick: openMural });
    },
    [meId, markSeen, openMural, toast],
  );

  // Perto do quadro? (mostra a dica "Abrir mural")
  useEffect(() => {
    const spots = INTERACTIONS.filter((i) => i.kind === "mural");
    if (!spots.length) return;
    const t = window.setInterval(() => {
      const { x, y } = bridge.local;
      const isNear = spots.some((s) => Math.hypot(s.x - x, s.y - y) < NEAR_PX);
      setNear((prev) => (prev === isNear ? prev : isNear));
    }, 250);
    return () => window.clearInterval(t);
  }, [bridge]);

  // Atalho "E" perto do quadro.
  useEffect(() => {
    if (!near || open || !enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return;
      if (e.key.toLowerCase() === "e" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        openMural();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [near, open, enabled, openMural]);

  return { api, open, openMural, closeMural, hasNew, version, near: near && enabled, onMural, canEdit: !isGuest };
}
