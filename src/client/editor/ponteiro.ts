/**
 * Ponteiro na tela do mestre: pincel, retângulo, paredes e portas, objetos, luzes, notas, grid, tokens,
 * círculo do grupo, arrastar e pinça. Porte dos tratadores `pointerdown`/`pointermove`/`endPtr`, `stepToken`,
 * `cancelStroke` e `toggleDoor` da v1.
 */
import {
  carimbar,
  coisaMaisProxima,
  encaixar,
  iconeDePortaEm,
  marcarTrajetoNaMemoria,
  paraMapa,
  paredeMaisProxima,
  pinsNoTrajeto,
  pontoEm,
  pontoVisivel,
  retangulo,
  tokenEm,
  type TipoPin,
  type XY,
} from '../../motor';
import { $, avisar, entrada, lista, marcado, novoId, numero } from './dom';
import {
  CAMADAS,
  E,
  I,
  amostras,
  camada,
  celulaAtual,
  cena,
  opcoes,
  tamanhoJogadores,
  type CriaturaViva,
  type TokenJogador,
} from './estado';
import {
  descartarTracoDeNevoa,
  descartarUltimo,
  desfazerUltimo,
  guardarNevoa,
  guardarVetor,
  atualizarDesfazer,
} from './desfazer';
import { salvarEmBreve } from './mapas';
import { renderizarLuzes } from './paineis/luzes';
import { abrirNotas, mostrarAvisoPin, proximoNumeroDeSala, renderizarPins } from './paineis/notas';
import { redesenhar, renderizar, zoomEm } from './pintura';

const canvas = (): HTMLCanvasElement => $<HTMLCanvasElement>('dm');

const ponteiros = new Map<number, XY>();
let pinca: { d: number; s: number; m: XY; vx: number; vy: number } | null = null;
let arrastandoVista: { x: number; y: number; vx: number; vy: number } | null = null;
let pintando = false;
let ultimo: XY | null = null;
let espaco = false;
let pontoInicialSegmento: XY | null = null;

let arrastandoToken: {
  t: TokenJogador | CriaturaViva;
  jogador: boolean;
  dx: number;
  dy: number;
} | null = null;
let arrastandoGrupo: {
  dx: number;
  dy: number;
  membros: { t: TokenJogador | CriaturaViva; jogador: boolean }[];
} | null = null;
let arrastandoLuz: { i: number; moveu: boolean; p0: XY } | null = null;
let arrastandoPin: { i: number; moveu: boolean; p0: XY } | null = null;

const posicao = (e: PointerEvent | WheelEvent): XY => {
  const r = canvas().getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};
const distancia = (a: XY, b: XY): number => Math.hypot(a.x - b.x, a.y - b.y);
const meio = (a: XY, b: XY): XY => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const raioDoPincel = (): number => numero('size') / 2 / E.vista.s;
const limitarAoMapa = (x: number, y: number): XY => ({
  x: Math.max(0, Math.min(E.largura, x)),
  y: Math.max(0, Math.min(E.altura, y)),
});

/** Move um token. Para jogadores, o trajeto entra na memória e dispara armadilhas no caminho. */
function moverToken(t: TokenJogador | CriaturaViva, para: XY, jogador: boolean): void {
  if (jogador) {
    const cn = cena();
    if (marcarTrajetoNaMemoria(camada(CAMADAS.memoria), E.K, cn, opcoes(), t, para))
      E.memoriaMudou = true;
    const disparados = pinsNoTrajeto(cn, t, para);
    for (const q of disparados) {
      q.fired = true;
      mostrarAvisoPin(q);
    }
    if (disparados.length) {
      renderizarPins();
      salvarEmBreve();
    }
  }
  t.x = para.x;
  t.y = para.y;
}

export function alternarPorta(i: number): void {
  const w = E.paredes[i];
  if (!w) return;
  guardarVetor();
  w.open = !w.open;
  redesenhar();
  salvarEmBreve();
}

