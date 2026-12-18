import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { makeFakeAdmin } from "./stubs/fake-admin";
import { createGuestLink, createGuestRequest, decideGuest } from "@/lib/guest/guests";
import {
  endOfDayIso,
  expiryLabel,
  hasNews,
  isExpired,
  MURAL_MAX_CARDS,
  normalizeLink,
  parseCardInput,
  sortCards,
  timeAgo,
} from "@/lib/mural";
import {
  createCard,
  deleteCard,
  isValidImagePath,
  listCards,
  markSeen,
  muralStatus,
  MuralError,
  patchCard,
  resolveMuralAccess,
  sniffImage,
  type MuralAccess,
} from "@/lib/mural-server";

const OFFICE = "11111111-1111-1111-1111-111111111111";
const OTHER_OFFICE = "99999999-9999-9999-9999-999999999999";
const ANA = "22222222-2222-2222-2222-222222222222";
const BIA = "33333333-3333-3333-3333-333333333333";
const BANNED = "44444444-4444-4444-4444-444444444444";
const OUTSIDER = "55555555-5555-5555-5555-555555555555";
const NOW = Date.parse("2026-12-18T15:00:00.000Z");
const HOUR = 60 * 60 * 1000;

function setup() {
  const { client, store } = makeFakeAdmin({
    tables: {
      offices: [
        { id: OFFICE, slug: "sede", name: "Sede", max_online: 25, max_members: 10 },
        { id: OTHER_OFFICE, slug: "outra", name: "Outra", max_online: 25, max_members: 10 },
      ],
      office_members: [
        { office_id: OFFICE, user_id: ANA, role: "owner", banned: false },
        { office_id: OFFICE, user_id: BIA, role: "member", banned: false },
        { office_id: OFFICE, user_id: BANNED, role: "member", banned: true },
        { office_id: OTHER_OFFICE, user_id: OUTSIDER, role: "owner", banned: false },
      ],
      profiles: [
        { id: ANA, display_name: "Ana" },
        { id: BIA, display_name: "Bia" },
        { id: OUTSIDER, display_name: "Fora" },
      ],
    },
  });
  return { sb: client as SupabaseClient, store };
}

const access = (sb: SupabaseClient, userId: string, officeId = OFFICE) => resolveMuralAccess(sb, officeId, { kind: "member", userId }, NOW);

async function expectError(p: Promise<unknown>, status: number, text?: RegExp) {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(MuralError);
  expect((e as MuralError).status).toBe(status);
  if (text) expect((e as MuralError).message).toMatch(text);
}

async function approvedGuest(sb: SupabaseClient, officeId = OFFICE) {
  const link = await createGuestLink(sb, { officeId, createdBy: ANA, roomId: null }, NOW);
  const g = await createGuestRequest(sb, { link, name: "Cliente" }, NOW);
  await decideGuest(sb, { guestId: g.id, approverId: ANA, accept: true }, NOW);
  return g.id;
}

// ---------------------------------------------------------------------------
describe("link do card", () => {
  it("aceita http/https e completa endereços sem protocolo", () => {
    expect(normalizeLink("https://site.com.br/a?b=1")).toEqual({ ok: true, url: "https://site.com.br/a?b=1" });
    expect(normalizeLink("http://site.com")).toEqual({ ok: true, url: "http://site.com/" });
    expect(normalizeLink("www.agencia.com.br")).toEqual({ ok: true, url: "https://www.agencia.com.br/" });
    expect(normalizeLink("site.com:8080/x")).toEqual({ ok: true, url: "https://site.com:8080/x" });
    expect(normalizeLink("  ")).toEqual({ ok: true, url: null });
  });
  it("recusa javascript:, data:, ftp: e lixo", () => {
    for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,oi", "ftp://site.com/arq", "http://", "não é link", "https://semponto"]) {
      expect(normalizeLink(bad).ok, bad).toBe(false);
    }
  });
});

