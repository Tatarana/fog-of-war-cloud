/**
 * Protocolo da sala ao vivo (docs/arquitetura-cloud.md §2.1 e §5.3).
 *
 * O mestre é a autoridade: calcula o que os jogadores veem e publica um **frame filtrado**. Paredes, notas
 * ocultas, textos de sala e criaturas escondidas nunca entram no frame. Telas e jogadores só recebem.
 */

/** Quem está na conexão. 'tela' chega com o pareamento. */
export type PapelAoVivo = 'mestre' | 'jogador' | 'tela';

/** Lado maior das máscaras enviadas (as camadas do mestre têm até 1800 px; a TV amplia com suavização). */
export const LADO_MAX_MASCARA = 1024;

/** Intervalo mínimo entre frames durante arrastos (~8 Hz). */
export const INTERVALO_FRAME_MS = 125;

/** Imagens de mapa: tipos aceitos e tamanho máximo (docs/arquitetura-cloud.md §5.4). */
export const TIPOS_IMAGEM = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const TAMANHO_MAX_IMAGEM = 20 * 1024 * 1024;

/** Hash SHA-256 em hexadecimal: identifica imagens e fotos pelo conteúdo. */
export const HASH_VALIDO = /^[0-9a-f]{64}$/;

export interface TokenNoFrame {
  x: number;
  y: number;
  /** Raio em px do mapa. */
  r: number;
  /** Cor da borda. */
  borda: string;
  /** Cor de fundo quando não há foto. */
  fundo: string;
  /** Hash da foto (mensagem `fotos`), se houver. */
  foto?: string;
  /** Iniciais, quando não há foto. */
  iniciais?: string;
}

export interface PinNoFrame {
  x: number;
  y: number;
  r: number;
  icone: string;
  cor: string;
}

/** O que os jogadores veem agora. Coordenadas sempre em px da imagem do mapa. */
export interface Frame {
  /** Imagem do mapa: hash (baixada uma vez por `/api/campanhas/:id/imagens/:hash`) e dimensões. */
  mapa: { hash: string; largura: number; altura: number };
  /** Região enquadrada pelo mestre; `null` = mapa inteiro. */
  regiao: { x: number; y: number; w: number; h: number } | null;
  /** Cobertura dos jogadores (alfa 255 = coberto), PNG em data URL, esticada sobre o mapa. */
  cobertura: string;
  /** Escuridão (o que as luzes não iluminam), ou `null` se não há luz acesa. */
  escuridao: string | null;
  /** Criaturas visíveis, desenhadas sob a névoa (como na v1). */
  criaturas: TokenNoFrame[];
  /** Criaturas "sempre visíveis" ou vistas por infravisão, desenhadas por cima de tudo. */
  criaturasPorCima: TokenNoFrame[];
  /** Pins revelados (desenhados sob a névoa). */
  pins: PinNoFrame[];
  /** Tokens dos jogadores (por cima). */
  jogadores: TokenNoFrame[];
}

/* ---------- mensagens ---------- */

/** Do mestre para a sala. */
export type MensagemDoMestre =
  | { tipo: 'frame'; frame: Frame }
  /** Fotos novas (hash → data URL JPEG), enviadas antes do frame que as usa. */
  | { tipo: 'fotos'; fotos: Record<string, string> }
  /** O mestre parou de transmitir: as telas mostram a tela de espera. */
  | { tipo: 'pausa' };

/** Da sala para quem assiste. */
export type MensagemParaTela =
  | { tipo: 'frame'; frame: Frame }
  | { tipo: 'fotos'; fotos: Record<string, string> }
  | { tipo: 'pausa' };

/** Da sala para o mestre. */
export type MensagemParaMestre = {
  tipo: 'presenca';
  telas: number;
  jogadores: number;
  mestres: number;
};

/** Ping/pong automáticos (respondidos pela Cloudflare sem acordar a sala). */
export const PING = 'ping';
export const PONG = 'pong';
