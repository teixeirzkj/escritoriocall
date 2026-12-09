/**
 * Saúde do mapa (Phaser): eventos de perda/recuperação do desenho e um registro leve no servidor.
 * Não importa Phaser — usado pela cena, pelo createGame, pelo React e pela rota da API.
 */

export const MAP_ISSUE_EVENTS = [
  /** A placa de vídeo parou (contexto WebGL perdido). */
  "webgl-lost",
  /** O navegador devolveu o WebGL; texturas e textos são redesenhados. */
  "webgl-restored",
  /** O WebGL não voltou a tempo: o mapa é recriado no modo Canvas. */
  "webgl-unrecovered",
  /** Mapa recriado no modo Canvas (sem WebGL). */
  "fallback-canvas",
  /** Texturas feitas por código redesenhadas e reenviadas. */
  "textures-rebuilt",
  /** A conferência periódica achou textura apagada. */
  "textures-blank",
  /** Continuou apagada mesmo depois de redesenhar. */
  "textures-still-blank",
  /** O mapa foi recriado do zero automaticamente. */
  "map-rebuilt",
  /** Não deu para recuperar: aparece o aviso com o botão "Recarregar mapa". */
  "map-failed",
  /** A pessoa clicou em "Recarregar mapa". */
  "map-reloaded",
  /** Logo de sala/empresa não carregou depois das novas tentativas. */
  "logo-failed",
] as const;

export type MapIssueEvent = (typeof MAP_ISSUE_EVENTS)[number];

export interface MapIssue {
  event: MapIssueEvent;
  renderer?: "webgl" | "canvas";
  detail?: string;
  /** Duração (ex.: tempo sem WebGL, tempo para redesenhar). */
  ms?: number;
}

const sent = new Map<string, number>();
let total = 0;

/**
 * Registra o evento no console e manda um aviso curto ao servidor (aparece nos logs do
 * Cloudflare). No máximo 30 por página aberta e o mesmo evento 1 vez por minuto.
 */
export function reportMapIssue(officeId: string | null, issue: MapIssue) {
  const level = issue.event === "map-failed" || issue.event === "textures-still-blank" ? "error" : "warn";
  console[level]("[mapa]", issue.event, issue);
  if (typeof window === "undefined") return;
  const sig = `${issue.event}:${issue.detail ?? ""}`;
  const now = Date.now();
  if (total >= 30 || now - (sent.get(sig) ?? 0) < 60_000) return;
  sent.set(sig, now);
  total++;
  try {
    void fetch("/api/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        officeId,
        event: issue.event,
        renderer: issue.renderer,
        detail: issue.detail?.slice(0, 200),
        ms: issue.ms === undefined ? undefined : Math.max(0, Math.min(86_400_000, Math.round(issue.ms))),
        ua: navigator.userAgent.slice(0, 300),
      }),
    }).catch(() => {});
  } catch {
    // telemetria nunca pode atrapalhar o mapa
  }
}
