import { NextResponse } from "next/server";
import { mediaProvider } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Versão publicada e serviço de áudio/vídeo atual (abas antigas se atualizam sozinhas). */
export function GET() {
  return NextResponse.json(
    {
      build: process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev",
      provider: mediaProvider(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
