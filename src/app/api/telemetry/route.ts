import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { assertUser } from "@/lib/auth";
import { MAP_ISSUE_EVENTS } from "@/lib/game/health";
import { handleRouteError } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const body = z.object({
  officeId: z.uuid().nullish(),
  event: z.enum(MAP_ISSUE_EVENTS),
  renderer: z.enum(["webgl", "canvas"]).optional(),
  detail: z.string().max(200).optional(),
  ms: z.number().int().min(0).max(86_400_000).optional(),
  ua: z.string().max(300).optional(),
});

/**
 * Telemetria leve do mapa (perda do WebGL, texturas apagadas, recuperação).
 * Não grava no banco: só escreve uma linha nos logs do Worker (Cloudflare → Observability).
 */
export async function POST(req: NextRequest) {
  try {
    const { user } = await assertUser();
    const input = body.parse(await req.json());
    if (!rateLimit(`telemetry:${user.id}`, 20, 10 * 60_000).ok) {
      return NextResponse.json({ ok: true, skipped: true });
    }
    console.warn(JSON.stringify({ tag: "map-telemetry", user: user.id, ...input }));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleRouteError(e);
  }
}
