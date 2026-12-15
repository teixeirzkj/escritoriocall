/**
 * Configuração do Academy Connect (lida do ambiente / secrets do Worker).
 *
 *   ACADEMY_CONNECT_SECRET — segredo combinado com a Comunidade (HS256 + webhook
 *                            + Bearer da conferência). Sem ele, o Connect fica
 *                            desligado: /academy/entrar mostra página de erro e
 *                            o webhook responde 503 (nada mais quebra).
 *   ACADEMY_URL            — base da Comunidade (padrão abaixo).
 *   ACADEMY_FEATURE_SLUGS  — slugs aceitos no claim `aud` (vírgula).
 *   ACADEMY_DEFAULT_MAX_MEMBERS — limite de pessoas das sedes criadas pela
 *                            Comunidade (padrão 25).
 */

export const ACADEMY_URL_DEFAULT = "https://academy.teteatete.com.br";
const FEATURE_SLUGS_DEFAULT = ["escritorio-virtual", "escritorio-virtual-duda"];
const DEFAULT_MAX_MEMBERS = 25;

export interface AcademyConfig {
  secret: string;
  url: string;
  featureSlugs: string[];
  defaultMaxMembers: number;
}

/** Base da Comunidade (sempre disponível, mesmo sem o Connect ligado). */
export function academyUrl(): string {
  return (process.env.ACADEMY_URL || ACADEMY_URL_DEFAULT).replace(/\/$/, "");
}

/** Link para a página da Comunidade (botão "Voltar para a Comunidade"). */
export function communityUrl(): string {
  return `${academyUrl()}/comunidade`;
}

/** Slugs aceitos no `aud` (sempre disponível, mesmo sem segredo). */
export function academyFeatureSlugs(): string[] {
  const raw = (process.env.ACADEMY_FEATURE_SLUGS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return raw.length ? raw : FEATURE_SLUGS_DEFAULT;
}

export function academyDefaultMaxMembers(): number {
  const n = Number(process.env.ACADEMY_DEFAULT_MAX_MEMBERS);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_MAX_MEMBERS;
}

/** true quando o segredo está configurado (Connect ligado). */
export function academyEnabled(): boolean {
  return Boolean(process.env.ACADEMY_CONNECT_SECRET);
}

/** Config completa; lança se o segredo faltar (use academyEnabled() antes). */
export function academyConfig(): AcademyConfig {
  const secret = process.env.ACADEMY_CONNECT_SECRET || "";
  if (!secret) throw new Error("ACADEMY_CONNECT_SECRET ausente");
  return {
    secret,
    url: academyUrl(),
    featureSlugs: academyFeatureSlugs(),
    defaultMaxMembers: academyDefaultMaxMembers(),
  };
}
