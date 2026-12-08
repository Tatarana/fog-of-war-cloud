/**
 * Desenho do mapa: a tela do mestre (com a sobreposição de paredes, luzes, notas e ferramentas) e a dos jogadores.
 * Porte de `paint`, `drawCrit`, `drawPinIcon`, `drawTokens` e `render` da v1.
 */
import {
  celula,
  escondidaDosJogadores,
  escuridaoAtiva,
  infravisaoVe,
  paraTela,
  pesEmPx,
  raioDaCriatura,
  raioDaTocha,
  type Cena,
  type Pin,
  type TipoPin,
  type Vista,
  type XY,
} from '../../motor';
import { $, iniciais, lista, marcado, numero } from './dom';
import {
  CAMADAS,
  CORES_JOGADORES,
  E,
  I,
  amostras,
  cena,
  raioJogador,
  recomporCobertura,
  recomporEscuridao,
  sujar,
  type CriaturaViva,
} from './estado';
import { renderizarJogadores } from './janela-jogadores';
import { conferirPinsEmBreve } from './paineis/notas';
import { agendarFrame } from './transmissao';

export const ICONE_PIN: Record<TipoPin, string> = {
  room: '📜',
  trap: '⚠️',
  loot: '💰',
  secret: '🔍',
};
export const COR_PIN: Record<TipoPin, string> = {
  room: '#c39a3c',
  trap: '#d9534a',
  loot: '#d8b43a',
  secret: '#5fb3d6',
};
export const NOME_PIN: Record<TipoPin, string> = {
  room: 'Sala',
  trap: 'Armadilha',
  loot: 'Tesouro',
  secret: 'Segredo',
};

const VOLTA = 2 * Math.PI;
const escalaDoCanvas = new WeakMap<HTMLCanvasElement, number>();

/** Ajusta o canvas ao tamanho em CSS × devicePixelRatio. */
export function dimensionarCanvas(c: HTMLCanvasElement, w: number, h: number): void {
  const dpr = window.devicePixelRatio || 1;
  const W = Math.round(w * dpr);
  const H = Math.round(h * dpr);
  escalaDoCanvas.set(c, dpr);
  if (c.width !== W || c.height !== H) {
    c.width = W;
    c.height = H;
  }
}