/** Revelar tudo ou cobrir tudo (cobrir também apaga a memória). */
export function preencherTudo(revelar: boolean): void {
  if (!E.mapa) return;
  guardarNevoa();
  const { nevoa, memoria } = CAMADAS;
  nevoa.ctx.globalCompositeOperation = 'source-over';
  if (revelar) nevoa.ctx.clearRect(0, 0, nevoa.canvas.width, nevoa.canvas.height);
  else {
    nevoa.ctx.fillStyle = '#000';
    nevoa.ctx.fillRect(0, 0, nevoa.canvas.width, nevoa.canvas.height);
    memoria.ctx.clearRect(0, 0, memoria.canvas.width, memoria.canvas.height);
  }
  E.nevoaMudou = true;
  E.memoriaMudou = true;
  redesenhar();
  salvarEmBreve();
}

function cancelarTraco(): void {
  if (pintando) {
    pintando = false;
    descartarTracoDeNevoa();
  }
  if (I.inicioRetangulo) {
    I.inicioRetangulo = null;
    descartarUltimo();
  }
  arrastandoToken = null;
  I.inicioSegmento = null;
  I.inicioGrid = null;
  arrastandoGrupo = null;
  I.inicioObjeto = null;
  arrastandoLuz = null;
  arrastandoPin = null;
  atualizarDesfazer();
  redesenhar();
}

function aoPressionar(e: PointerEvent): void {
  if (!E.mapa) return;
  try {
    canvas().setPointerCapture(e.pointerId);
  } catch {
    /* ponteiro já liberado */
  }
  // Texto selecionado na página faz o navegador iniciar um arrastar nativo e cancelar o ponteiro.
  if (e.pointerType === 'mouse') getSelection()?.removeAllRanges();
  const p = posicao(e);
  ponteiros.set(e.pointerId, p);
  if (ponteiros.size === 2) {
    cancelarTraco();
    const [a, b] = [...ponteiros.values()] as [XY, XY];
    pinca = { d: distancia(a, b), s: E.vista.s, m: meio(a, b), vx: E.vista.x, vy: E.vista.y };
    arrastandoVista = null;
    return;
  }
  if (E.ferramenta === 'pan' || espaco || e.button === 1 || e.button === 2) {
    arrastandoVista = { x: p.x, y: p.y, vx: E.vista.x, vy: E.vista.y };
    return;
  }
  const m = paraMapa(E.vista, p);
  const cn = cena();
  const alvo = tokenEm(cn, tamanhoJogadores(), m);
  if (alvo) {
    const t = alvo.jogador ? E.jogadores[alvo.i]! : E.criaturas[alvo.i]!;
    arrastandoToken = { t, jogador: alvo.jogador, dx: t.x - m.x, dy: t.y - m.y };
    redesenhar();
    return;
  }
  if (E.ferramenta !== 'erase' && marcado('showWalls')) {
    // Símbolo da porta: um clique abre ou fecha.
    const i = iconeDePortaEm(E.vista, E.paredes, p);
    if (i >= 0) {
      alternarPorta(i);
      return;
    }
  }
  const R = celulaAtual() * E.grupo.rs;
  if (E.grupo.on && Math.hypot(m.x - E.grupo.x, m.y - E.grupo.y) <= R) {
    const dentro = (t: { x: number; y: number }): boolean =>
      Math.hypot(t.x - E.grupo.x, t.y - E.grupo.y) <= R;
    arrastandoGrupo = {
      dx: E.grupo.x - m.x,
      dy: E.grupo.y - m.y,
      membros: [
        ...E.jogadores
          .filter((t): t is TokenJogador => !!t && dentro(t))
          .map((t) => ({ t, jogador: true })),
        ...E.criaturas.filter(dentro).map((t) => ({ t, jogador: false })),
      ],
    };
    redesenhar();
    return;
  }
  switch (E.ferramenta) {
    case 'erase':
      apagarPerto(p);
      return;
    case 'obj':
      I.inicioObjeto = m;
      return;
    case 'pin':
      pressionarNota(p, m);
      return;
    case 'light': {
      const i = pontoEm(E.vista, E.luzes, p, 14);
      if (i >= 0) {
        arrastandoLuz = { i, moveu: false, p0: p };
        return;
      }
      guardarVetor();
      E.luzes.push({
        id: novoId(),
        x: m.x,
        y: m.y,
        ft: Math.max(5, parseFloat(entrada('lightFt').value) || 20),
        on: true,
      });
      renderizarLuzes();
      redesenhar();
      salvarEmBreve();
      return;
    }
    case 'grid':
      I.inicioGrid = m;
      return;
    case 'wall':
    case 'door':
      I.inicioSegmento = encaixar(E.vista, E.paredes, m);
      pontoInicialSegmento = p;
      return;
    default:
      guardarNevoa();
      if (E.ferramenta === 'brush') {
        pintando = true;
        ultimo = m;
        carimbar(camada(CAMADAS.nevoa), E.K, m.x, m.y, raioDoPincel(), E.revelar);
        E.nevoaMudou = true;
        redesenhar();
      } else I.inicioRetangulo = m;
  }
}

