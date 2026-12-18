"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_AVATAR } from "@/lib/avatar";
import { GameBridge } from "@/lib/game/bridge";
import type { GameHandle } from "@/lib/game/createGame";
import { applyOfficeMap, DEFAULT_LAYOUT, INTERACTIONS, type LayoutSpec } from "@/lib/game/map";
import { parseCardInput, type MuralCard } from "@/lib/mural";
import { Toasts, useToasts } from "@/components/office/Toasts";
import type { MuralApi } from "@/components/office/mural/api";
import { MuralDialog } from "@/components/office/mural/MuralDialog";
import { MuralPrompt } from "@/components/office/mural/MuralPrompt";
import { useMural } from "@/components/office/mural/useMural";

const SPEC: LayoutSpec = {
  ...DEFAULT_LAYOUT,
  rooms: [
    { key: "sala-01", seats: 12 },
    { key: "sala-02", seats: 6 },
    { key: "sala-03", seats: 4 },
    { key: "sala-04", seats: 2 },
  ],
};
const ME = "00000000-0000-0000-0000-00000000000a";
const HOUR = 3_600_000;

/** Imagem de exemplo desenhada no navegador (sem depender de arquivo externo). */
function sampleImage(): string {
  const c = document.createElement("canvas");
  c.width = 640;
  c.height = 360;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 640, 360);
  grad.addColorStop(0, "#ffb347");
  grad.addColorStop(1, "#ff5f6d");
  g.fillStyle = grad;
  g.fillRect(0, 0, 640, 360);
  g.fillStyle = "#fff6d5";
  g.beginPath();
  g.arc(520, 90, 50, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#1f6f8b";
  g.fillRect(0, 270, 640, 90);
  g.fillStyle = "#ffffff";
  g.font = "bold 44px sans-serif";
  g.fillText("Verão 2027", 36, 120);
  g.font = "26px sans-serif";
  g.fillText("Pacotes Nordeste · até 10x", 36, 165);
  return c.toDataURL("image/jpeg", 0.85);
}

function seedCards(now: number, img: string): MuralCard[] {
  const base = { imageUrl: null, linkUrl: null, expiresAt: null, pinned: false, edited: false, editedByName: null };
  const at = (h: number) => new Date(now - h * HOUR).toISOString();
  return [
    { ...base, id: "c1", title: "Reunião geral sexta às 10h", body: "Pauta: metas de janeiro e escala de férias.\nTodo mundo na Sala 1!", color: "amarelo", pinned: true, createdAt: at(26), updatedAt: at(26), authorId: "u1", authorName: "Fulana" },
    { ...base, id: "c2", title: "Campanha de verão no ar", body: "Arte nova aprovada pelo cliente. Usem esta nos stories.", color: "rosa", imageUrl: img, createdAt: at(2), updatedAt: at(1), authorId: "u2", authorName: "Beatriz", edited: true, editedByName: "Carlos" },
    { ...base, id: "c3", title: "Planilha de leads de dezembro", body: "Atualizem até quinta.", color: "verde", linkUrl: "https://docs.google.com/spreadsheets/d/exemplo", createdAt: at(5), updatedAt: at(5), authorId: "u3", authorName: "Carlos" },
    { ...base, id: "c4", title: "Promoção relâmpago: Gramado", body: "Condição especial só até amanhã.", color: "laranja", expiresAt: new Date(now + 20 * HOUR).toISOString(), createdAt: at(0.3), updatedAt: at(0.3), authorId: "u1", authorName: "Fulana" },
    { ...base, id: "c5", title: "Aniversariantes do mês 🎂", body: "Dia 12 — Beatriz\nDia 27 — Diego", color: "lilas", expiresAt: new Date(now + 12 * 24 * HOUR).toISOString(), createdAt: at(50), updatedAt: at(50), authorId: "u4", authorName: "Diego" },
    { ...base, id: "c6", title: "Novo fornecedor de seguros", body: "Contato no link. Comissão de 12%.", color: "azul", linkUrl: "https://www.seguroviagem.com.br/parceiros", createdAt: at(30), updatedAt: at(30), authorId: ME, authorName: "Você" },
    { ...base, id: "v1", title: "Black Friday", body: "Cupom BF10", color: "amarelo", expiresAt: new Date(now - 3 * 24 * HOUR).toISOString(), createdAt: at(400), updatedAt: at(400), authorId: "u2", authorName: "Beatriz" },
  ] as MuralCard[];
}

