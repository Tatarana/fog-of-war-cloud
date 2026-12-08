/**
 * Regras da cena: grid, luz, alcance da visão, infravisão, criaturas escondidas e pins.
 * Porte das regras da v1 (`cell`, `torchR`, `lightSources`, `darkOn`, `losR`, `blockers`, `infraSees`,
 * `hiddenFromPlayers`, `pinVisible`, `pinNear` e o trecho de pins de `stepToken`). Funções puras.
 *
 * As regras que dependem da névoa e da escuridão já compostas recebem um `Amostrador`, que devolve
 * o alfa (0–255) da camada no ponto. Quem tem os canvas (o cliente do mestre) fornece a implementação.
 */
import { linhaBloqueada, segmentosDoObjeto } from './geometria';
import type {
  Criatura,
  EstadoMapa,
  LuzFixa,
  Objeto,
  Parede,
  Pin,
  PosicaoJogador,
  Segmento,
  XY,
} from './tipos';

/** Tudo o que as regras precisam saber sobre o mapa atual. */
export interface Cena {
  largura: number;
  altura: number;
  paredes: readonly Parede[];
  objetos: readonly Objeto[];
  luzes: readonly LuzFixa[];
  jogadores: readonly (PosicaoJogador | null)[];
  criaturas: readonly Criatura[];
  pins: readonly Pin[];
  /** Lado de 1 quadrado (5 ft) em px; 0 = sem calibração. */
  gridPx: number;
  /** Alcance da tocha em pés. */
  tochaFt: number;
}

/** Ajustes de visão que na v1 ficavam na barra do mestre (não são salvos por mapa). */
export interface OpcoesVisao {
  /** Alcance da visão sem luz, em % da largura do mapa (5–100; padrão da v1: 30). */
  alcancePct: number;
  /** Os tokens de jogador revelam o que veem enquanto andam (padrão da v1: ligado). */
  revelarAoMover: boolean;
  /** "Lembrar áreas já vistas": a memória fica aberta (só escurecida) depois que o token sai. */
  lembrarVisto: boolean;
}

export const OPCOES_PADRAO: OpcoesVisao = {
  alcancePct: 30,
  revelarAoMover: true,
  lembrarVisto: false,
};

/** Alfa (0–255) de uma camada no ponto do mapa: 255 = coberto/escuro, 0 = aberto/iluminado. */
export type Amostrador = (x: number, y: number) => number;

export interface Amostras {
  /** Cobertura final dos jogadores (névoa do mestre − visão ao vivo − memória). */
  cobertura: Amostrador;
  /** Camada de escuridão (só consultada quando há luz acesa). */
  escuridao: Amostrador;
}

/** Limiares da v1 para "coberto pela névoa" e "no escuro". */
export const LIMIAR_NEVOA = 128;
export const LIMIAR_ESCURO = 200;

export interface FonteDeLuz extends XY {
  R: number;
}

/** Monta a cena a partir do `estado_json` de um mapa e das dimensões da imagem. */
export function cenaDoEstado(estado: EstadoMapa, largura: number, altura: number): Cena {
  const g = estado.grid;
  return {
    largura,
    altura,
    paredes: estado.walls,
    objetos: g?.objs ?? [],
    luzes: g?.lights ?? [],
    jogadores: estado.tokPos ?? [],
    criaturas: estado.crit,
    pins: g?.pins ?? [],
    gridPx: g?.px ?? 0,
    tochaFt: g?.torch?.ft || 40,
  };
}

/** Lado de 1 quadrado (5 ft) em px. Sem grid calibrado, 1/25 da largura do mapa. */
export const celula = (c: Cena): number => c.gridPx || c.largura / 25 || 40;

/** Converte pés em pixels (5 ft = 1 quadrado). */
export const pesEmPx = (c: Cena, ft: number): number => (celula(c) * ft) / 5;

export const raioDaTocha = (c: Cena): number => pesEmPx(c, c.tochaFt);

/** Raio de uma criatura, conforme o tamanho em quadrados. */
export const raioDaCriatura = (c: Cena, t: Criatura): number =>
  Math.max(4, (celula(c) * (t.scale || 1)) / 2);

/** Tochas de jogadores e criaturas, e luzes fixas acesas. */
export function fontesDeLuz(c: Cena): FonteDeLuz[] {
  const R = raioDaTocha(c);
  const tochas = [...c.jogadores, ...c.criaturas]
    .filter((t): t is PosicaoJogador | Criatura => !!t?.torch)
    .map((t) => ({ x: t.x, y: t.y, R }));
  const fixas = c.luzes.filter((l) => l.on).map((l) => ({ x: l.x, y: l.y, R: pesEmPx(c, l.ft) }));
  return [...tochas, ...fixas];
}

/** Com alguma luz acesa, os jogadores só enxergam o que está iluminado. */
export const escuridaoAtiva = (c: Cena): boolean => fontesDeLuz(c).length > 0;