function apagarPerto(p: XY): void {
  const alvo = coisaMaisProxima(E.vista, cena(), p, marcado('showPins'));
  if (!alvo) return;
  guardarVetor();
  if (alvo.tipo === 'parede') E.paredes.splice(alvo.i, 1);
  else if (alvo.tipo === 'objeto') E.objetos.splice(alvo.i, 1);
  else if (alvo.tipo === 'pin') {
    if (E.pinSelecionado === E.pins[alvo.i]) E.pinSelecionado = null;
    E.pins.splice(alvo.i, 1);
    renderizarPins();
  } else {
    E.luzes.splice(alvo.i, 1);
    renderizarLuzes();
  }
  redesenhar();
  salvarEmBreve();
}

function pressionarNota(p: XY, m: XY): void {
  const i = pontoEm(E.vista, E.pins, p, 15);
  if (i >= 0) {
    arrastandoPin = { i, moveu: false, p0: p };
    return;
  }
  guardarVetor();
  const kind = lista('pinKind').value as TipoPin;
  const nova = {
    id: novoId(),
    x: m.x,
    y: m.y,
    kind,
    n: proximoNumeroDeSala(),
    title: '',
    text: '',
    notes: '',
    near: kind === 'room' ? 0 : 10,
    shown: false,
    fired: false,
  };
  // Você acabou de escrever: não precisa de aviso.
  if (nova.kind === 'room' && pontoVisivel(cena(), nova, amostras)) nova.fired = true;
  E.pins.push(nova);
  E.pinSelecionado = nova;
  abrirNotas(true);
  redesenhar();
  salvarEmBreve();
}