/** API do mural em memória (mesma interface da real), com um pequeno atraso. */
function memoryApi(store: { cards: MuralCard[]; seenAt: string | null }, guest: boolean): MuralApi {
  const wait = () => new Promise((r) => setTimeout(r, 150));
  const find = (id: string) => {
    const c = store.cards.find((x) => x.id === id);
    if (!c) throw new Error("Esse card não existe mais neste mural.");
    return c;
  };
  return {
    async list(view) {
      await wait();
      const now = Date.now();
      const exp = (c: MuralCard) => c.expiresAt != null && new Date(c.expiresAt).getTime() <= now;
      return { cards: store.cards.filter((c) => (view === "expired" ? exp(c) : !exp(c))), canEdit: !guest };
    },
    async create(input, image) {
      await wait();
      const p = parseCardInput(input);
      if (!p.ok) throw new Error(p.error);
      const now = new Date().toISOString();
      const card: MuralCard = {
        id: `n${Date.now()}`,
        ...p.value,
        imageUrl: image ? URL.createObjectURL(image) : null,
        createdAt: now,
        updatedAt: now,
        authorId: ME,
        authorName: "Você",
        edited: false,
        editedByName: null,
      };
      store.cards.unshift(card);
      return card;
    },
    async edit(id, input, image, removeImage) {
      await wait();
      const p = parseCardInput(input);
      if (!p.ok) throw new Error(p.error);
      const c = find(id);
      Object.assign(c, p.value, { edited: true, editedByName: "Você", updatedAt: new Date().toISOString() });
      if (image) c.imageUrl = URL.createObjectURL(image);
      else if (removeImage) c.imageUrl = null;
      return { ...c };
    },
    async pin(id, pinned) {
      await wait();
      const c = find(id);
      c.pinned = pinned;
      return { ...c };
    },
    async reactivate(id) {
      await wait();
      const c = find(id);
      c.expiresAt = null;
      return { ...c };
    },
    async remove(id) {
      await wait();
      store.cards = store.cards.filter((c) => c.id !== id);
    },
    async status() {
      const latest = store.cards.filter((c) => c.authorId !== ME).map((c) => c.createdAt).sort().pop() ?? null;
      return { latestAt: latest, seenAt: store.seenAt };
    },
    async markSeen() {
      store.seenAt = new Date().toISOString();
    },
  };
}

export function MuralPreview() {
  const [params] = useState(() => (typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(window.location.search)));
  const guest = params.get("convidado") === "1";
  useState(() => applyOfficeMap(SPEC));
  const [bridge] = useState(() => {
    const spot = INTERACTIONS.find((i) => i.kind === "mural");
    // Começa logo abaixo e ao lado do quadro (perto o bastante para a dica aparecer).
    const b = new GameBridge({ id: ME, name: "Você", avatar: DEFAULT_AVATAR, x: spot ? spot.x + 48 : undefined, y: spot ? spot.y + 44 : undefined, guest });
    b.setZoom(window.innerWidth < 640 ? 1.25 : 1.6);
    return b;
  });
  const [store] = useState(() => ({ cards: seedCards(Date.now(), sampleImage()), seenAt: null as string | null }));
  const api = useMemo(() => memoryApi(store, guest), [store, guest]);
  const { toasts, push: toast, dismiss } = useToasts();
  const mural = useMural({ officeId: "dev", meId: ME, isGuest: guest, bridge, toast, enabled: true, api });
  const hostRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let game: GameHandle | null = null;
    let cancelled = false;
    // Colegas por perto, para o mapa não ficar vazio.
    const spot = INTERACTIONS.find((i) => i.kind === "mural");
    if (spot) {
      bridge.upsertRemote("u1", { name: "Fulana", avatar: { ...DEFAULT_AVATAR, hairStyle: "longo", hairColor: "#b8452f", body: "vestido", outfit: "#e0564c" }, tx: spot.x - 90, ty: spot.y + 40 });
      bridge.upsertRemote("u3", { name: "Carlos", avatar: { ...DEFAULT_AVATAR, hairStyle: "raspado", skin: "#7a4a2c", body: "camisa", outfit: "#1f9d8a" }, tx: spot.x + 120, ty: spot.y + 70 });
    }
    bridge.setHandlers({
      onReady: () => setReady(true),
      onItemClick: (it) => {
        if (it.kind !== "mural") return;
        bridge.teleport(it.x, it.y, it.dir);
        mural.openMural();
      },
    });
    void import("@/lib/game/createGame").then(({ createGame }) => {
      if (!cancelled) game = createGame(host, bridge);
    });
    return () => {
      cancelled = true;
      game?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cria o jogo uma vez
  }, [bridge]);

  // Abre direto (?abrir=1) ou começa já com a bolinha (padrão).
  useEffect(() => {
    if (params.get("abrir") === "1") mural.openMural();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao carregar
  }, []);

  function simulatePost() {
    const now = new Date().toISOString();
    const card: MuralCard = {
      id: `s${Date.now()}`,
      title: "Treinamento de vendas amanhã 15h",
      body: "Link da call no card. Tragam dúvidas!",
      color: "verde",
      imageUrl: null,
      linkUrl: "https://meet.google.com/abc-defg-hij",
      expiresAt: null,
      pinned: false,
      createdAt: now,
      updatedAt: now,
      authorId: "u1",
      authorName: "Fulana",
      edited: false,
      editedByName: null,
    };
    store.cards.unshift(card);
    mural.onMural({ k: "created", id: card.id, by: "u1", byName: "Fulana", title: card.title });
  }

  return (
    <div className="fixed inset-0 overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      <div ref={hostRef} className="absolute inset-0" aria-label="Mapa do escritório" />
      {!ready && <div className="absolute inset-0 grid place-items-center text-sm text-[var(--muted)]">Carregando o mapa…</div>}
      <div className="absolute left-3 top-3 z-40 flex gap-2">
        <span className="rounded-lg bg-black/60 px-2 py-1 text-xs text-white">Prévia do mural (dev){guest ? " · convidado" : ""}</span>
        <button type="button" onClick={simulatePost} className="btn-ghost h-7 px-2 text-xs" data-testid="simular-post">
          Simular post de outra pessoa
        </button>
      </div>
      {mural.near && !mural.open && <MuralPrompt hasNew={mural.hasNew} onOpen={mural.openMural} />}
      {mural.open && <MuralDialog api={mural.api} canEdit={mural.canEdit} version={mural.version} notify={(t, tone) => toast(t, tone)} onClose={mural.closeMural} />}
      <Toasts toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