function desenharCriatura(
  ctx: CanvasRenderingContext2D,
  t: CriaturaViva,
  r: number,
  fantasma: boolean,
): void {
  const npc = t.kind === 'npc';
  ctx.save();
  ctx.globalAlpha = fantasma ? 0.5 : 1;
  ctx.beginPath();
  ctx.arc(t.x, t.y, r, 0, VOLTA);
  ctx.clip();
  if (t.img) {
    const w = t.img.width;
    const h = t.img.height;
    const q = Math.min(w, h);
    ctx.drawImage(t.img, (w - q) / 2, (h - q) / 2, q, q, t.x - r, t.y - r, 2 * r, 2 * r);
  } else {
    ctx.fillStyle = npc ? '#4d5f9e' : '#9c3329';
    ctx.fillRect(t.x - r, t.y - r, 2 * r, 2 * r);
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.round(r * 0.95)}px Georgia`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(iniciais(t.name), t.x, t.y);
  }
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.arc(t.x, t.y, r, 0, VOLTA);
  ctx.lineWidth = Math.max(2, r * 0.12);
  ctx.strokeStyle = npc ? '#8fa4f0' : '#e05a4e';
  if (fantasma) ctx.setLineDash([r * 0.35, r * 0.25]);
  ctx.stroke();
  ctx.restore();
}

export function desenharPin(
  ctx: CanvasRenderingContext2D,
  p: Pin,
  r: number,
  mestre: boolean,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, VOLTA);
  ctx.fillStyle =
    mestre && p.fired ? '#3a3a3a' : mestre && p.kind === 'room' ? '#4a3a16' : '#2a1f12';
  ctx.globalAlpha = 0.92;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.lineWidth = Math.max(2, r * 0.16);
  ctx.strokeStyle = mestre && p.shown ? '#7fd67f' : COR_PIN[p.kind];
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (mestre && p.kind === 'room' && p.n) {
    ctx.font = `bold ${Math.round(r)}px Georgia`;
    ctx.fillText(String(p.n).slice(0, 3), p.x, p.y);
  } else {
    ctx.font = `${Math.round(r * 1.15)}px serif`;
    ctx.fillText(ICONE_PIN[p.kind] || '📍', p.x, p.y + r * 0.05);
  }
  if (mestre && p.fired) {
    ctx.font = `bold ${Math.round(r * 0.9)}px serif`;
    ctx.fillStyle = '#7fd67f';
    ctx.fillText('✓', p.x + r * 0.8, p.y - r * 0.8);
  }
  ctx.restore();
}

function desenharJogadores(ctx: CanvasRenderingContext2D): void {
  const r = raioJogador();
  E.jogadores.forEach((t, i) => {
    if (!t) return;
    ctx.save();
    ctx.beginPath();
    ctx.arc(t.x, t.y, r, 0, VOLTA);
    ctx.clip();
    const w = t.img.width;
    const h = t.img.height;
    const q = Math.min(w, h);
    ctx.drawImage(t.img, (w - q) / 2, (h - q) / 2, q, q, t.x - r, t.y - r, 2 * r, 2 * r);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(t.x, t.y, r, 0, VOLTA);
    ctx.lineWidth = Math.max(2, r * 0.12);
    ctx.strokeStyle = CORES_JOGADORES[i]!;
    ctx.stroke();
  });
}

/**
 * Desenha o mapa no canvas. `jogadores` = a visão dos jogadores (criaturas e pins só onde a névoa abriu,
 * escuridão total); senão, a visão do mestre (névoa translúcida com opacidade `alfa`).
 */
export function pintar(c: HTMLCanvasElement, v: Vista, alfa: number, jogadores: boolean): void {
  const ctx = c.getContext('2d');
  if (!ctx) return;
  const d = escalaDoCanvas.get(c) ?? 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  if (!E.mapa) return;
  const cn = cena();
  const escuro = escuridaoAtiva(cn);
  if (E.coberturaSuja) recomporCobertura();
  if (E.escuridaoSuja && escuro) recomporEscuridao();
  ctx.setTransform(d * v.s, 0, 0, d * v.s, d * v.x, d * v.y);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(E.mapa, 0, 0);
  if (jogadores) {
    // Sob a névoa: só aparecem onde ela está aberta.
    for (const t of E.criaturas) desenharCriatura(ctx, t, raioDaCriatura(cn, t), false);
    for (const p of E.pins)
      if (p.kind !== 'room' && p.shown) desenharPin(ctx, p, Math.max(8, celula(cn) * 0.38), false);
  }
  ctx.globalAlpha = alfa;
  ctx.drawImage(CAMADAS.cobertura.canvas, 0, 0, E.largura, E.altura);
  ctx.globalAlpha = 1;
  if (escuro) {
    ctx.globalAlpha = jogadores ? 1 : 0.4; // jogadores: só o que as luzes iluminam
    ctx.drawImage(CAMADAS.escuridao.canvas, 0, 0, E.largura, E.altura);
    ctx.globalAlpha = 1;
  }
  if (jogadores) {
    // "Sempre visível" e criaturas vistas por infravisão ficam por cima.
    for (const t of E.criaturas)
      if (t.show || infravisaoVe(cn, t, amostras))
        desenharCriatura(ctx, t, raioDaCriatura(cn, t), false);
  } else {
    // Mestre: sempre vê; tracejado = ainda escondida dos jogadores.
    for (const t of E.criaturas)
      desenharCriatura(ctx, t, raioDaCriatura(cn, t), escondidaDosJogadores(cn, t, amostras));
  }
  desenharJogadores(ctx);
}

/* ---------- tela do mestre ---------- */

let quadro = 0;
const palco = (): HTMLElement => $('stage');
const canvasMestre = (): HTMLCanvasElement => $<HTMLCanvasElement>('dm');

/** Pede um novo quadro da tela do mestre (no máximo um por frame). */
export function renderizar(): void {
  if (quadro) return;
  quadro = requestAnimationFrame(() => {
    quadro = 0;
    desenharMestre();
  });
}

/** Algo mudou na cena: recompõe as camadas e redesenha as duas telas. */
export function redesenhar(): void {
  sujar();
  renderizar();
  renderizarJogadores();
  conferirPinsEmBreve();
  agendarFrame();
}

const tela = (v: Vista, m: XY): XY => paraTela(v, m);

function desenharMestre(): void {
  const dm = canvasMestre();
  const st = palco();
  dimensionarCanvas(dm, st.clientWidth, st.clientHeight);
  const comoJogadores = marcado('asPlayers');
  pintar(dm, E.vista, comoJogadores ? 1 : 0.55, comoJogadores);
  if (!E.mapa) return;

  const ctx = dm.getContext('2d')!;
  const d = escalaDoCanvas.get(dm) ?? 1;
  const v = E.vista;
  const cn = cena();
  const cel = celula(cn);
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.lineWidth = 2;

  if (E.regiaoJogadores) {
    // Moldura do que os jogadores veem.
    const r = E.regiaoJogadores;
    ctx.strokeStyle = '#6cc4d8';
    ctx.setLineDash([8, 5]);
    ctx.strokeRect(v.x + r.x * v.s, v.y + r.y * v.s, r.w * v.s, r.h * v.s);
    ctx.setLineDash([]);
  }
  if (E.gridPx && marcado('showGrid')) desenharGrid(ctx, st);
  if (I.inicioGrid && I.sobre && E.ferramenta === 'grid') {
    const a = tela(v, I.inicioGrid);
    const h = I.sobre;
    const lado = Math.max(Math.abs(h.x - a.x), Math.abs(h.y - a.y));
    ctx.strokeStyle = '#ffe27a';
    ctx.lineWidth = 2;
    ctx.strokeRect(h.x >= a.x ? a.x : a.x - lado, h.y >= a.y ? a.y : a.y - lado, lado, lado);
  }
  if (I.sugeridas) {
    ctx.strokeStyle = '#ff4fd8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const g of I.sugeridas) {
      const a = tela(v, { x: g.a[0], y: g.a[1] });
      const b = tela(v, { x: g.b[0], y: g.b[1] });
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
  }
  if (marcado('showWalls')) {
    desenharParedes(ctx, v);
    desenharObjetosELuzes(ctx, v, cel);
  }
  if (marcado('showPins')) desenharPins(ctx, v, cn);
  if (I.inicioObjeto && I.sobre && E.ferramenta === 'obj') {
    const a = tela(v, I.inicioObjeto);
    const h = I.sobre;
    ctx.save();
    ctx.strokeStyle = '#c58bff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (lista('objShape').value === 'rect') ctx.rect(a.x, a.y, h.x - a.x, h.y - a.y);
    else ctx.arc(a.x, a.y, Math.hypot(h.x - a.x, h.y - a.y), 0, VOLTA);
    ctx.stroke();
    ctx.restore();
  }
  if (E.grupo.on) {
    const c = tela(v, E.grupo);
    const R = cel * E.grupo.rs * v.s;
    ctx.save();
    ctx.beginPath();
    ctx.arc(c.x, c.y, R, 0, VOLTA);
    ctx.fillStyle = 'rgba(120,190,255,.10)';
    ctx.fill();
    ctx.setLineDash([10, 6]);
    ctx.strokeStyle = '#7cc4ff';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }
  if (escuridaoAtiva(cn)) {
    // Anel do alcance de cada tocha (só o mestre vê).
    const R = raioDaTocha(cn) * v.s;
    ctx.save();
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = 'rgba(255,160,60,.75)';
    ctx.lineWidth = 1.5;
    for (const t of tochas()) {
      const c = tela(v, t);
      ctx.beginPath();
      ctx.arc(c.x, c.y, R, 0, VOLTA);
      ctx.stroke();
    }
    ctx.restore();
  }
  const rj = raioJogador();
  for (const [t, r] of [
    ...E.jogadores.filter((t) => !!t).map((t) => [t, rj] as const),
    ...E.criaturas.map((t) => [t, raioDaCriatura(cn, t)] as const),
  ]) {
    if (!t.torch) continue;
    const c = tela(v, t);
    ctx.font = '14px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText('🔥', c.x + r * v.s * 0.8, c.y - r * v.s * 0.8);
  }
  if (I.inicioSegmento && I.sobre && (E.ferramenta === 'wall' || E.ferramenta === 'door')) {
    const a = tela(v, I.inicioSegmento);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(I.sobre.x, I.sobre.y);
    ctx.strokeStyle = E.ferramenta === 'door' ? '#f0a04b' : '#4fd0e0';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (I.sobre && E.ferramenta !== 'pan') {
    ctx.strokeStyle = E.revelar ? '#f5e6a8' : '#ff8a7a';
    if (E.ferramenta === 'brush') {
      ctx.beginPath();
      ctx.arc(I.sobre.x, I.sobre.y, numero('size') / 2, 0, VOLTA);
      ctx.stroke();
    } else if (I.inicioRetangulo) {
      const a = tela(v, I.inicioRetangulo);
      ctx.strokeRect(a.x, a.y, I.sobre.x - a.x, I.sobre.y - a.y);
    }
  }
}

const tochas = (): XY[] => [
  ...E.jogadores.filter((t) => !!t?.torch).map((t) => t!),
  ...E.criaturas.filter((t) => t.torch),
];

function desenharGrid(ctx: CanvasRenderingContext2D, st: HTMLElement): void {
  const v = E.vista;
  const gs = E.gridPx * v.s;
  if (gs < 6) return;
  const cw = st.clientWidth;
  const ch = st.clientHeight;
  ctx.strokeStyle = 'rgba(255,255,255,.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = (((v.x + E.gridOx * v.s) % gs) + gs) % gs; x <= cw; x += gs) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, ch);
  }
  for (let y = (((v.y + E.gridOy * v.s) % gs) + gs) % gs; y <= ch; y += gs) {
    ctx.moveTo(0, y);
    ctx.lineTo(cw, y);
  }
  ctx.stroke();
}

function desenharParedes(ctx: CanvasRenderingContext2D, v: Vista): void {
  ctx.lineCap = 'round';
  for (const w of E.paredes) {
    const a = tela(v, { x: w.a[0], y: w.a[1] });
    const b = tela(v, { x: w.b[0], y: w.b[1] });
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = w.door ? (w.open ? '#7fd67f' : '#f0a04b') : '#4fd0e0';
    ctx.lineWidth = w.door ? 4 : 3;
    ctx.setLineDash(w.door && w.open ? [6, 5] : []);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const w of E.paredes) {
    // Símbolo clicável no meio de cada porta.
    if (!w.door) continue;
    const a = tela(v, { x: w.a[0], y: w.a[1] });
    const b = tela(v, { x: w.b[0], y: w.b[1] });
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    ctx.beginPath();
    ctx.arc(mx, my, 11, 0, VOLTA);
    ctx.fillStyle = w.open ? '#2f7d3a' : '#c9791f';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    if (w.open) {
      ctx.moveTo(mx - 4, my + 5);
      ctx.lineTo(mx + 4, my - 5);
    } else ctx.rect(mx - 4, my - 5, 8, 10);
    ctx.stroke();
  }
}

function desenharObjetosELuzes(ctx: CanvasRenderingContext2D, v: Vista, cel: number): void {
  ctx.save();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#c58bff';
  ctx.fillStyle = 'rgba(197,139,255,.18)';
  for (const o of E.objetos) {
    ctx.beginPath();
    if (o.k === 'c') {
      const c = tela(v, o);
      ctx.arc(c.x, c.y, o.r * v.s, 0, VOLTA);
    } else {
      const a = tela(v, { x: o.x1, y: o.y1 });
      ctx.rect(a.x, a.y, (o.x2 - o.x1) * v.s, (o.y2 - o.y1) * v.s);
    }
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
  for (const l of E.luzes) {
    const c = tela(v, l);
    ctx.save();
    if (l.on) {
      ctx.setLineDash([3, 6]);
      ctx.strokeStyle = 'rgba(255,226,122,.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(c.x, c.y, ((cel * l.ft) / 5) * v.s, 0, VOLTA);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.beginPath();
    ctx.arc(c.x, c.y, 9, 0, VOLTA);
    ctx.fillStyle = l.on ? '#ffd24d' : '#777';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
}

function desenharPins(ctx: CanvasRenderingContext2D, v: Vista, cn: Cena): void {
  for (const p of E.pins) {
    const c = tela(v, p);
    const r = 13;
    if (
      p.kind !== 'room' &&
      (p.near ?? 0) > 0 &&
      (p === E.pinSelecionado || E.ferramenta === 'pin')
    ) {
      ctx.save();
      ctx.setLineDash([4, 6]);
      ctx.strokeStyle = COR_PIN[p.kind];
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(c.x, c.y, pesEmPx(cn, p.near ?? 0) * v.s, 0, VOLTA);
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(c.x - p.x, c.y - p.y);
    desenharPin(ctx, p, r, true);
    ctx.restore();
    if (p === E.pinSelecionado) {
      ctx.save();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(c.x, c.y, r + 5, 0, VOLTA);
      ctx.stroke();
      ctx.restore();
    }
  }
}

/* ---------- vista (zoom e arrasto) ---------- */

export function ajustarVista(): void {
  const st = palco();
  if (!E.mapa) return;
  const cw = st.clientWidth;
  const ch = st.clientHeight;
  E.escalaAjuste = Math.min(cw / E.largura, ch / E.altura) * 0.97;
  const s = E.escalaAjuste;
  E.vista = { s, x: (cw - E.largura * s) / 2, y: (ch - E.altura * s) / 2 };
  renderizar();
}

export function zoomEm(p: XY, f: number): void {
  const v = E.vista;
  const ns = Math.max(E.escalaAjuste * 0.2, Math.min(20, v.s * f));
  const k = ns / v.s;
  v.x = p.x - (p.x - v.x) * k;
  v.y = p.y - (p.y - v.y) * k;
  v.s = ns;
  renderizar();
}

/** Centraliza a tela do mestre no ponto do mapa. */
export function centralizarEm(m: XY): void {
  const st = palco();
  E.vista.x = st.clientWidth / 2 - m.x * E.vista.s;
  E.vista.y = st.clientHeight / 2 - m.y * E.vista.s;
  renderizar();
}

export const centroDaTela = (): XY => ({ x: palco().clientWidth / 2, y: palco().clientHeight / 2 });
