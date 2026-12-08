/**
 * Tipos do estado de um mapa, no mesmo formato JSON da v1 (o `m_<id>` do IndexedDB e o cabeçalho do `.nevoa`).
 * É o conteúdo de `mapas.estado_json` (docs/arquitetura-cloud.md §4.1). Os nomes dos campos são os da v1,
 * para o import de `.nevoa` ser direto. Coordenadas sempre em pixels da imagem do mapa.
 */

export type Ponto = readonly [x: number, y: number];

export interface XY {
  x: number;
  y: number;
}

/** Parede ou porta. Porta aberta não bloqueia visão nem luz. */
export interface Parede {
  a: Ponto;
  b: Ponto;
  door?: boolean;
  open?: boolean;
}

/** Segmento que bloqueia visão/luz. `oid` marca segmentos que pertencem a um objeto (coluna/bloco). */
export interface Segmento {
  a: Ponto;
  b: Ponto;
  oid?: string;
}

/** Coluna (círculo) ou bloco (retângulo): bloqueia luz e visão, mas o desenho continua visível. */
export type Objeto =
  | { id: string; k: 'c'; x: number; y: number; r: number }
  | { id: string; k: 'r'; x1: number; y1: number; x2: number; y2: number };

/** Luz fixa no mapa (braseiro, tocha na parede). `ft` = alcance em pés. */
export interface LuzFixa {
  id?: string;
  x: number;
  y: number;
  ft: number;
  on: boolean;
}

export type TipoPin = 'room' | 'trap' | 'loot' | 'secret';

/**
 * Nota no mapa. `room` = sala com texto "leia em voz alta"; os demais são ocultos aos jogadores.
 * `near` = distância de aviso em pés; `fired` = já avisou o mestre; `shown` = revelado aos jogadores.
 */
export interface Pin extends XY {
  id: string;
  kind: TipoPin;
  n?: string;
  title?: string;
  text?: string;
  notes?: string;
  near?: number;
  shown?: boolean;
  fired?: boolean;
}

/** Monstro ou NPC. `show` = sempre visível; `cold` = sangue frio (invisível à infravisão). */
export interface Criatura extends XY {
  id: string;
  name: string;
  kind: 'monster' | 'npc';
  /** Foto em data URL na v1; na nuvem vira `foto_key` no R2. */
  data?: string;
  show?: boolean;
  /** Tamanho em quadrados do grid. */
  scale?: number;
  torch?: boolean;
  cold?: boolean;
}

/** Posição de um token de jogador neste mapa. `infra` = alcance da infravisão em pés (0 = não tem). */
export interface PosicaoJogador extends XY {
  torch?: boolean;
  infra?: number;
}

/** Círculo do grupo: arrastar leva junto tudo o que estiver dentro (`rs` = raio em quadrados). */
export interface Grupo extends XY {
  on: boolean;
  rs: number;
}

export interface Grid {
  /** Lado de 1 quadrado (5 ft) em pixels; 0 = sem calibração. */
  px: number;
  ox: number;
  oy: number;
  /** Tamanho dos tokens de jogador, em décimos de quadrado. */
  pl?: number;
  grp?: Grupo;
  torch?: { ft: number; mem: boolean };
  objs?: Objeto[];
  lights?: LuzFixa[];
  pins?: Pin[];
}

/** Conteúdo de `mapas.estado_json`. */
export interface EstadoMapa {
  walls: Parede[];
  tokPos: (PosicaoJogador | null)[] | null;
  crit: Criatura[];
  grid: Grid | null;
}
