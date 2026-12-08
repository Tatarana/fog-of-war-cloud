/**
 * Sincronização dos mapas com a nuvem (fase 3, docs/arquitetura-cloud.md §4.3).
 *
 * 1. O editor grava primeiro no banco local da campanha (funciona sem rede, como na v1).
 * 2. Em segundo plano, esta fila envia o que mudou: imagem (uma vez), névoa e memória (só quando mudam,
 *    cada uma numa chave nova) e por fim o estado no D1, informando a versão em que se baseou.
 * 3. Se outro aparelho gravou antes (409), o mestre escolhe: ficar com a versão deste aparelho ou trazer a da nuvem.
 * 4. Ao abrir a campanha, traz o que estiver mais novo na nuvem e apaga o que foi apagado em outro aparelho.
 *
 * O estado da fila fica no próprio banco local (sobrevive a recarregar a página e a ficar sem rede).
 */
import type { MapaGuardado } from '../../motor';
import type {
  ArquivoDoMapa,
  ConflitoMapa,
  JogadorDaCampanha,
  MapaCompleto,
  MapaResumo,
  PedidoGravarMapa,
  RespostaGravarMapa,
} from '../../shared/mapas';
import { TIPOS_IMAGEM } from '../../shared/protocolo';
import { apagar, gravar, ler } from './armazenamento';
import { $ } from './dom';
import {
  definirFotos,
  fotosDosJogadores,
  guardarDaNuvem,
  idsDosMapas,
  mapaGuardado,
  observarMapas,
  removerLocal,
  type EventoDeMapa,
} from './mapas';

interface Registro {
  /** Versão no D1 em que a cópia local se baseia (0 = nunca enviado). */
  versao: number;
  chaves: Record<ArquivoDoMapa, string | null>;
  /** Hash do que foi enviado por último (para não gravar uma versão nova sem mudança). */
  assinatura: string;
  /** Há mudança local ainda não enviada. */
  sujo: boolean;
  /** Conta as mudanças locais (para saber se o mapa mudou de novo durante um envio). */
  mudancas: number;
}

const REGISTRO_VAZIO: Registro = {
  versao: 0,
  chaves: { imagem: null, nevoa: null, memoria: null },
  assinatura: '',
  sujo: true,
  mudancas: 0,
};
const ESPERA_NOVA_TENTATIVA = 30_000;

let campanha: string | null = null;
let rodando = false;
let deNovo = false;
let tempo = 0;

const status = (t: string): void => {
  const el = document.getElementById('nuvemStatus');
  if (el) el.textContent = t;
};

const registro = async (id: string): Promise<Registro> =>
  (await ler<Registro>(`nuvem_${id}`)) ?? {
    ...REGISTRO_VAZIO,
    chaves: { ...REGISTRO_VAZIO.chaves },
  };
const guardarRegistro = (id: string, r: Registro): Promise<void> => gravar(`nuvem_${id}`, r);

async function hashHex(dados: BufferSource): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', dados);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

class SemRede extends Error {}

/** fetch na API da campanha; erro de rede vira `SemRede` (tenta de novo depois). */
async function chamar(caminho: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(`/api/campanhas/${campanha}${caminho}`, {
      credentials: 'same-origin',
      ...init,
    });
  } catch {
    throw new SemRede('sem rede');
  }
}

async function exigirOk(r: Response): Promise<Response> {
  if (r.ok) return r;
  const { erro } = (await r.json().catch(() => ({}))) as { erro?: string };
  throw new Error(erro ?? `HTTP ${r.status}`);
}

/* ---------- envio ---------- */

/** Formatos que o servidor aceita; os outros (GIF, AVIF…) viram PNG. */
async function imagemAceita(blob: Blob): Promise<Blob> {
  if ((TIPOS_IMAGEM as readonly string[]).includes(blob.type)) return blob;
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  bmp.close();
  return new Promise((ok, falha) =>
    c.toBlob(
      (b) => (b ? ok(b) : falha(new Error('Não consegui converter a imagem.'))),
      'image/png',
    ),
  );
}

async function enviarArquivo(
  id: string,
  tipo: ArquivoDoMapa,
  blob: Blob | null,
  atual: string | null,
): Promise<string | null> {
  if (!blob) return null;
  // A imagem de um mapa nunca muda: depois do primeiro envio, a chave vale para sempre.
  if (tipo === 'imagem' && atual) return atual;
  const corpo = tipo === 'imagem' ? await imagemAceita(blob) : blob;
  const hash = await hashHex(await corpo.arrayBuffer());
  if (atual?.endsWith(`/${hash}`)) return atual;
  const r = await exigirOk(
    await chamar(`/mapas/${id}/arquivos/${tipo}`, {
      method: 'PUT',
      headers: { 'Content-Type': corpo.type || 'image/png' },
      body: corpo,
    }),
  );
  return ((await r.json()) as { chave: string }).chave;
}

type ConteudoDoMapa = Omit<PedidoGravarMapa, 'versaoBase'>;

