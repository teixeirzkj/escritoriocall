import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { MURAL_IMAGE_MAX_BYTES } from "@/lib/mural";
import {
  createCard,
  deleteCard,
  listCards,
  patchCard,
  sniffImage,
  toCard,
  type CardPatch,
  type MuralAccess,
} from "@/lib/mural-server";
import { announce, asHttp, displayName, MURAL_BUCKET, muralAccessFor, removeImages, signImages } from "@/lib/mural-http";
import { rateLimit } from "@/lib/rate-limit";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/** Cards do mural da sede. ?view=active (padrão) ou expired (só membros). */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const officeId = z.uuid().parse(sp.get("officeId"));
    const view = z.enum(["active", "expired"]).catch("active").parse(sp.get("view") ?? "active");
    const admin = supabaseAdmin();
    const access = await muralAccessFor(req, admin, officeId);
    const now = Date.now();
    const { rows, names } = await asHttp(() => listCards(admin, access, view, now));
    const urls = await signImages(admin, rows.map((r) => r.image_path).filter(Boolean) as string[]);
    return NextResponse.json(
      {
        cards: rows.map((r) => toCard(r, names, r.image_path ? urls.get(r.image_path) ?? null : null)),
        canEdit: access.canWrite,
        serverNow: now,
      },
      { headers: NO_STORE },
    );
  } catch (e) {
    return handleRouteError(e);
  }
}

/** Lê o corpo: JSON puro, ou multipart com o JSON em "data" e a imagem em "image". */
async function readBody(req: NextRequest): Promise<{ json: unknown; image: File | null }> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    const fd = await req.formData();
    const raw = fd.get("data");
    let json: unknown = null;
    try {
      json = typeof raw === "string" ? JSON.parse(raw) : null;
    } catch {
      throw new HttpError(400, "Dados inválidos");
    }
    const file = fd.get("image");
    return { json, image: file instanceof File && file.size > 0 ? file : null };
  }
  return { json: await req.json(), image: null };
}

/** Confere e envia a imagem para o bucket privado (pasta da sede). Devolve o caminho. */
async function uploadImage(admin: SupabaseClient, officeId: string, file: File): Promise<string> {
  if (file.size > MURAL_IMAGE_MAX_BYTES) throw new HttpError(400, "A imagem ficou grande demais (máx. 2 MB). Tente outra foto.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) throw new HttpError(400, "Use uma imagem JPG, PNG ou WEBP.");
  const path = `${officeId}/${randomUUID()}.${kind.ext}`;
  const { error } = await admin.storage.from(MURAL_BUCKET).upload(path, bytes, { contentType: kind.mime, upsert: false, cacheControl: "31536000" });
  if (error) throw new HttpError(500, "Não foi possível enviar a imagem. Tente de novo.");
  return path;
}

function limit(access: MuralAccess) {
  if (!access.userId) return;
  if (!rateLimit(`mural:${access.userId}`, 20, 60_000).ok) throw new HttpError(429, "Calma! Tente de novo em instantes.");
}

async function cardResponse(admin: SupabaseClient, row: Parameters<typeof toCard>[0], status = 200) {
  const ids = [row.author_id, row.updated_by].filter(Boolean) as string[];
  const names = new Map<string, string>();
  for (const id of ids) names.set(id, await displayName(admin, id));
  const urls = row.image_path ? await signImages(admin, [row.image_path]) : new Map<string, string>();
  return NextResponse.json({ card: toCard(row, names, row.image_path ? urls.get(row.image_path) ?? null : null) }, { status, headers: NO_STORE });
}

const officeOnly = z.object({ officeId: z.uuid() });

/** Novo card (qualquer membro da sede). */
export async function POST(req: NextRequest) {
  try {
    const { json, image } = await readBody(req);
    const { officeId } = officeOnly.parse(json);
    const admin = supabaseAdmin();
    const access = await muralAccessFor(req, admin, officeId);
    if (!access.canWrite) throw new HttpError(403, "Convidados podem ver o mural, mas não podem postar.");
    limit(access);
    const path = image ? await uploadImage(admin, officeId, image) : null;
    let row;
    try {
      row = await asHttp(() => createCard(admin, access, (json as { card?: unknown }).card, path));
    } catch (e) {
      await removeImages(admin, [path]);
      throw e;
    }
    const byName = await displayName(admin, access.userId!);
    await announce(officeId, { k: "created", id: row.id, by: access.userId!, byName, title: row.title });
    return cardResponse(admin, row, 201);
  } catch (e) {
    return handleRouteError(e);
  }
}

const patchBody = z.object({
  officeId: z.uuid(),
  id: z.uuid(),
  action: z.enum(["edit", "pin", "reactivate"]),
  card: z.unknown().optional(),
  pinned: z.boolean().optional(),
  removeImage: z.boolean().optional(),
});

/** Edita, fixa/desafixa ou reativa um card (qualquer membro, inclusive card de outra pessoa). */
export async function PATCH(req: NextRequest) {
  try {
    const { json, image } = await readBody(req);
    const input = patchBody.parse(json);
    const admin = supabaseAdmin();
    const access = await muralAccessFor(req, admin, input.officeId);
    if (!access.canWrite) throw new HttpError(403, "Convidados podem ver o mural, mas não podem editar.");
    limit(access);
    let patch: CardPatch;
    let uploaded: string | null = null;
    if (input.action === "pin") patch = { kind: "pin", pinned: Boolean(input.pinned) };
    else if (input.action === "reactivate") patch = { kind: "reactivate" };
    else {
      if (image) uploaded = await uploadImage(admin, input.officeId, image);
      patch = { kind: "edit", input: input.card, image: uploaded ?? (input.removeImage ? null : undefined) };
    }
    let result;
    try {
      result = await asHttp(() => patchCard(admin, access, input.id, patch));
    } catch (e) {
      await removeImages(admin, [uploaded]);
      throw e;
    }
    await removeImages(admin, [result.oldImage]);
    const byName = await displayName(admin, access.userId!);
    await announce(input.officeId, { k: "updated", id: input.id, by: access.userId!, byName, title: result.row.title });
    return cardResponse(admin, result.row);
  } catch (e) {
    return handleRouteError(e);
  }
}

const deleteBody = z.object({ officeId: z.uuid(), id: z.uuid() });

/** Apaga um card (qualquer membro). A confirmação é feita na tela. */
export async function DELETE(req: NextRequest) {
  try {
    const input = deleteBody.parse(await req.json());
    const admin = supabaseAdmin();
    const access = await muralAccessFor(req, admin, input.officeId);
    if (!access.canWrite) throw new HttpError(403, "Convidados podem ver o mural, mas não podem apagar.");
    limit(access);
    const { row, image } = await asHttp(() => deleteCard(admin, access, input.id));
    await removeImages(admin, [image]);
    const byName = await displayName(admin, access.userId!);
    await announce(input.officeId, { k: "deleted", id: input.id, by: access.userId!, byName, title: row.title });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (e) {
    return handleRouteError(e);
  }
}
