"use client";

import { MURAL_IMAGE_MAX_BYTES, MURAL_IMAGE_MAX_SIDE, type MuralCard, type MuralCardInput } from "@/lib/mural";

/** O que o mural faz com o servidor (a prévia de desenvolvimento usa uma versão em memória). */
export interface MuralApi {
  list(view: "active" | "expired"): Promise<{ cards: MuralCard[]; canEdit: boolean }>;
  create(card: MuralCardInput, image: Blob | null): Promise<MuralCard>;
  edit(id: string, card: MuralCardInput, image: Blob | null, removeImage: boolean): Promise<MuralCard>;
  pin(id: string, pinned: boolean): Promise<MuralCard>;
  reactivate(id: string): Promise<MuralCard>;
  remove(id: string): Promise<void>;
  /** Situação da bolinha de novidade. */
  status(): Promise<{ latestAt: string | null; seenAt: string | null }>;
  markSeen(): Promise<void>;
}

/** Erro com a mensagem amigável que o servidor mandou. */
const SAVE_FAIL = "Não foi possível salvar agora. Tente de novo.";
const LOAD_FAIL = "Não foi possível carregar o mural. Tente de novo.";

async function call<T>(url: string, init?: RequestInit, fallback = SAVE_FAIL): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", ...init });
  } catch {
    throw new Error("Sem conexão. Confira a internet e tente de novo.");
  }
  const j = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) {
    if (res.status === 429) throw new Error(j?.error ?? "Calma! Tente de novo em instantes.");
    if (res.status === 413) throw new Error("A imagem é grande demais. Tente outra foto.");
    throw new Error(j?.error && j.error !== "Erro interno" && res.status < 500 ? j.error : fallback);
  }
  return j as T;
}

function body(data: unknown, image: Blob | null): RequestInit {
  if (!image) return { body: JSON.stringify(data), headers: { "Content-Type": "application/json" } };
  const fd = new FormData();
  fd.set("data", JSON.stringify(data));
  fd.set("image", image, "imagem");
  return { body: fd };
}

export function httpMuralApi(officeId: string): MuralApi {
  return {
    list: (view) => call(`/api/mural?officeId=${officeId}&view=${view}`, undefined, LOAD_FAIL),
    create: async (card, image) => (await call<{ card: MuralCard }>("/api/mural", { method: "POST", ...body({ officeId, card }, image) })).card,
    edit: async (id, card, image, removeImage) =>
      (await call<{ card: MuralCard }>("/api/mural", { method: "PATCH", ...body({ officeId, id, action: "edit", card, removeImage }, image) })).card,
    pin: async (id, pinned) => (await call<{ card: MuralCard }>("/api/mural", { method: "PATCH", ...body({ officeId, id, action: "pin", pinned }, null) })).card,
    reactivate: async (id) => (await call<{ card: MuralCard }>("/api/mural", { method: "PATCH", ...body({ officeId, id, action: "reactivate" }, null) })).card,
    remove: async (id) => {
      await call("/api/mural", { method: "DELETE", ...body({ officeId, id }, null) });
    },
    status: () => call(`/api/mural/seen?officeId=${officeId}`, undefined, LOAD_FAIL),
    markSeen: async () => {
      await call("/api/mural/seen", { method: "POST", ...body({ officeId }, null) });
    },
  };
}

/**
 * Reduz a foto no navegador (lado maior até 1600 px, JPEG 85%) para enviar rápido e
 * caber no limite. Se não der para reduzir (formato que o navegador não abre), manda
 * a original se ela já for pequena e de um tipo aceito.
 */
export async function prepareImage(file: File): Promise<Blob> {
  const accepted = ["image/jpeg", "image/png", "image/webp"];
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MURAL_IMAGE_MAX_SIDE / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.fillStyle = "#ffffff"; // PNG transparente vira fundo branco (como num papel)
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
    if (blob && blob.size <= MURAL_IMAGE_MAX_BYTES) {
      // Já era pequena e não precisou reduzir: fica com a menor das duas.
      return scale === 1 && accepted.includes(file.type) && file.size < blob.size ? file : blob;
    }
  } catch {
    /* cai no plano B abaixo */
  }
  if (accepted.includes(file.type) && file.size <= MURAL_IMAGE_MAX_BYTES) return file;
  throw new Error("Não consegui usar essa imagem. Escolha uma foto JPG, PNG ou WEBP.");
}
