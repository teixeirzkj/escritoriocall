import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Encerra a sessão e leva à página "acesso não ativo". Alvo do redirect da sede
 * quando a conferência de acesso (item 2) devolve active=false. GET porque vem
 * de um redirect de Server Component; a sessão é limpa aqui no servidor.
 */
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  return NextResponse.redirect(new URL("/academy/bloqueado", req.nextUrl.origin), { status: 303 });
}
