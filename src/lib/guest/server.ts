import "server-only";
import type { NextRequest, NextResponse } from "next/server";
import { serverSigningSecret } from "@/lib/env";
import { GUEST_COOKIE, signGuestCookie, verifyGuestCookie } from "@/lib/guest/cookie";

/** Lê e confere o cookie do convidado desta requisição; devolve o id ou null. */
export function guestIdFromRequest(req: NextRequest): string | null {
  const raw = req.cookies.get(GUEST_COOKIE)?.value;
  return verifyGuestCookie(raw, serverSigningSecret());
}

/** Grava o cookie assinado do convidado na resposta (httpOnly, 24 h). */
export function setGuestCookie(res: NextResponse, guestId: string): void {
  res.cookies.set(GUEST_COOKIE, signGuestCookie(guestId, serverSigningSecret()), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 24 * 60 * 60,
  });
}

/** Apaga o cookie do convidado (saída). */
export function clearGuestCookie(res: NextResponse): void {
  res.cookies.set(GUEST_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}