function conteudoParaEnvio(
  m: MapaGuardado,
  chaves: Registro['chaves'],
  dims: { largura: number; altura: number },
): ConteudoDoMapa {
  return {
    nome: m.nome,
    ordem: idsDosMapas().indexOf(m.id),
    ...dims,
    estado: m.estado,
    imagemKey: chaves.imagem!,
    nevoaKey: chaves.nevoa,
    memoriaKey: chaves.memoria,
  };
}

const assinar = async (c: ConteudoDoMapa): Promise<string> =>
  hashHex(new TextEncoder().encode(JSON.stringify(c)));

/** Envia um mapa que tenha mudanças (ou resolve o conflito, se outro aparelho gravou antes). */
async function enviarMapa(id: string): Promise<void> {
  const m = mapaGuardado(id);
  if (!m) return;
  const reg = await registro(id);
  if (!reg.sujo) return;
  const chaves: Registro['chaves'] = {
    imagem: await enviarArquivo(id, 'imagem', m.imagem, reg.chaves.imagem),
    nevoa: await enviarArquivo(id, 'nevoa', m.nevoa, reg.chaves.nevoa),
    memoria: await enviarArquivo(id, 'memoria', m.memoria, reg.chaves.memoria),
  };
  const bmp = await createImageBitmap(m.imagem);
  const dims = { largura: bmp.width, altura: bmp.height };
  bmp.close();
  const conteudo = conteudoParaEnvio(m, chaves, dims);
  const assinatura = await assinar(conteudo);
  if (reg.versao > 0 && assinatura === reg.assinatura) {
    const depois = await registro(id);
    await guardarRegistro(id, {
      ...depois,
      chaves,
      sujo: (depois.mudancas ?? 0) !== (reg.mudancas ?? 0),
    });
    return;
  }
  const pedido: PedidoGravarMapa = { ...conteudo, versaoBase: reg.versao };
  const r = await chamar(`/mapas/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(pedido),
  });
  if (r.status === 409) {
    const { versaoAtual } = (await r.json()) as ConflitoMapa;
    await resolverConflito(m, reg, versaoAtual);
    return;
  }
  const { versao } = (await (await exigirOk(r)).json()) as RespostaGravarMapa;
  // Se o mapa mudou de novo durante o envio, continua sujo e vai na próxima volta.
  const depois = await registro(id);
  const mudouDeNovo = (depois.mudancas ?? 0) !== (reg.mudancas ?? 0);
  await guardarRegistro(id, {
    versao,
    chaves,
    assinatura,
    sujo: mudouDeNovo,
    mudancas: depois.mudancas ?? 0,
  });
  if (mudouDeNovo) deNovo = true;
}

async function resolverConflito(
  m: MapaGuardado,
  reg: Registro,
  versaoAtual: number,
): Promise<void> {
  const manter = confirm(
    `O mapa "${m.nome}" foi alterado em outro aparelho.\n\n` +
      'OK: ficar com a versão DESTE aparelho (substitui a da nuvem).\n' +
      'Cancelar: trazer a versão da NUVEM (descarta as mudanças deste aparelho).',
  );
  if (manter) {
    // Rebaseia na versão da nuvem e envia de novo na próxima volta.
    await guardarRegistro(m.id, {
      ...(await registro(m.id)),
      versao: versaoAtual,
      assinatura: '',
      sujo: true,
    });
    deNovo = true;
  } else if (versaoAtual > 0) {
    await baixarMapa(m.id);
  } else {
    // Foi apagado na nuvem: quem quer manter precisa recriar.
    await guardarRegistro(m.id, { ...REGISTRO_VAZIO, chaves: { ...REGISTRO_VAZIO.chaves } });
    await removerLocal(m.id);
  }
}

/* ---------- download ---------- */

async function baixarBlob(id: string, tipo: ArquivoDoMapa): Promise<Blob> {
  const r = await exigirOk(await chamar(`/mapas/${id}/arquivos/${tipo}`));
  return r.blob();
}

async function baixarMapa(id: string): Promise<void> {
  const m = (await (await exigirOk(await chamar(`/mapas/${id}`))).json()) as MapaCompleto;
  const [imagem, nevoa, memoria] = await Promise.all([
    baixarBlob(id, 'imagem'),
    m.nevoaKey ? baixarBlob(id, 'nevoa') : Promise.resolve(null),
    m.memoriaKey ? baixarBlob(id, 'memoria') : Promise.resolve(null),
  ]);
  const chaves = { imagem: m.imagemKey, nevoa: m.nevoaKey, memoria: m.memoriaKey };
  // Grava o registro antes, para o aviso de "salvo" não reenviar o que acabou de chegar.
  const antes = await registro(id);
  await guardarRegistro(id, {
    versao: m.versao,
    chaves,
    assinatura: '',
    sujo: false,
    mudancas: antes.mudancas ?? 0,
  });
  const guardado: MapaGuardado = { id, nome: m.nome, estado: m.estado, imagem, nevoa, memoria };
  await guardarDaNuvem(guardado);
  // Assinatura do que veio: salvar sem mudança (ex.: ao trocar de mapa) não gera versão nova.
  const dims = { largura: m.largura, altura: m.altura };
  const assinatura = await assinar(conteudoParaEnvio(guardado, chaves, dims));
  await guardarRegistro(id, { ...(await registro(id)), assinatura });
}

/* ---------- volta completa ---------- */

async function sincronizarFotos(): Promise<void> {
  const sujas = (await ler<boolean>('nuvem_fotos_sujas')) ?? false;
  if (sujas) {
    const locais = fotosDosJogadores();
    for (let slot = 0; slot < locais.length; slot++)
      await exigirOk(
        await chamar(`/jogadores/${slot}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ foto: locais[slot] ?? null }),
        }),
      );
    await gravar('nuvem_fotos_sujas', false);
    return;
  }
  const remotos = (await (
    await exigirOk(await chamar('/jogadores'))
  ).json()) as JogadorDaCampanha[];
  if (!remotos.length) return;
  const lista: (string | null)[] = [null, null, null, null, null];
  for (const j of remotos) lista[j.slot] = j.foto;
  if (JSON.stringify(lista) !== JSON.stringify(fotosDosJogadores())) await definirFotos(lista);
}