/** Alcance da visão sem luz. */
export const raioDeVisao = (c: Cena, op: OpcoesVisao): number => (c.largura * op.alcancePct) / 200;

/** Alcance da linha de visão: com luz acesa, a visão vai longe e quem decide o que se vê é a luz. */
export const alcanceDaLinhaDeVisao = (c: Cena, op: OpcoesVisao): number =>
  escuridaoAtiva(c) ? Math.max(raioDeVisao(c, op), raioDaTocha(c) * 3) : raioDeVisao(c, op);

/** O que bloqueia visão e luz: paredes, portas fechadas e o contorno dos objetos. */
export const bloqueadores = (c: Cena): Segmento[] => [
  ...c.paredes.filter((w) => !(w.door && w.open)),
  ...c.objetos.flatMap(segmentosDoObjeto),
];

/** Algum jogador com infravisão enxerga esta criatura de sangue quente no escuro? */
export function infravisaoVe(
  c: Cena,
  t: Criatura,
  a: Amostras,
  segs: readonly Segmento[] = bloqueadores(c),
): boolean {
  if (t.cold || !escuridaoAtiva(c)) return false;
  if (a.escuridao(t.x, t.y) <= LIMIAR_ESCURO) return false; // já iluminada: o desenho normal cuida dela
  if (a.cobertura(t.x, t.y) > LIMIAR_NEVOA) return false; // fora da área aberta
  return c.jogadores.some(
    (k) =>
      !!k &&
      (k.infra ?? 0) > 0 &&
      Math.hypot(k.x - t.x, k.y - t.y) <= pesEmPx(c, k.infra ?? 0) &&
      !linhaBloqueada(k.x, k.y, t.x, t.y, segs),
  );
}

/** A criatura está escondida dos jogadores (sob a névoa, ou no escuro sem infravisão)? */
export function escondidaDosJogadores(c: Cena, t: Criatura, a: Amostras): boolean {
  if (t.show) return false;
  if (a.cobertura(t.x, t.y) > LIMIAR_NEVOA) return true;
  return escuridaoAtiva(c) && a.escuridao(t.x, t.y) > LIMIAR_ESCURO && !infravisaoVe(c, t, a);
}

/** A névoa e a escuridão deixam os jogadores verem este ponto? */
export function pontoVisivel(c: Cena, p: XY, a: Amostras): boolean {
  if (a.cobertura(p.x, p.y) > LIMIAR_NEVOA) return false;
  return !(escuridaoAtiva(c) && a.escuridao(p.x, p.y) > LIMIAR_ESCURO);
}

/** Pin oculto com algum jogador dentro da distância de aviso. Salas nunca disparam por proximidade. */
export const pinPerto = (c: Cena, p: Pin): boolean =>
  p.kind !== 'room' &&
  (p.near ?? 0) > 0 &&
  c.jogadores.some((t) => !!t && Math.hypot(t.x - p.x, t.y - p.y) <= pesEmPx(c, p.near ?? 0));

/**
 * Pins que devem avisar o mestre agora: salas que ficaram visíveis e ocultos com jogador por perto.
 * Não altera os pins; quem chama marca `fired`.
 */
export const pinsADisparar = (c: Cena, a: Amostras): Pin[] =>
  c.pins.filter((p) => !p.fired && (p.kind === 'room' ? pontoVisivel(c, p, a) : pinPerto(c, p)));

/**
 * Pins ocultos cruzados pelo trajeto de um token de `de` até `para`. Vale o caminho inteiro, não só o
 * ponto onde o token parou. Não altera os pins.
 */
export function pinsNoTrajeto(c: Cena, de: XY, para: XY): Pin[] {
  const dx = para.x - de.x;
  const dy = para.y - de.y;
  const L = dx * dx + dy * dy;
  return c.pins.filter((q) => {
    if (q.fired || q.kind === 'room' || !((q.near ?? 0) > 0)) return false;
    const u = L ? Math.max(0, Math.min(1, ((q.x - de.x) * dx + (q.y - de.y) * dy) / L)) : 0;
    return Math.hypot(q.x - (de.x + u * dx), q.y - (de.y + u * dy)) <= pesEmPx(c, q.near ?? 0);
  });
}

/**
 * Pontos intermediários do trajeto (exclusive as pontas) de onde o token "olha" enquanto anda,
 * para a memória guardar o caminho. Passo = max(4, alcance/4), como na v1.
 */
export function pontosDoTrajeto(c: Cena, op: OpcoesVisao, de: XY, para: XY): XY[] {
  const R = alcanceDaLinhaDeVisao(c, op);
  const dx = para.x - de.x;
  const dy = para.y - de.y;
  const d = Math.hypot(dx, dy);
  const passo = Math.max(4, R / 4);
  const pontos: XY[] = [];
  for (let q = passo; q < d; q += passo)
    pontos.push({ x: de.x + (dx * q) / d, y: de.y + (dy * q) / d });
  return pontos;
}
