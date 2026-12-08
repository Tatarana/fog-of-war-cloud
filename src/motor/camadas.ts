/**
 * Camadas raster da névoa, na escala K (o lado maior tem no máximo `LADO_MAX_CAMADA` px).
 * Porte de `newFog`, `stamp`, `applyRect`, `fillAll`, `polyFill`, `objFill`, `rebuildCover`, `rebuildDark`
 * e da parte de memória de `stepToken` da v1.
 *
 * Camadas (alfa 255 = coberto, 0 = aberto):
 * - névoa: o que o mestre revelou ou cobriu à mão;
 * - memória: tudo o que os tokens já viram;
 * - cobertura: o que os jogadores realmente veem (névoa − visão ao vivo − memória, se ligada);
 * - escuridão: o que as luzes não iluminam.
 *
 * Trabalha sobre uma interface mínima de contexto 2D, atendida por `CanvasRenderingContext2D` e por
 * `OffscreenCanvasRenderingContext2D`, para rodar no navegador do mestre (e, se um dia for preciso, num Worker).
 */
import {
  centroDoObjeto,
  linhaBloqueada,
  objetoVisto,
  poligonoDeVisao,
  raioDoObjeto,
} from './geometria';
import {
  alcanceDaLinhaDeVisao,
  bloqueadores,
  fontesDeLuz,
  pontosDoTrajeto,
  type Cena,
  type OpcoesVisao,
} from './cena';
import type { Objeto, Ponto, XY } from './tipos';

/** Lado maior das camadas, em px (v1: `FOG_MAX`). */
export const LADO_MAX_CAMADA = 1800;

/** Opacidade da memória sob a escuridão: o já visto fica só escurecido. */
export const ESCURIDAO_LEMBRADA = 'rgba(0,0,0,.62)';

export type Contexto2D = Pick<
  CanvasRenderingContext2D,
  | 'globalCompositeOperation'
  | 'globalAlpha'
  | 'fillStyle'
  | 'beginPath'
  | 'closePath'
  | 'moveTo'
  | 'lineTo'
  | 'arc'
  | 'rect'
  | 'fill'
  | 'fillRect'
  | 'clearRect'
  | 'drawImage'
  | 'save'
  | 'restore'
  | 'clip'
  | 'createRadialGradient'
>;

/** Uma camada: o contexto para desenhar e a imagem (o próprio canvas) para compor em outras. */
export interface Camada {
  ctx: Contexto2D;
  imagem: CanvasImageSource;
  largura: number;
  altura: number;
}

export interface Escala {
  /** Fator mapa → camada. */
  K: number;
  largura: number;
  altura: number;
}

/** Escala e tamanho das camadas para um mapa de `largura` × `altura` px. */
export function escalaDasCamadas(largura: number, altura: number): Escala {
  const K = Math.min(1, LADO_MAX_CAMADA / Math.max(largura, altura));
  return {
    K,
    largura: Math.max(1, Math.round(largura * K)),
    altura: Math.max(1, Math.round(altura * K)),
  };
}

/** Névoa nova: tudo coberto. A memória começa vazia. */
export function iniciarCamadas(nevoa: Camada, memoria: Camada): void {
  nevoa.ctx.globalCompositeOperation = 'source-over';
  nevoa.ctx.fillStyle = '#000';
  nevoa.ctx.fillRect(0, 0, nevoa.largura, nevoa.altura);
  memoria.ctx.clearRect(0, 0, memoria.largura, memoria.altura);
}

/** Pincel: círculo de raio `r` (px do mapa) com borda suave. */
export function carimbar(
  nevoa: Camada,
  K: number,
  x: number,
  y: number,
  r: number,
  revelar: boolean,
): void {
  const cx = x * K;
  const cy = y * K;
  const rr = Math.max(1, r * K);
  const g = nevoa.ctx.createRadialGradient(cx, cy, rr * 0.55, cx, cy, rr);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  nevoa.ctx.globalCompositeOperation = revelar ? 'destination-out' : 'source-over';
  nevoa.ctx.fillStyle = g;
  nevoa.ctx.beginPath();
  nevoa.ctx.arc(cx, cy, rr, 0, 2 * Math.PI);
  nevoa.ctx.fill();
  nevoa.ctx.globalCompositeOperation = 'source-over';
}

/** Retângulo entre dois cantos (px do mapa). */
export function retangulo(nevoa: Camada, K: number, a: XY, b: XY, revelar: boolean): void {
  nevoa.ctx.globalCompositeOperation = revelar ? 'destination-out' : 'source-over';
  nevoa.ctx.fillStyle = '#000';
  nevoa.ctx.fillRect(
    Math.min(a.x, b.x) * K,
    Math.min(a.y, b.y) * K,
    Math.abs(a.x - b.x) * K,
    Math.abs(a.y - b.y) * K,
  );
  nevoa.ctx.globalCompositeOperation = 'source-over';
}

/** Revelar tudo, ou cobrir tudo (cobrir também apaga a memória). */
export function preencherTudo(nevoa: Camada, memoria: Camada, revelar: boolean): void {
  nevoa.ctx.globalCompositeOperation = 'source-over';
  if (revelar) {
    nevoa.ctx.clearRect(0, 0, nevoa.largura, nevoa.altura);
    return;
  }
  nevoa.ctx.fillStyle = '#000';
  nevoa.ctx.fillRect(0, 0, nevoa.largura, nevoa.altura);
  memoria.ctx.clearRect(0, 0, memoria.largura, memoria.altura);
}

