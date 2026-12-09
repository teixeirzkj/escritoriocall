import * as Phaser from "phaser";
import type { GameBridge } from "./bridge";
import type { MapIssue } from "./health";
import { OfficeScene } from "./OfficeScene";

export interface GameHandle {
  destroy: () => void;
  setZoom: (z: number) => void;
  refreshLabels: () => void;
  resetPan: () => void;
  /** Modo econômico: o mapa redesenha só 4 vezes por segundo (ex.: reunião em tela cheia por cima). */
  setLowPower: (on: boolean) => void;
  /** Recria o mapa do zero (botão "Recarregar mapa"). Mantém posição, pessoas e chamadas. */
  reload: () => void;
}

export interface GameOptions {
  /** "canvas" força o desenho sem WebGL. Padrão: WebGL, com Canvas como reserva. */
  renderer?: "auto" | "canvas";
  /** Avisos de saúde do mapa (perda do WebGL, recuperação, falha). */
  onIssue?: (issue: MapIssue) => void;
}

/** Quanto esperar o navegador devolver o WebGL antes de recriar o mapa no modo Canvas. */
const WEBGL_RESTORE_TIMEOUT = 8_000;
/** Quanto esperar a cena nova ficar pronta antes de mostrar o aviso. */
const READY_TIMEOUT = 15_000;

/**
 * Cria o jogo Phaser dentro do elemento informado. Só roda no navegador.
 *
 * Quando a placa de vídeo reinicia, o navegador derruba o WebGL. O Phaser recria as texturas
 * sozinho quando ele volta, e a cena redesenha o que é feito por código. Se o WebGL não voltar,
 * o mapa é recriado no modo Canvas; se nem assim der certo, `onIssue` recebe "map-failed" e a
 * página mostra o botão "Recarregar mapa". O estado (posição, pessoas) mora na ponte, então
 * recriar o jogo não mexe nas chamadas de áudio/vídeo.
 */
