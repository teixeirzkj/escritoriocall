import "server-only";
import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSessionUser, HttpError } from "@/lib/auth";
import { guestIdFromRequest } from "@/lib/guest/server";
import { MuralError, resolveMuralAccess, type MuralAccess } from "@/lib/mural-server";
import type { MuralEvent } from "@/lib/mural";
import { publishServer } from "@/lib/realtime/ably-server";
import { ch } from "@/lib/realtime/channels";

export const MURAL_BUCKET = "mural";
/** Validade dos links assinados das imagens (o mural recarrega a lista ao abrir). */
export const SIGNED_URL_TTL_S = 6 * 60 * 60;

/** Membro (sessão do Supabase) ou convidado (cookie assinado) → acesso ao mural da sede. */
export async function muralAccessFor(req: NextRequest, admin: SupabaseClient, officeId: string): Promise<MuralAccess> {
  const session = await getSessionUser();
  if (session.user) return asHttp(() => resolveMuralAccess(admin, officeId, { kind: "member", userId: session.user!.id }));
  const guestId = guestIdFromRequest(req);
  if (!guestId) throw new HttpError(401, "Não autenticado");
  return asHttp(() => resolveMuralAccess(admin, officeId, { kind: "guest", guestId }));
}

/** Converte MuralError em HttpError (que o handleRouteError já sabe responder). */
export async function asHttp<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof MuralError) throw new HttpError(e.status, e.message);
    throw e;
  }
}

/**
 * Avisa quem está no escritório (canal do chat geral da sede: membros e convidados
 * assinam; só o servidor publica). Falha no aviso não desfaz a alteração.
 */
export async function announce(officeId: string, ev: MuralEvent) {
  try {
    await publishServer(officeId, ch.chat(officeId), "mural", ev);
  } catch (e) {
    console.warn("[mural] aviso em tempo real falhou", e instanceof Error ? e.message : e);
  }
}

/** Remove imagens que deixaram de ser usadas (sem derrubar a requisição se falhar). */
export async function removeImages(admin: SupabaseClient, paths: (string | null | undefined)[]) {
  const list = paths.filter(Boolean) as string[];
  if (!list.length) return;
  try {
    await admin.storage.from(MURAL_BUCKET).remove(list);
  } catch (e) {
    console.warn("[mural] não foi possível apagar imagem", e instanceof Error ? e.message : e);
  }
}

/** Links assinados (temporários) das imagens do bucket privado. */
export async function signImages(admin: SupabaseClient, paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!paths.length) return out;
  const { data } = await admin.storage.from(MURAL_BUCKET).createSignedUrls(paths, SIGNED_URL_TTL_S);
  for (const d of data ?? []) if (d.path && d.signedUrl) out.set(d.path, d.signedUrl);
  return out;
}

export async function displayName(admin: SupabaseClient, userId: string): Promise<string> {
  const { data } = await admin.from("profiles").select("display_name").eq("id", userId).maybeSingle();
  return (data as { display_name?: string } | null)?.display_name ?? "Alguém";
}
