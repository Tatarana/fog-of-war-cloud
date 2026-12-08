/** Formatos da API de mapas na nuvem (fase 3), compartilhados entre o editor e o Worker. */
import type { EstadoMapa } from '../motor/tipos';

export type ArquivoDoMapa = 'imagem' | 'nevoa' | 'memoria';

export interface MapaResumo {
  id: string;
  nome: string;
  ordem: number;
  largura: number;
  altura: number;
  versao: number;
  atualizadoEm: number;
}

export interface MapaCompleto extends MapaResumo {
  estado: EstadoMapa;
  imagemKey: string;
  nevoaKey: string | null;
  memoriaKey: string | null;
}

/** PUT /api/campanhas/:id/mapas/:mapa */
export interface PedidoGravarMapa {
  nome: string;
  ordem: number;
  largura: number;
  altura: number;
  estado: EstadoMapa;
  /** Chaves devolvidas por PUT …/arquivos/:tipo. */
  imagemKey: string;
  nevoaKey: string | null;
  memoriaKey: string | null;
  /** Versão em que esta gravação se baseia (0 = mapa novo). */
  versaoBase: number;
}

export interface RespostaGravarMapa {
  versao: number;
  atualizadoEm: number;
}

/** Corpo do 409: outro aparelho gravou antes. */
export interface ConflitoMapa {
  erro: string;
  versaoAtual: number;
}

export interface JogadorDaCampanha {
  slot: number;
  nome: string;
  /** Data URL da foto, ou null. */
  foto: string | null;
}
