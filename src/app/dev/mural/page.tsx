import { notFound } from "next/navigation";
import { MuralPreviewClient } from "./ClientOnly";

export const metadata = { title: "Prévia do mural (dev)" };

/**
 * Prévia do MURAL só para desenvolvimento local: mapa de verdade (Phaser) com o
 * quadro na parede + o diálogo do mural ligado a uma API em memória. Serve para
 * testar no navegador sem Supabase/Ably. Em produção esta página não existe (404).
 */
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <MuralPreviewClient />;
}
