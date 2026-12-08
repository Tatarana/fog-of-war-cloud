/**
 * Janela dos jogadores (a "tela da TV" local, num segundo monitor). Porte de `renderPlayer`, `pTr`,
 * `playerZoom`, `playerPan`, `bindPlayer` e do botão "Tela dos jogadores" da v1.
 *
 * Na fase 2 as telas passam a receber quadros pela sala ao vivo (docs/arquitetura-cloud.md §2.2);
 * esta janela continua útil para jogar sem rede.
 */
import type { Vista, XY } from '../../motor';
import { avisar, marcado } from './dom';
import { E, type Regiao } from './estado';
import { dimensionarCanvas, pintar, renderizar, redesenhar } from './pintura';

const HTML_JOGADORES = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Mapa — jogadores</title>
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}canvas{display:block;width:100%;height:100%;cursor:grab;touch-action:none}
#zc{position:fixed;right:14px;bottom:14px;display:flex;gap:6px;opacity:.35;transition:opacity .2s}#zc:hover{opacity:1}
#zc button{width:34px;height:34px;border-radius:50%;border:1px solid #888;background:#000a;color:#eee;font:18px Georgia,serif;cursor:pointer}
#h{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);color:#ddd;font:14px Georgia,serif;background:#000a;padding:6px 12px;border-radius:6px;transition:opacity 1s}</style>
</head><body><canvas id="c"></canvas><div id="zc"><button id="zi" title="Aproximar">+</button><button id="zo" title="Afastar">−</button><button id="zr" title="Mapa inteiro">⟲</button></div>
<div id="h">Arraste para mover · roda do mouse ou pinça para zoom · dois cliques: tela cheia</div></body></html>`;

let janela: Window | null = null;

const aberta = (): Window | null => (janela && !janela.closed ? janela : null);

/** Redesenha a janela dos jogadores (se estiver aberta e não congelada). */
export function renderizarJogadores(): void {
  const w = aberta();
  if (!w || marcado('freeze')) return;
  const c = w.document.getElementById('c') as HTMLCanvasElement | null;
  if (!c) return;
  dimensionarCanvas(c, w.innerWidth, w.innerHeight);
  pintar(c, transformacao(w.innerWidth, w.innerHeight), 1, true);
}

/** Da região visível (ou o mapa inteiro) para a janela de `w` × `h`. */
function transformacao(w: number, h: number): Vista {
  const r: Regiao = E.regiaoJogadores ?? { x: 0, y: 0, w: E.largura || 1, h: E.altura || 1 };
  const s = Math.min(w / r.w, h / r.h);
  return { s, x: (w - r.w * s) / 2 - r.x * s, y: (h - r.h * s) / 2 - r.y * s };
}

const limitarZoom = (s: number, w: number, h: number): number =>
  Math.max(Math.min(w / E.largura, h / E.altura) * 0.5, Math.min(20, s));

/** Transformação → região visível; o centro nunca sai do mapa. */
function aplicar(x: number, y: number, s: number, w: number, h: number): void {
  const r: Regiao = { x: -x / s, y: -y / s, w: w / s, h: h / s };
  const cx = Math.max(0, Math.min(E.largura, r.x + r.w / 2));
  const cy = Math.max(0, Math.min(E.altura, r.y + r.h / 2));
  r.x = cx - r.w / 2;
  r.y = cy - r.h / 2;
  E.regiaoJogadores = r;
  redesenhar();
}

function zoom(sx: number, sy: number, f: number, w: number, h: number): void {
  if (!E.mapa) return;
  const t = transformacao(w, h);
  const mx = (sx - t.x) / t.s;
  const my = (sy - t.y) / t.s;
  const s = limitarZoom(t.s * f, w, h);
  aplicar(sx - mx * s, sy - my * s, s, w, h);
}

function arrastar(dx: number, dy: number, w: number, h: number): void {
  if (!E.mapa) return;
  const t = transformacao(w, h);
  aplicar(t.x + dx, t.y + dy, t.s, w, h);
}

/** Zoom e arrasto direto na janela dos jogadores: roda do mouse, arrastar, pinça, botões e teclas. */
function ligarControles(w: Window): void {
  const d = w.document;
  const c = d.getElementById('c') as HTMLCanvasElement;
  const ponteiros = new Map<number, XY>();
  let pinca: number | null = null;
  const tamanho = (): [number, number] => [w.innerWidth, w.innerHeight];

  c.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoom(e.clientX, e.clientY, e.deltaY < 0 ? 1.15 : 1 / 1.15, ...tamanho());
    },
    { passive: false },
  );
  c.addEventListener('pointerdown', (e) => {
    try {
      c.setPointerCapture(e.pointerId);
    } catch {
      /* ponteiro já liberado */
    }
    ponteiros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ponteiros.size === 2) {
      const [a, b] = [...ponteiros.values()] as [XY, XY];
      pinca = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    }
    c.style.cursor = 'grabbing';
  });
  c.addEventListener('pointermove', (e) => {
    const antes = ponteiros.get(e.pointerId);
    if (!antes) return;
    const agora = { x: e.clientX, y: e.clientY };
    ponteiros.set(e.pointerId, agora);
    if (ponteiros.size >= 2 && pinca) {
      const [a, b] = [...ponteiros.values()] as [XY, XY];
      const nd = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      zoom((a.x + b.x) / 2, (a.y + b.y) / 2, nd / pinca, ...tamanho());
      pinca = nd;
    } else arrastar(agora.x - antes.x, agora.y - antes.y, ...tamanho());
  });
  const soltar = (e: PointerEvent): void => {
    ponteiros.delete(e.pointerId);
    if (ponteiros.size < 2) pinca = null;
    if (!ponteiros.size) c.style.cursor = 'grab';
  };
  c.addEventListener('pointerup', soltar);
  c.addEventListener('pointercancel', soltar);

  const zoomNoCentro = (f: number): void => {
    const [lw, lh] = tamanho();
    zoom(lw / 2, lh / 2, f, lw, lh);
  };
  const inteiro = (): void => {
    E.regiaoJogadores = null;
    redesenhar();
  };
  d.getElementById('zi')!.onclick = () => zoomNoCentro(1.25);
  d.getElementById('zo')!.onclick = () => zoomNoCentro(1 / 1.25);
  d.getElementById('zr')!.onclick = inteiro;
  d.addEventListener('keydown', (e) => {
    if (e.key === '+' || e.key === '=') zoomNoCentro(1.25);
    else if (e.key === '-') zoomNoCentro(1 / 1.25);
    else if (e.key === '0') inteiro();
  });
}

export function abrirJanelaJogadores(): void {
  const atual = aberta();
  if (atual) {
    atual.focus();
    return;
  }
  const w = window.open('', 'nevoaJogadores', 'width=1100,height=700');
  if (!w) {
    alert('O navegador bloqueou a nova janela. Permita pop-ups para esta página e tente de novo.');
    return;
  }
  janela = w;
  w.document.open();
  w.document.write(HTML_JOGADORES);
  w.document.close();
  w.addEventListener('resize', renderizarJogadores);
  w.document.addEventListener('dblclick', () => {
    const d = w.document;
    if (d.fullscreenElement) void d.exitFullscreen();
    else void d.documentElement.requestFullscreen();
  });
  ligarControles(w);
  w.setTimeout(() => {
    const h = w.document.getElementById('h');
    if (h) h.style.opacity = '0';
  }, 5000);
  renderizarJogadores();
  avisar(
    'Arraste a janela dos jogadores para o outro monitor e dê dois cliques nela para tela cheia. Nela dá para arrastar e dar zoom.',
  );
}

export function fecharJanelaJogadores(): void {
  aberta()?.close();
}

/** "Enquadrar": os jogadores passam a ver só a região que está na tela do mestre. */
export function enquadrar(larguraTela: number, alturaTela: number): void {
  if (!E.mapa) return;
  const v = E.vista;
  E.regiaoJogadores = { x: -v.x / v.s, y: -v.y / v.s, w: larguraTela / v.s, h: alturaTela / v.s };
  avisar('Os jogadores agora veem a região dentro da moldura azul.');
  redesenhar();
}

export function mapaInteiroParaJogadores(): void {
  E.regiaoJogadores = null;
  redesenhar();
  renderizar();
}