function aoMover(e: PointerEvent): void {
  const p = posicao(e);
  I.sobre = e.pointerType === 'touch' ? null : p;
  const dm = canvas();
  if (!arrastandoToken && !arrastandoGrupo && !arrastandoVista && e.pointerType !== 'touch') {
    const sobrePorta =
      !!E.mapa &&
      E.ferramenta !== 'erase' &&
      E.ferramenta !== 'pan' &&
      marcado('showWalls') &&
      iconeDePortaEm(E.vista, E.paredes, p) >= 0;
    dm.style.cursor = sobrePorta ? 'pointer' : E.ferramenta === 'pan' ? 'grab' : 'crosshair';
  }
  if (ponteiros.has(e.pointerId)) ponteiros.set(e.pointerId, p);

  if (pinca && ponteiros.size >= 2) {
    const [a, b] = [...ponteiros.values()] as [XY, XY];
    const c = meio(a, b);
    const ns = Math.max(E.escalaAjuste * 0.2, Math.min(20, (pinca.s * distancia(a, b)) / pinca.d));
    const mx = (pinca.m.x - pinca.vx) / pinca.s;
    const my = (pinca.m.y - pinca.vy) / pinca.s;
    E.vista = { s: ns, x: c.x - mx * ns, y: c.y - my * ns };
    renderizar();
  } else if (arrastandoVista) {
    E.vista.x = arrastandoVista.vx + p.x - arrastandoVista.x;
    E.vista.y = arrastandoVista.vy + p.y - arrastandoVista.y;
    renderizar();
  } else if (arrastandoToken) {
    const m = paraMapa(E.vista, p);
    const a = arrastandoToken;
    moverToken(a.t, limitarAoMapa(m.x + a.dx, m.y + a.dy), a.jogador);
    redesenhar();
  } else if (arrastandoPin) {
    const P = E.pins[arrastandoPin.i];
    if (P) {
      if (distancia(p, arrastandoPin.p0) > 4) arrastandoPin.moveu = true;
      if (arrastandoPin.moveu) {
        Object.assign(P, paraMapa(E.vista, p));
        redesenhar();
      }
    }
  } else if (arrastandoLuz) {
    const L = E.luzes[arrastandoLuz.i];
    if (L) {
      if (distancia(p, arrastandoLuz.p0) > 4) arrastandoLuz.moveu = true;
      if (arrastandoLuz.moveu) {
        Object.assign(L, paraMapa(E.vista, p));
        redesenhar();
      }
    }
  } else if (arrastandoGrupo) {
    const m = paraMapa(E.vista, p);
    const nx = m.x + arrastandoGrupo.dx;
    const ny = m.y + arrastandoGrupo.dy;
    const ddx = nx - E.grupo.x;
    const ddy = ny - E.grupo.y;
    for (const o of arrastandoGrupo.membros)
      moverToken(o.t, limitarAoMapa(o.t.x + ddx, o.t.y + ddy), o.jogador);
    E.grupo.x = nx;
    E.grupo.y = ny;
    redesenhar();
  } else if (pintando && ultimo) {
    const m = paraMapa(E.vista, p);
    const r = raioDoPincel();
    const dx = m.x - ultimo.x;
    const dy = m.y - ultimo.y;
    const d = Math.hypot(dx, dy);
    const passo = Math.max(1, r * 0.25);
    const nevoa = camada(CAMADAS.nevoa);
    for (let t = passo; t < d; t += passo)
      carimbar(nevoa, E.K, ultimo.x + (dx * t) / d, ultimo.y + (dy * t) / d, r, E.revelar);
    carimbar(nevoa, E.K, m.x, m.y, r, E.revelar);
    E.nevoaMudou = true;
    ultimo = m;
    redesenhar();
  } else renderizar();
}

