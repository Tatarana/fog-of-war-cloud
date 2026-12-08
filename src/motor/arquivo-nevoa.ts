/**
 * Arquivo `.nevoa` da v1 (exportar e importar mapas). Porte de `buildExport` e `importMaps`.
 *
 * Formato: "NDG1" + tamanho do cabeçalho (uint32 big-endian) + cabeçalho JSON + para cada mapa, em ordem,
 * a imagem, a névoa (PNG, se houver) e a memória (PNG, se houver).
 */
import type { Criatura, EstadoMapa, Grid, Parede, PosicaoJogador } from './tipos';

const ASSINATURA = 'NDG1';

/** Um mapa como fica guardado: estado em JSON e as imagens. */
export interface MapaGuardado {
  id: string;
  nome: string;
  estado: EstadoMapa;
  imagem: Blob;
  nevoa: Blob | null;
  memoria: Blob | null;
}

export interface ConteudoNevoa {
  /** Fotos dos 5 jogadores, em data URL. */
  fotos: (string | null)[];
  mapas: MapaGuardado[];
}

interface MapaNoCabecalho {
  id?: string;
  name?: string;
  walls?: Parede[];
  tokPos?: (PosicaoJogador | null)[] | null;
  crit?: Criatura[];
  grid?: Grid | null;
  mapType?: string;
  mapLen: number;
  fogLen?: number;
  seenLen?: number;
}

interface Cabecalho {
  v: number;
  tokens?: (string | null)[];
  maps?: MapaNoCabecalho[];
}

/** Criatura só com os campos que vão para o arquivo (sem a imagem decodificada). */
export const criaturaSimples = (t: Criatura): Criatura => ({
  id: t.id,
  name: t.name,
  kind: t.kind,
  data: t.data || '',
  x: t.x,
  y: t.y,
  show: !!t.show,
  scale: t.scale || 1,
  torch: !!t.torch,
  cold: !!t.cold,
});

export function montarArquivoNevoa(conteudo: ConteudoNevoa): Blob {
  const cab: Cabecalho = { v: 1, tokens: conteudo.fotos, maps: [] };
  const partes: Blob[] = [];
  for (const m of conteudo.mapas) {
    cab.maps!.push({
      id: m.id,
      name: m.nome,
      walls: m.estado.walls,
      tokPos: m.estado.tokPos,
      crit: m.estado.crit.map(criaturaSimples),
      grid: m.estado.grid,
      mapType: m.imagem.type || '',
      mapLen: m.imagem.size,
      fogLen: m.nevoa?.size ?? 0,
      seenLen: m.memoria?.size ?? 0,
    });
    partes.push(m.imagem);
    if (m.nevoa) partes.push(m.nevoa);
    if (m.memoria) partes.push(m.memoria);
  }
  const json = new TextEncoder().encode(JSON.stringify(cab));
  const pre = new Uint8Array(8);
  pre.set([...ASSINATURA].map((c) => c.charCodeAt(0)));
  new DataView(pre.buffer).setUint32(4, json.length);
  return new Blob([pre, json, ...partes], { type: 'application/octet-stream' });
}

export class ArquivoNevoaInvalido extends Error {
  constructor(motivo: string) {
    super(`Arquivo .nevoa inválido: ${motivo}`);
    this.name = 'ArquivoNevoaInvalido';
  }
}

const tamanhoValido = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0;

/** Lê um `.nevoa`. Lança `ArquivoNevoaInvalido` se o arquivo não for uma exportação válida. */
export async function lerArquivoNevoa(arquivo: Blob): Promise<ConteudoNevoa> {
  if (arquivo.size < 8) throw new ArquivoNevoaInvalido('curto demais');
  const inicio = new DataView(await arquivo.slice(0, 8).arrayBuffer());
  const assinatura = String.fromCharCode(
    inicio.getUint8(0),
    inicio.getUint8(1),
    inicio.getUint8(2),
    inicio.getUint8(3),
  );
  if (assinatura !== ASSINATURA) throw new ArquivoNevoaInvalido('assinatura');
  const tamCab = inicio.getUint32(4);
  if (8 + tamCab > arquivo.size) throw new ArquivoNevoaInvalido('cabeçalho maior que o arquivo');

  let cab: Cabecalho;
  try {
    cab = JSON.parse(await arquivo.slice(8, 8 + tamCab).text()) as Cabecalho;
  } catch {
    throw new ArquivoNevoaInvalido('cabeçalho não é JSON');
  }
  if (!cab || typeof cab !== 'object' || !Array.isArray(cab.maps ?? []))
    throw new ArquivoNevoaInvalido('cabeçalho');

  let pos = 8 + tamCab;
  const pedaco = (tam: number, tipo: string): Blob => {
    if (pos + tam > arquivo.size) throw new ArquivoNevoaInvalido('dados truncados');
    const b = arquivo.slice(pos, pos + tam, tipo);
    pos += tam;
    return b;
  };

  const mapas: MapaGuardado[] = [];
  for (const e of cab.maps ?? []) {
    if (!tamanhoValido(e.mapLen) || !tamanhoValido(e.fogLen ?? 0) || !tamanhoValido(e.seenLen ?? 0))
      throw new ArquivoNevoaInvalido('tamanhos');
    const tipo = typeof e.mapType === 'string' ? e.mapType : '';
    const imagem = pedaco(e.mapLen, tipo);
    const nevoa = e.fogLen ? pedaco(e.fogLen, 'image/png') : null;
    const memoria = e.seenLen ? pedaco(e.seenLen, 'image/png') : null;
    mapas.push({
      id: typeof e.id === 'string' ? e.id : '',
      nome: typeof e.name === 'string' && e.name ? e.name : 'Mapa',
      estado: {
        walls: Array.isArray(e.walls) ? e.walls : [],
        tokPos: Array.isArray(e.tokPos) ? e.tokPos : null,
        crit: Array.isArray(e.crit) ? e.crit : [],
        grid: e.grid && typeof e.grid === 'object' ? e.grid : null,
      },
      imagem,
      nevoa,
      memoria,
    });
  }
  const fotos = Array.isArray(cab.tokens)
    ? cab.tokens.slice(0, 5).map((d) => (typeof d === 'string' ? d : null))
    : [];
  return { fotos, mapas };
}