export function preencherPoligono(ctx: Contexto2D, K: number, poly: readonly Ponto[]): void {
  ctx.fillStyle = '#000';
  ctx.beginPath();
  poly.forEach(([x, y], i) => (i ? ctx.lineTo(x * K, y * K) : ctx.moveTo(x * K, y * K)));
  ctx.closePath();
  ctx.fill();
}

export function preencherObjeto(ctx: Contexto2D, K: number, o: Objeto): void {
  ctx.fillStyle = '#000';
  ctx.beginPath();
  if (o.k === 'c') ctx.arc(o.x * K, o.y * K, o.r * K, 0, 2 * Math.PI);
  else ctx.rect(o.x1 * K, o.y1 * K, (o.x2 - o.x1) * K, (o.y2 - o.y1) * K);
  ctx.fill();
}

/**
 * Recompõe a cobertura dos jogadores: névoa do mestre, menos a memória (se "lembrar" estiver ligado),
 * menos o que cada token vê agora. O que os tokens veem também entra na memória.
 * Devolve `true` se a memória foi alterada (precisa ser salva).
 */
export function comporCobertura(
  cobertura: Camada,
  nevoa: Camada,
  memoria: Camada,
  K: number,
  cena: Cena,
  op: OpcoesVisao,
): boolean {
  const c = cobertura.ctx;
  c.globalCompositeOperation = 'source-over';
  c.clearRect(0, 0, cobertura.largura, cobertura.altura);
  c.drawImage(nevoa.imagem, 0, 0);
  c.globalCompositeOperation = 'destination-out';
  if (op.lembrarVisto) c.drawImage(memoria.imagem, 0, 0);

  let memoriaMudou = false;
  if (op.revelarAoMover) {
    const segs = bloqueadores(cena);
    const R = alcanceDaLinhaDeVisao(cena, op);
    for (const t of cena.jogadores) {
      if (!t) continue;
      memoriaMudou = true;
      const poly = poligonoDeVisao(t.x, t.y, R, segs);
      preencherPoligono(c, K, poly);
      preencherPoligono(memoria.ctx, K, poly);
      for (const o of cena.objetos) {
        if (objetoVisto(o, t, R, segs)) {
          preencherObjeto(c, K, o);
          preencherObjeto(memoria.ctx, K, o);
        }
      }
    }
  }
  c.globalCompositeOperation = 'source-over';
  return memoriaMudou;
}

/**
 * Recompõe a escuridão: tudo escuro (ou só escurecido, se "lembrar" estiver ligado), menos a área
 * iluminada por cada luz até onde paredes e objetos deixam. Objeto iluminado aparece inteiro.
 */
export function comporEscuridao(escuridao: Camada, K: number, cena: Cena, op: OpcoesVisao): void {
  const d = escuridao.ctx;
  d.globalCompositeOperation = 'source-over';
  d.clearRect(0, 0, escuridao.largura, escuridao.altura);
  d.fillStyle = op.lembrarVisto ? ESCURIDAO_LEMBRADA : '#000';
  d.fillRect(0, 0, escuridao.largura, escuridao.altura);

  const fontes = fontesDeLuz(cena);
  const segs = bloqueadores(cena);
  d.globalCompositeOperation = 'destination-out';
  for (const f of fontes) {
    const poly = poligonoDeVisao(f.x, f.y, f.R, segs);
    const x = f.x * K;
    const y = f.y * K;
    const rr = f.R * K;
    d.save();
    d.beginPath();
    poly.forEach(([px, py], i) => (i ? d.lineTo(px * K, py * K) : d.moveTo(px * K, py * K)));
    d.closePath();
    d.clip();
    const g = d.createRadialGradient(x, y, rr * 0.3, x, y, rr); // brilha no centro e esmaece na borda
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    d.fillStyle = g;
    d.beginPath();
    d.arc(x, y, rr, 0, 2 * Math.PI);
    d.fill();
    d.restore();
  }
  for (const o of cena.objetos) {
    const [cx, cy] = centroDoObjeto(o);
    const outros = segs.filter((w) => w.oid !== o.id);
    const iluminado = fontes.some(
      (f) =>
        Math.hypot(cx - f.x, cy - f.y) - raioDoObjeto(o) <= f.R &&
        !linhaBloqueada(f.x, f.y, cx, cy, outros),
    );
    if (iluminado) {
      d.globalAlpha = 0.9;
      preencherObjeto(d, K, o);
      d.globalAlpha = 1;
    }
  }
  d.globalCompositeOperation = 'source-over';
}

/**
 * Guarda na memória o que o token viu ao longo do trajeto de `de` até `para`.
 * Devolve `true` se a memória foi alterada.
 */
export function marcarTrajetoNaMemoria(
  memoria: Camada,
  K: number,
  cena: Cena,
  op: OpcoesVisao,
  de: XY,
  para: XY,
): boolean {
  if (!op.revelarAoMover) return false;
  const pontos = pontosDoTrajeto(cena, op, de, para);
  if (!pontos.length) return false;
  const R = alcanceDaLinhaDeVisao(cena, op);
  const segs = bloqueadores(cena);
  for (const p of pontos) preencherPoligono(memoria.ctx, K, poligonoDeVisao(p.x, p.y, R, segs));
  return true;
}