describe("validação do card", () => {
  it("exige título, limita tamanhos e só aceita cores da paleta", () => {
    expect(parseCardInput({ title: "  " }, NOW).ok).toBe(false);
    expect(parseCardInput({ title: "x".repeat(81) }, NOW).ok).toBe(false);
    expect(parseCardInput({ title: "Oi", body: "x".repeat(1001) }, NOW).ok).toBe(false);
    expect(parseCardInput({ title: "Oi", color: "preto" }, NOW).ok).toBe(false);
    const ok = parseCardInput({ title: " Reunião geral ", body: "Sexta 10h", color: "rosa" }, NOW);
    expect(ok).toEqual({
      ok: true,
      value: { title: "Reunião geral", body: "Sexta 10h", color: "rosa", linkUrl: null, expiresAt: null, pinned: false },
    });
  });
  it("validade precisa ser futura e de no máximo 1 ano", () => {
    expect(parseCardInput({ title: "a", expiresAt: new Date(NOW - 1000).toISOString() }, NOW).ok).toBe(false);
    expect(parseCardInput({ title: "a", expiresAt: new Date(NOW + 400 * 24 * HOUR).toISOString() }, NOW).ok).toBe(false);
    expect(parseCardInput({ title: "a", expiresAt: new Date(NOW + 24 * HOUR).toISOString() }, NOW).ok).toBe(true);
  });
  it("URL inválida é recusada com mensagem amigável", () => {
    const r = parseCardInput({ title: "a", linkUrl: "javascript:alert(1)" }, NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/http/);
  });
});

