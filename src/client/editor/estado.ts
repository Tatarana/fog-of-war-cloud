/**
 * Estado do editor do mestre: o mapa aberto, os tokens, as camadas da névoa e as leituras de pixel.
 * Equivale às variáveis globais da v1. As regras de visão e névoa vêm do motor (`src/motor`).
 */
import {
  PilhaDesfazer,
  celula,
  comporCobertura,
  comporEscuridao,
  escalaDasCamadas,
  iniciarCamadas,
  raioDoJogador,
  type Amostras,
  type Camada,
  type Cena,
  type Criatura,
  type Grupo,
  type LuzFixa,
  type Objeto,
  type OpcoesVisao,
  type Parede,
  type Pin,
  type PosicaoJogador,
  type Vista,
  type XY,
} from '../../motor';
import { marcado, numero } from './dom';

export type Ferramenta =
  'brush' | 'rect' | 'pan' | 'wall' | 'door' | 'erase' | 'grid' | 'obj' | 'light' | 'pin';

export type Imagem = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

/** Token de jogador: a posição no mapa atual e a foto (que vale para todos os mapas). */
export interface TokenJogador extends PosicaoJogador {
  img: Imagem;
  data: string;
}

export interface CriaturaViva extends Criatura {
  img: Imagem | null;
}

/** Região do mapa que os jogadores veem ("Enquadrar"); `null` = mapa inteiro. */
export interface Regiao {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const CORES_JOGADORES = ['#e0b64a', '#5fb3d6', '#d6675f', '#7fc77a', '#b58ae0'] as const;
export const JOGADORES = 5;

export const E = {
  mapa: null as ImageBitmap | null,
  largura: 0,
  altura: 0,
  K: 1,
  ferramenta: 'brush' as Ferramenta,
  revelar: true,
  vista: { s: 1, x: 0, y: 0 } as Vista,
  escalaAjuste: 1,
  regiaoJogadores: null as Regiao | null,

  paredes: [] as Parede[],
  objetos: [] as Objeto[],
  luzes: [] as LuzFixa[],
  pins: [] as Pin[],
  pinSelecionado: null as Pin | null,
  jogadores: Array.from({ length: JOGADORES }, () => null) as (TokenJogador | null)[],
  criaturas: [] as CriaturaViva[],
  grupo: { on: false, x: 0, y: 0, rs: 3 } as Grupo,
  gridPx: 0,
  gridOx: 0,
  gridOy: 0,
  tochaFt: 40,

  /** A cobertura/escuridão precisam ser recompostas. */
  coberturaSuja: true,
  escuridaoSuja: true,
  versaoCobertura: 0,
  versaoEscuridao: 0,
  /** A névoa/memória mudaram desde o último salvamento (codificar PNG é caro). */
  nevoaMudou: true,
  memoriaMudou: true,
};

export const desfazer = new PilhaDesfazer<HTMLCanvasElement>();

/* ---------- camadas ---------- */

interface CanvasDeCamada {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

function novoCanvas(leituraFrequente: boolean): CanvasDeCamada {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: leituraFrequente });
  if (!ctx) throw new Error('Canvas 2D indisponível');
  return { canvas, ctx };
}

export const CAMADAS = {
  nevoa: novoCanvas(false),
  memoria: novoCanvas(false),
  cobertura: novoCanvas(true),
  escuridao: novoCanvas(true),
};

export const camada = (c: CanvasDeCamada): Camada => ({
  ctx: c.ctx,
  imagem: c.canvas,
  largura: c.canvas.width,
  altura: c.canvas.height,
});

const redimensionar = (c: CanvasDeCamada, w: number, h: number): void => {
  if (c.canvas.width !== w || c.canvas.height !== h) {
    c.canvas.width = w;
    c.canvas.height = h;
  }
};

/** Névoa nova para o mapa atual: tudo coberto, memória vazia. */
export function novaNevoa(): void {
  const esc = escalaDasCamadas(E.largura, E.altura);
  E.K = esc.K;
  for (const c of Object.values(CAMADAS)) redimensionar(c, esc.largura, esc.altura);
  iniciarCamadas(camada(CAMADAS.nevoa), camada(CAMADAS.memoria));
  E.nevoaMudou = true;
  E.memoriaMudou = true;
  sujar();
}

/** Marca cobertura e escuridão para recompor. */
export function sujar(): void {
  E.coberturaSuja = true;
  E.escuridaoSuja = true;
}

/* ---------- cena e opções ---------- */

export function cena(): Cena {
  return {
    largura: E.largura,
    altura: E.altura,
    paredes: E.paredes,
    objetos: E.objetos,
    luzes: E.luzes,
    jogadores: E.jogadores,
    criaturas: E.criaturas,
    pins: E.pins,
    gridPx: E.gridPx,
    tochaFt: E.tochaFt,
  };
}

export const opcoes = (): OpcoesVisao => ({
  alcancePct: numero('vision'),
  revelarAoMover: marcado('revealMove'),
  lembrarVisto: marcado('torchMem'),
});

export const tamanhoJogadores = (): number => numero('tokSize');
export const celulaAtual = (): number => celula(cena());
export const raioJogador = (): number => raioDoJogador(cena(), tamanhoJogadores());

/* ---------- composição e leituras de pixel ---------- */

const leiturasCobertura = new Map<number, number>();
const leiturasEscuridao = new Map<number, number>();

export function recomporCobertura(): void {
  E.coberturaSuja = false;
  E.versaoCobertura++;
  leiturasCobertura.clear();
  const { nevoa, memoria, cobertura } = CAMADAS;
  if (comporCobertura(camada(cobertura), camada(nevoa), camada(memoria), E.K, cena(), opcoes()))
    E.memoriaMudou = true;
}

export function recomporEscuridao(): void {
  E.escuridaoSuja = false;
  E.versaoEscuridao++;
  leiturasEscuridao.clear();
  comporEscuridao(camada(CAMADAS.escuridao), E.K, cena(), opcoes());
}

function alfa(c: CanvasDeCamada, cache: Map<number, number>, p: XY): number {
  const px = Math.max(0, Math.min(c.canvas.width - 1, Math.round(p.x * E.K)));
  const py = Math.max(0, Math.min(c.canvas.height - 1, Math.round(p.y * E.K)));
  const chave = py * c.canvas.width + px;
  let v = cache.get(chave);
  if (v === undefined) {
    v = c.ctx.getImageData(px, py, 1, 1).data[3]!; // uma leitura por ponto a cada recomposição
    cache.set(chave, v);
  }
  return v;
}

export const amostras: Amostras = {
  cobertura: (x, y) => {
    if (E.coberturaSuja) recomporCobertura();
    return alfa(CAMADAS.cobertura, leiturasCobertura, { x, y });
  },
  escuridao: (x, y) => {
    if (E.escuridaoSuja) recomporEscuridao();
    return alfa(CAMADAS.escuridao, leiturasEscuridao, { x, y });
  },
};

/* ---------- interação em andamento (para o desenho da sobreposição) ---------- */

export const I = {
  /** Ponteiro sobre o mapa (px de tela); `null` em toque ou fora do mapa. */
  sobre: null as XY | null,
  inicioRetangulo: null as XY | null,
  inicioSegmento: null as XY | null,
  inicioGrid: null as XY | null,
  inicioObjeto: null as XY | null,
  /** Paredes sugeridas pela detecção (em rosa), em px do mapa. */
  sugeridas: null as { a: readonly [number, number]; b: readonly [number, number] }[] | null,
};