async function volta(): Promise<void> {
  // 1. Apagados aqui enquanto sem rede.
  const apagados = (await ler<string[]>('nuvem_apagados')) ?? [];
  for (const id of [...apagados]) {
    const r = await chamar(`/mapas/${id}`, { method: 'DELETE' });
    if (r.ok || r.status === 404) {
      apagados.splice(apagados.indexOf(id), 1);
      await gravar('nuvem_apagados', apagados);
      await apagar(`nuvem_${id}`);
    } else await exigirOk(r);
  }

  // 2. O que está na nuvem.
  const remotos = (await (await exigirOk(await chamar('/mapas'))).json()) as MapaResumo[];
  const locais = new Set(idsDosMapas());
  for (const r of remotos) {
    if (apagados.includes(r.id)) continue;
    const reg = await registro(r.id);
    if (!locais.has(r.id)) await baixarMapa(r.id);
    else if (reg.versao < r.versao) {
      if (reg.sujo) await resolverConflito(mapaGuardado(r.id)!, reg, r.versao);
      else await baixarMapa(r.id);
    }
  }

  // 3. O que só existe aqui: novo (envia) ou apagado em outro aparelho (remove).
  const naNuvem = new Set(remotos.map((r) => r.id));
  for (const id of idsDosMapas()) {
    if (naNuvem.has(id)) continue;
    const reg = await registro(id);
    if (reg.versao > 0 && !reg.sujo) {
      await apagar(`nuvem_${id}`);
      await removerLocal(id);
    } else if (!reg.sujo) await guardarRegistro(id, { ...reg, sujo: true });
  }

  // 4. Envia o que mudou aqui.
  for (const id of idsDosMapas()) await enviarMapa(id);

  // 5. Fotos dos jogadores.
  await sincronizarFotos();
}

/** Roda a fila (uma volta por vez; pedidos durante a volta viram outra volta). */
async function rodar(): Promise<void> {
  if (!campanha) return;
  if (rodando) {
    deNovo = true;
    return;
  }
  rodando = true;
  clearTimeout(tempo);
  status('☁ sincronizando…');
  const esta = campanha;
  try {
    do {
      deNovo = false;
      await volta();
    } while (deNovo && campanha === esta);
    if (campanha === esta) status('☁ sincronizado');
  } catch (e) {
    if (campanha !== esta) return;
    status(
      e instanceof SemRede
        ? '☁ sem rede: as mudanças ficam aqui e sobem depois'
        : `☁ ⚠ ${(e as Error).message}`,
    );
    tempo = window.setTimeout(() => void rodar(), ESPERA_NOVA_TENTATIVA);
  } finally {
    rodando = false;
  }
}

let tempoAviso = 0;
const agendar = (): void => {
  clearTimeout(tempoAviso);
  tempoAviso = window.setTimeout(() => void rodar(), 1500);
};

async function aoMudar(e: EventoDeMapa): Promise<void> {
  if (!campanha) return;
  if (e.tipo === 'salvo') {
    const reg = await registro(e.id);
    await guardarRegistro(e.id, { ...reg, sujo: true, mudancas: (reg.mudancas ?? 0) + 1 });
  } else if (e.tipo === 'apagado') {
    const reg = await registro(e.id);
    if (reg.versao > 0) {
      const apagados = (await ler<string[]>('nuvem_apagados')) ?? [];
      if (!apagados.includes(e.id)) await gravar('nuvem_apagados', [...apagados, e.id]);
    } else await apagar(`nuvem_${e.id}`);
  } else await gravar('nuvem_fotos_sujas', true);
  agendar();
}

/** Liga a sincronização para a campanha (o banco local já deve ser o dela). */
export async function ativarNuvem(id: string): Promise<void> {
  campanha = id;
  observarMapas((e) => void aoMudar(e));
  $('nuvemStatus').hidden = false;
  await rodar();
}

export function desativarNuvem(): void {
  campanha = null;
  observarMapas(null);
  clearTimeout(tempo);
  clearTimeout(tempoAviso);
  status('');
  $('nuvemStatus').hidden = true;
}

addEventListener('online', () => void rodar());