describe("imagem", () => {
  it("confere o tipo pelos bytes e o caminho pela pasta da sede", () => {
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0]))?.ext).toBe("png");
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe("jpg");
    expect(sniffImage(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))?.ext).toBe("webp");
    expect(sniffImage(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    const p = `${OFFICE}/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.webp`;
    expect(isValidImagePath(OFFICE, p)).toBe(true);
    expect(isValidImagePath(OTHER_OFFICE, p)).toBe(false);
    expect(isValidImagePath(OFFICE, `${OFFICE}/../x.webp`)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe("permissões", () => {
  it("membro cria; outro membro edita e apaga o card dela", async () => {
    const { sb, store } = setup();
    const ana = await access(sb, ANA);
    const bia = await access(sb, BIA);
    expect(ana.canWrite).toBe(true);
    const card = await createCard(sb, ana, { title: "Campanha de verão", color: "verde", linkUrl: "www.agencia.com.br" }, null, NOW);
    expect(card.author_id).toBe(ANA);
    expect(card.link_url).toBe("https://www.agencia.com.br/");
    expect(card.updated_by).toBeNull();

    const { row } = await patchCard(sb, bia, card.id, { kind: "edit", input: { title: "Campanha de verão 2027", color: "azul" } }, NOW + HOUR);
    expect(row.title).toBe("Campanha de verão 2027");
    expect(row.updated_by).toBe(BIA);
    expect(row.author_id).toBe(ANA); // autor continua sendo quem postou

    const pinned = await patchCard(sb, bia, card.id, { kind: "pin", pinned: true }, NOW);
    expect(pinned.row.pinned).toBe(true);

    await deleteCard(sb, bia, card.id);
    expect(store.tables.office_board_cards).toHaveLength(0);
  });

  it("lista com nome do autor e selo de editado", async () => {
    const { sb } = setup();
    const ana = await access(sb, ANA);
    const bia = await access(sb, BIA);
    const c = await createCard(sb, ana, { title: "Recado" }, null, NOW);
    await patchCard(sb, bia, c.id, { kind: "edit", input: { title: "Recado novo" } }, NOW + 1000);
    const { rows, names } = await listCards(sb, bia, "active", NOW + 2000);
    expect(rows).toHaveLength(1);
    expect(names.get(ANA)).toBe("Ana");
    expect(names.get(BIA)).toBe("Bia");
  });

  it("convidado vê, mas não cria, não edita, não apaga e não vê vencidos", async () => {
    const { sb } = setup();
    const ana = await access(sb, ANA);
    const card = await createCard(sb, ana, { title: "Bem-vindos" }, null, NOW);
    const guestId = await approvedGuest(sb);
    const guest = await resolveMuralAccess(sb, OFFICE, { kind: "guest", guestId }, NOW);
    expect(guest.canWrite).toBe(false);
    const { rows } = await listCards(sb, guest, "active", NOW);
    expect(rows.map((r) => r.id)).toEqual([card.id]);
    await expectError(createCard(sb, guest, { title: "spam" }, null, NOW), 403, /Convidados/);
    await expectError(patchCard(sb, guest, card.id, { kind: "edit", input: { title: "x" } }, NOW), 403);
    await expectError(patchCard(sb, guest, card.id, { kind: "pin", pinned: true }, NOW), 403);
    await expectError(deleteCard(sb, guest, card.id), 403);
    await expectError(listCards(sb, guest, "expired", NOW), 403);
  });

  it("convidado de outra sede e convidado não aprovado são bloqueados", async () => {
    const { sb } = setup();
    const outsiderGuest = await approvedGuest(sb, OTHER_OFFICE);
    await expectError(resolveMuralAccess(sb, OFFICE, { kind: "guest", guestId: outsiderGuest }, NOW), 403, /outro escritório/);
    const link = await createGuestLink(sb, { officeId: OFFICE, createdBy: ANA, roomId: null }, NOW);
    const pending = await createGuestRequest(sb, { link, name: "Esperando" }, NOW);
    await expectError(resolveMuralAccess(sb, OFFICE, { kind: "guest", guestId: pending.id }, NOW), 403);
  });

  it("outra sede: quem não é membro é barrado e o card de outra sede não aparece", async () => {
    const { sb } = setup();
    await expectError(access(sb, OUTSIDER), 403, /não é membro/);
    await expectError(access(sb, BANNED), 403, /removido/);
    const ana = await access(sb, ANA);
    const card = await createCard(sb, ana, { title: "Só da sede 1" }, null, NOW);
    const fora = await access(sb, OUTSIDER, OTHER_OFFICE);
    // Membro da outra sede tentando mexer no card pelo id: "não encontrado".
    await expectError(patchCard(sb, fora, card.id, { kind: "edit", input: { title: "hack" } }, NOW), 404);
    await expectError(deleteCard(sb, fora, card.id), 404);
    expect((await listCards(sb, fora, "active", NOW)).rows).toHaveLength(0);
  });

  it("imagem de outra sede é recusada", async () => {
    const { sb } = setup();
    const ana = await access(sb, ANA);
    await expectError(createCard(sb, ana, { title: "a" }, `${OTHER_OFFICE}/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.png`, NOW), 400);
  });

  it("URL inválida é rejeitada no servidor", async () => {
    const { sb, store } = setup();
    const ana = await access(sb, ANA);
    await expectError(createCard(sb, ana, { title: "a", linkUrl: "javascript:alert(1)" }, null, NOW), 400, /http/);
    await expectError(createCard(sb, ana, { title: "a", linkUrl: "ftp://arquivos.com" }, null, NOW), 400);
    expect(store.tables.office_board_cards ?? []).toHaveLength(0);
  });

  it("limite de cards por sede", async () => {
    const { sb, store } = setup();
    store.tables.office_board_cards = Array.from({ length: MURAL_MAX_CARDS }, (_, i) => ({ id: `c${i}`, office_id: OFFICE, created_at: "x" }));
    const ana = await access(sb, ANA);
    await expectError(createCard(sb, ana, { title: "mais um" }, null, NOW), 409, /cheio/);
  });
});

// ---------------------------------------------------------------------------
describe("validade", () => {
  it("card vencido some do mural e aparece em Vencidos; reativar devolve", async () => {
    const { sb } = setup();
    const ana = await access(sb, ANA);
    const fica = await createCard(sb, ana, { title: "Fica" }, null, NOW);
    const vence = await createCard(sb, ana, { title: "Promo de hoje", expiresAt: new Date(NOW + 2 * HOUR).toISOString() }, null, NOW);

    expect((await listCards(sb, ana, "active", NOW + HOUR)).rows.map((r) => r.id).sort()).toEqual([fica.id, vence.id].sort());
    const later = NOW + 3 * HOUR;
    expect((await listCards(sb, ana, "active", later)).rows.map((r) => r.id)).toEqual([fica.id]);
    expect((await listCards(sb, ana, "expired", later)).rows.map((r) => r.id)).toEqual([vence.id]);

    await patchCard(sb, ana, vence.id, { kind: "reactivate" }, later);
    expect((await listCards(sb, ana, "active", later)).rows).toHaveLength(2);
    expect((await listCards(sb, ana, "expired", later)).rows).toHaveLength(0);
  });

  it("isExpired e textos de data", () => {
    expect(isExpired({ expiresAt: null }, NOW)).toBe(false);
    expect(isExpired({ expiresAt: new Date(NOW - 1).toISOString() }, NOW)).toBe(true);
    expect(timeAgo(new Date(NOW - 30_000).toISOString(), NOW)).toBe("agora");
    expect(timeAgo(new Date(NOW - 5 * 60_000).toISOString(), NOW)).toBe("há 5 min");
    expect(timeAgo(new Date(NOW - 2 * HOUR).toISOString(), NOW)).toBe("há 2 h");
    expect(expiryLabel(new Date(NOW - HOUR).toISOString(), NOW)).toMatch(/^Venceu em/);
    expect(expiryLabel(new Date(NOW + 3 * 24 * HOUR).toISOString(), NOW)).toBe("Some em 3 dias");
    expect(endOfDayIso("2026-12-20")).not.toBeNull();
    expect(endOfDayIso("20/12/2026")).toBeNull();
  });
});

describe("ordem e novidade", () => {
  it("fixados primeiro, depois os mais novos", () => {
    const c = (id: string, pinned: boolean, createdAt: string) => ({ id, pinned, createdAt });
    const out = sortCards([c("a", false, "2026-01-01"), c("b", true, "2025-01-01"), c("c", false, "2026-02-01")]);
    expect(out.map((x) => x.id)).toEqual(["b", "c", "a"]);
  });

  it("bolinha: card novo de outra pessoa até abrir o mural; o próprio card não acende", async () => {
    const { sb } = setup();
    const ana = await access(sb, ANA);
    const bia = await access(sb, BIA);
    await createCard(sb, ana, { title: "Da Ana" }, null, NOW);
    const sAna = await muralStatus(sb, ana, NOW);
    expect(hasNews(sAna.latestAt, sAna.seenAt)).toBe(false); // card dela mesma
    const sBia = await muralStatus(sb, bia, NOW);
    expect(hasNews(sBia.latestAt, sBia.seenAt)).toBe(true);
    await markSeen(sb, bia, NOW + 1000);
    const depois = await muralStatus(sb, bia, NOW + 2000);
    expect(hasNews(depois.latestAt, depois.seenAt)).toBe(false);
    await createCard(sb, ana, { title: "Outro" }, null, NOW + 5000);
    const novo = await muralStatus(sb, bia, NOW + 6000);
    expect(hasNews(novo.latestAt, novo.seenAt)).toBe(true);
  });

  it("convidado não grava 'visto' no banco", async () => {
    const { sb, store } = setup();
    const guestId = await approvedGuest(sb);
    const g: MuralAccess = await resolveMuralAccess(sb, OFFICE, { kind: "guest", guestId }, NOW);
    await markSeen(sb, g, NOW);
    expect(store.tables.office_board_seen ?? []).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
describe("quadro do mural no mapa", async () => {
  const M = await import("@/lib/game/map");
  const rooms = (...seats: number[]) => seats.map((s, i) => ({ key: `sala-${String(i + 1).padStart(2, "0")}`, seats: s }));
  const specs: [string, import("@/lib/game/map").LayoutSpec | null][] = [
    ["clássico", null],
    ["padrão", { ...M.DEFAULT_LAYOUT, rooms: rooms(12, 6, 4, 2) }],
    ["pequeno", { desks: 2, kitchen: false, pool: false, games: false, rooms: rooms(1) }],
    ["grande", { desks: 40, kitchen: true, pool: true, games: false, rooms: rooms(24, 13, 20, 12, 7) }],
  ];
  it.each(specs)("%s: um mural na parede da área de trabalho, sem cobrir a logo, clicável", (_n, spec) => {
    const m = M.buildMap(spec);
    const boards = m.items.filter((i) => i.type === "muralBoard");
    expect(boards).toHaveLength(1);
    const b = boards[0];
    const w = M.ITEM_DEFS.muralBoard.w / M.TILE;
    // inteiro sobre parede com piso logo abaixo (face visível), acima da área de trabalho
    for (let tx = Math.floor(b.x); tx < Math.ceil(b.x + w); tx++) {
      expect(m.floor[b.y][tx], `parede em ${tx}`).toBe(M.Floor.Wall);
      expect(m.floor[b.y + 1][tx], `piso abaixo de ${tx}`).not.toBe(M.Floor.Wall);
      expect(M.zoneIn(m, tx, b.y + 1)?.kind).toBe("work");
    }
    if (m.logo) {
      const l1 = m.logo.x - m.logo.w / 2;
      const l2 = m.logo.x + m.logo.w / 2;
      expect(b.x >= l2 || b.x + w <= l1, "não cobre a logo").toBe(true);
    }
    M.applyMap(m, `mural-${_n}`);
    const inter = M.INTERACTIONS.filter((i) => i.kind === "mural");
    expect(inter).toHaveLength(1);
    expect(inter[0].dir).toBe("up");
  });
});