export function createGame(parent: HTMLElement, bridge: GameBridge, opts: GameOptions = {}): GameHandle {
  let type: number = opts.renderer === "canvas" ? Phaser.CANVAS : Phaser.AUTO;
  let game: Phaser.Game | null = null;
  let destroyed = false;
  let lowPower = false;
  let lowTimer: number | null = null;
  let lostTimer: number | null = null;
  let readyTimer: number | null = null;
  let lostAt = 0;
  /** Recriações automáticas seguidas (evita laço infinito). */
  let autoRebuilds = 0;

  const rendererName = (): "webgl" | "canvas" =>
    game?.renderer && game.renderer.type === Phaser.WEBGL ? "webgl" : "canvas";
  const report = (issue: MapIssue) => opts.onIssue?.({ renderer: rendererName(), ...issue });
  const scene = () => (game?.scene.getScene("office") as OfficeScene | null) ?? null;

  const clearTimers = () => {
    if (lostTimer !== null) window.clearTimeout(lostTimer);
    if (readyTimer !== null) window.clearTimeout(readyTimer);
    lostTimer = readyTimer = null;
  };

  const applyLowPower = () => {
    if (!game) return;
    if (lowPower && lowTimer === null) {
      game.loop.sleep();
      const g = game;
      lowTimer = window.setInterval(() => g.loop.tick(), 250);
    } else if (!lowPower && lowTimer !== null) {
      window.clearInterval(lowTimer);
      lowTimer = null;
      game.loop.wake(true);
    }
  };

  const make = (renderType: number) =>
    new Phaser.Game({
      type: renderType,
      parent,
      pixelArt: true,
      roundPixels: true,
      backgroundColor: "#0e1533",
      scale: {
        mode: Phaser.Scale.RESIZE,
        width: parent.clientWidth || 800,
        height: parent.clientHeight || 600,
      },
      input: { keyboard: { target: window }, mouse: { preventDefaultWheel: false }, activePointers: 3 },
      audio: { noAudio: true },
      banner: false,
      fps: { target: 60 },
    });

  /** Desmonta o jogo atual (acorda o laço antes: dormindo, o Phaser nunca terminaria o destroy). */
  const teardown = () => {
    clearTimers();
    if (lowTimer !== null) {
      window.clearInterval(lowTimer);
      lowTimer = null;
    }
    if (!game) return;
    const g = game;
    game = null;
    try {
      g.loop.wake();
      g.destroy(true);
    } catch {
      // jogo já quebrado: remove o canvas na mão
    }
    for (const c of Array.from(parent.querySelectorAll("canvas"))) if (c === g.canvas) c.remove();
  };

  const watchRenderer = (g: Phaser.Game) => {
    const r = g.renderer;
    if (!(r instanceof Phaser.Renderer.WebGL.WebGLRenderer)) return;
    r.on(Phaser.Renderer.Events.LOSE_WEBGL, () => {
      if (game !== g) return;
      lostAt = Date.now();
      report({ event: "webgl-lost" });
      if (lostTimer !== null) window.clearTimeout(lostTimer);
      lostTimer = window.setTimeout(() => {
        lostTimer = null;
        if (game !== g || !r.contextLost) return;
        report({ event: "webgl-unrecovered", ms: Date.now() - lostAt });
        rebuild(Phaser.CANVAS, "fallback-canvas");
      }, WEBGL_RESTORE_TIMEOUT);
    });
    r.on(Phaser.Renderer.Events.RESTORE_WEBGL, () => {
      if (game !== g) return;
      if (lostTimer !== null) window.clearTimeout(lostTimer);
      lostTimer = null;
      report({ event: "webgl-restored", ms: lostAt ? Date.now() - lostAt : undefined });
      scene()?.onContextRestored();
    });
  };

  /** Problemas que a própria cena encontra (texturas que continuam apagadas). */
  const onSceneIssue = (issue: MapIssue) => {
    report(issue);
    if (issue.event === "textures-still-blank") {
      if (autoRebuilds < 1) rebuild(type, "map-rebuilt");
      else fail("textures-still-blank");
    }
  };

  const fail = (detail: string) => {
    clearTimers();
    report({ event: "map-failed", detail });
  };

  const boot = (renderType: number) => {
    type = renderType;
    try {
      game = make(renderType);
    } catch (e) {
      // WebGL bloqueado pelo navegador (ex.: depois de várias quedas da GPU): tenta no Canvas.
      for (const c of Array.from(parent.querySelectorAll("canvas"))) c.remove();
      game = null;
      if (renderType === Phaser.CANVAS) throw e;
      type = Phaser.CANVAS;
      game = make(Phaser.CANVAS);
      report({ event: "fallback-canvas", detail: e instanceof Error ? e.message : String(e) });
    }
    const g = game;
    g.scene.add("office", OfficeScene, true, {
      bridge,
      onIssue: onSceneIssue,
      onCreated: () => {
        if (game !== g) return;
        if (readyTimer !== null) window.clearTimeout(readyTimer);
        readyTimer = null;
      },
    });
    if (g.isBooted) watchRenderer(g);
    else g.events.once(Phaser.Core.Events.BOOT, () => watchRenderer(g));
    applyLowPower();
  };

  function rebuild(renderType: number, event: "fallback-canvas" | "map-rebuilt" | "map-reloaded") {
    if (destroyed) return;
    if (event !== "map-reloaded") autoRebuilds++;
    teardown();
    try {
      boot(renderType);
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
      return;
    }
    report({ event });
    readyTimer = window.setTimeout(() => {
      readyTimer = null;
      fail("cena não ficou pronta");
    }, READY_TIMEOUT);
  }

  boot(type);

  return {
    destroy: () => {
      destroyed = true;
      teardown();
    },
    setLowPower: (on) => {
      lowPower = on;
      applyLowPower();
    },
    setZoom: (z) => scene()?.setZoom(z),
    refreshLabels: () => scene()?.refreshLabels(),
    resetPan: () => scene()?.resetPan(),
    reload: () => {
      autoRebuilds = 0;
      // Se o WebGL caiu (ou já estava no Canvas por causa disso), recria no Canvas.
      const webglBroken = game?.renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer && game.renderer.contextLost;
      rebuild(webglBroken || type === Phaser.CANVAS ? Phaser.CANVAS : Phaser.AUTO, "map-reloaded");
    },
  };
}