function aoSoltar(e: PointerEvent): void {
  // pointercancel (gesto do sistema, arrastar nativo) chega com coordenadas 0,0: nada que
  // dependa do ponto final é aplicado; usa-se a última posição conhecida só para encerrar.
  const cancelado = e.type === 'pointercancel';
  const p = cancelado ? (ponteiros.get(e.pointerId) ?? posicao(e)) : posicao(e);
  ponteiros.delete(e.pointerId);
  if (ponteiros.size < 2) pinca = null;
  if (arrastandoVista && ponteiros.size === 0) arrastandoVista = null;
  if (arrastandoToken) {
    arrastandoToken = null;
    salvarEmBreve();
  }
  if (arrastandoGrupo) {
    arrastandoGrupo = null;
    salvarEmBreve();
  }
  if (arrastandoPin) {
    const P = E.pins[arrastandoPin.i];
    if (P) {
      if (cancelado) {
        /* nem abre a nota nem rearma */
      } else if (!arrastandoPin.moveu) {
        E.pinSelecionado = P;
        abrirNotas(true);
      } else if (P.kind !== 'room') P.fired = false;
      renderizarPins();
    }
    arrastandoPin = null;
    renderizar();
    salvarEmBreve();
  }
  if (arrastandoLuz) {
    const L = E.luzes[arrastandoLuz.i];
    if (L && !arrastandoLuz.moveu && !cancelado) {
      guardarVetor();
      L.on = !L.on;
      renderizarLuzes();
      redesenhar();
    }
    arrastandoLuz = null;
    salvarEmBreve();
  }
  if (I.inicioObjeto) {
    const m = paraMapa(E.vista, p);
    const a = I.inicioObjeto;
    const tam = Math.hypot(m.x - a.x, m.y - a.y);
    if (!cancelado && tam * E.vista.s > 8) {
      guardarVetor();
      E.objetos.push(
        lista('objShape').value === 'rect'
          ? {
              id: novoId(),
              k: 'r',
              x1: Math.min(a.x, m.x),
              y1: Math.min(a.y, m.y),
              x2: Math.max(a.x, m.x),
              y2: Math.max(a.y, m.y),
            }
          : { id: novoId(), k: 'c', x: a.x, y: a.y, r: tam },
      );
    }
    I.inicioObjeto = null;
    redesenhar();
    salvarEmBreve();
  }
  if (pintando) {
    pintando = false;
    salvarEmBreve();
  }
  if (I.inicioRetangulo) {
    if (!cancelado) {
      retangulo(camada(CAMADAS.nevoa), E.K, I.inicioRetangulo, paraMapa(E.vista, p), E.revelar);
      E.nevoaMudou = true;
      salvarEmBreve();
    }
    I.inicioRetangulo = null;
    redesenhar();
  }
  if (I.inicioSegmento && pontoInicialSegmento) {
    const m = encaixar(E.vista, E.paredes, paraMapa(E.vista, p));
    if (cancelado) {
      /* descarta a parede ou porta em andamento */
    } else if (distancia(p, pontoInicialSegmento) > 8) {
      guardarVetor();
      E.paredes.push({
        a: [I.inicioSegmento.x, I.inicioSegmento.y],
        b: [m.x, m.y],
        door: E.ferramenta === 'door',
        open: false,
      });
    } else if (E.ferramenta === 'door') {
      const i = paredeMaisProxima(E.vista, E.paredes, p, true);
      if (i >= 0) {
        guardarVetor();
        E.paredes[i]!.open = !E.paredes[i]!.open;
      }
    }
    I.inicioSegmento = null;
    pontoInicialSegmento = null;
    redesenhar();
    salvarEmBreve();
  }
  if (I.inicioGrid) {
    const m = paraMapa(E.vista, p);
    const lado = Math.max(Math.abs(m.x - I.inicioGrid.x), Math.abs(m.y - I.inicioGrid.y));
    if (!cancelado && lado * E.vista.s > 8) {
      E.gridPx = Math.round(lado * 10) / 10;
      E.gridOx = Math.min(I.inicioGrid.x, m.x) % E.gridPx;
      E.gridOy = Math.min(I.inicioGrid.y, m.y) % E.gridPx;
      entrada('gridPx').value = String(E.gridPx);
      avisar(
        `Grid definido: 1 quadrado = ${E.gridPx} px. Os tokens agora têm o tamanho de um quadrado.`,
      );
      salvarEmBreve();
    }
    I.inicioGrid = null;
    redesenhar();
  }
}

export function ligarPonteiro(): void {
  const dm = canvas();
  dm.addEventListener('pointerdown', aoPressionar);
  dm.addEventListener('pointermove', aoMover);
  dm.addEventListener('pointerup', aoSoltar);
  dm.addEventListener('pointercancel', aoSoltar);
  dm.addEventListener('pointerleave', () => {
    I.sobre = null;
    renderizar();
  });
  dm.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (E.mapa) zoomEm(posicao(e), e.deltaY < 0 ? 1.15 : 1 / 1.15);
    },
    { passive: false },
  );
  dm.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('keydown', (e) => {
    const alvo = e.target as HTMLElement;
    if (
      alvo.tagName === 'TEXTAREA' ||
      (alvo.tagName === 'INPUT' && (alvo as HTMLInputElement).type !== 'range')
    )
      return;
    if (e.code === 'Space') {
      espaco = true;
      e.preventDefault();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      desfazerUltimo();
    }
  });
  addEventListener('keyup', (e) => {
    if (e.code === 'Space') espaco = false;
  });
  addEventListener('resize', renderizar);
}
