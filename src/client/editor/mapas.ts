/**
 * Lista de mapas, abrir/trocar, salvamento automático e exportar/importar `.nevoa`.
 * Porte de `loadMap`, `stash`, `persist`, `verifySaved`, `save`, `saveSoon`, `switchMap`, `addMaps`,
 * renomear/remover, `exportMaps`, `importMaps` e da restauração da sessão da v1.
 *
 * Só o mapa atual fica decodificado na memória; os outros ficam guardados (imagem + névoa + estado).
 */
import {
  ArquivoNevoaInvalido,
  criaturaSimples,
  lerArquivoNevoa,
  montarArquivoNevoa,
  pontoVisivel,
  type EstadoMapa,
  type MapaGuardado,
} from '../../motor';
import { apagar, gravar, ler, type Meta, type RegistroDeMapa } from './armazenamento';
import { $, avisar, botao, carregarImagem, entrada, esc, lista, marcado, novoId } from './dom';
import { CAMADAS, E, JOGADORES, amostras, cena, desfazer, novaNevoa, sujar } from './estado';
import { renderizarJogadores } from './janela-jogadores';
import { atualizarDesfazer } from './desfazer';
import { renderizarCriaturas } from './paineis/criaturas';
import { fecharDeteccao } from './paineis/deteccao';
import { sincronizarGrupo, renderizarSlots } from './paineis/jogadores';
import { renderizarLuzes } from './paineis/luzes';
import { limparAvisosDePin, renderizarPins } from './paineis/notas';
import { ajustarVista, redesenhar } from './pintura';

interface MapaDaLista extends MapaGuardado {
  /** Blobs já gravados (para não regravar o que não mudou). */
  salvoImagem?: Blob;
  salvoNevoa?: Blob;
  salvoMemoria?: Blob;
}

/** Avisos para a sincronização com a nuvem (fase 3). */
export type EventoDeMapa =
  { tipo: 'salvo'; id: string } | { tipo: 'apagado'; id: string } | { tipo: 'fotos' };
let observador: ((e: EventoDeMapa) => void) | null = null;
export const observarMapas = (f: ((e: EventoDeMapa) => void) | null): void => {
  observador = f;
};
/** Fotos dos jogadores já gravadas (para avisar só quando mudam). */
let fotosGravadas: string | null = null;

/** Espaço de campanha (nuvem): o import não abre nenhum mapa sozinho (conferência às cegas, B-1). */
let espacoDeCampanha = false;
export const definirEspacoDeCampanha = (v: boolean): void => {
  espacoDeCampanha = v;
};

let ordem: string[] = [];
const MAPAS = new Map<string, MapaDaLista>();
let atual: string | null = null;
let trocando = false;
let pendente = false;
let tempoSalvar = 0;

const relogio = (): string => new Date().toLocaleTimeString('pt-BR');
const status = (t: string): void => {
  $('saved').textContent = t;
};
const fotos = (): (string | null)[] => E.jogadores.map((t) => (t ? t.data : null));
const copiarJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/* ---------- abrir um mapa ---------- */

async function decodificarCamada(
  blob: Blob | null,
  destino: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D },
): Promise<boolean> {
  if (!blob) return false;
  try {
    const bmp = await createImageBitmap(blob);
    const ok = bmp.width === destino.canvas.width && bmp.height === destino.canvas.height;
    if (ok) {
      destino.ctx.globalCompositeOperation = 'copy';
      destino.ctx.drawImage(bmp, 0, 0);
      destino.ctx.globalCompositeOperation = 'source-over';
    }
    bmp.close();
    return ok;
  } catch {
    return false;
  }
}

async function abrirMapa(m: MapaDaLista): Promise<void> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(m.imagem);
  } catch {
    alert('Não consegui abrir essa imagem. Use PNG, JPG ou WebP.');
    return;
  }
  E.mapa?.close();
  E.mapa = bmp;
  E.largura = bmp.width;
  E.altura = bmp.height;
  novaNevoa();
  if (await decodificarCamada(m.nevoa, CAMADAS.nevoa)) E.nevoaMudou = false;
  if (await decodificarCamada(m.memoria, CAMADAS.memoria)) E.memoriaMudou = false;
  desfazer.limpar();
  atualizarDesfazer();
  E.regiaoJogadores = null;

  const st = m.estado;
  const g = st.grid;
  E.paredes = copiarJson(st.walls);
  E.gridPx = g?.px || 0;
  E.gridOx = g?.ox || 0;
  E.gridOy = g?.oy || 0;
  entrada('tokSize').value = String(g?.pl || 10);
  entrada('gridPx').value = E.gridPx ? String(E.gridPx) : '';
  E.grupo = g?.grp
    ? { on: !!g.grp.on, x: g.grp.x || 0, y: g.grp.y || 0, rs: g.grp.rs || 3 }
    : { on: false, x: E.largura / 2, y: E.altura / 2, rs: 3 };
  sincronizarGrupo();
  E.tochaFt = g?.torch?.ft || 40;
  entrada('torchFt').value = String(E.tochaFt);
  entrada('torchMem').checked = !!g?.torch?.mem;
  E.objetos = copiarJson(g?.objs ?? []);
  E.luzes = copiarJson(g?.lights ?? []);
  renderizarLuzes();
  E.jogadores.forEach((t, i) => {
    if (!t) return;
    const q = st.tokPos?.[i];
    t.x = q ? q.x : E.largura / 2;
    t.y = q ? q.y : E.altura / 2;
    t.torch = !!q?.torch;
    t.infra = q?.infra || 0;
  });
  E.criaturas = [];
  for (const c of st.crit) {
    const s = criaturaSimples(c);
    E.criaturas.push({ ...s, img: s.data ? await carregarImagem(s.data) : null });
  }
  renderizarCriaturas();
  E.pins = copiarJson(g?.pins ?? []);
  E.pinSelecionado = null;
  limparAvisosDePin();
  renderizarPins();
  sujar();
  // O que já estava aberto ao carregar não dispara aviso.
  const cn = cena();
  for (const q of E.pins)
    if (!q.fired && q.kind === 'room' && pontoVisivel(cn, q, amostras)) q.fired = true;
  renderizarSlots();
  fecharDeteccao(true);
  $('drop').style.display = 'none';
  ajustarVista();
  redesenhar();
  renderizarJogadores();
}

/* ---------- salvar ---------- */

/** Guarda o estado do mapa atual na lista (e codifica a névoa/memória só se mudaram). */
async function guardarAtual(): Promise<void> {
  if (!E.mapa || !atual) return;
  const m = MAPAS.get(atual);
  if (!m) return;
  const estado: EstadoMapa = {
    walls: copiarJson(E.paredes),
    tokPos: E.jogadores.map((t) =>
      t ? { x: t.x, y: t.y, torch: !!t.torch, infra: t.infra || 0 } : null,
    ),
    crit: E.criaturas.map(criaturaSimples),
    grid: {
      px: E.gridPx,
      ox: E.gridOx,
      oy: E.gridOy,
      pl: +entrada('tokSize').value,
      grp: { ...E.grupo },
      torch: { ft: E.tochaFt, mem: marcado('torchMem') },
      objs: copiarJson(E.objetos),
      lights: copiarJson(E.luzes),
      pins: copiarJson(E.pins),
    },
  };
  m.estado = estado;
  const png = (c: HTMLCanvasElement): Promise<Blob> =>
    new Promise((ok, falha) =>
      c.toBlob((b) => (b ? ok(b) : falha(new Error('toBlob falhou'))), 'image/png'),
    );
  if (E.nevoaMudou || !m.nevoa) {
    E.nevoaMudou = false;
    try {
      m.nevoa = await png(CAMADAS.nevoa.canvas);
    } catch (e) {
      E.nevoaMudou = true;
      throw e;
    }
  }
  if (E.memoriaMudou || !m.memoria) {
    E.memoriaMudou = false;
    try {
      m.memoria = await png(CAMADAS.memoria.canvas);
    } catch (e) {
      E.memoriaMudou = true;
      throw e;
    }
  }
}

async function persistir(ids: string[], avisarNuvem = true): Promise<boolean> {
  try {
    await gravar('meta', { order: ordem, current: atual, tokens: fotos() } satisfies Meta);
    for (const id of ids) {
      const m = MAPAS.get(id);
      if (!m) continue;
      // Blobs grandes em chaves próprias, gravados só quando são novos (a imagem quase nunca muda).
      if (m.salvoImagem !== m.imagem) {
        await gravar('img_' + id, m.imagem);
        m.salvoImagem = m.imagem;
      }
      if (m.nevoa && m.salvoNevoa !== m.nevoa) {
        await gravar('fog_' + id, m.nevoa);
        m.salvoNevoa = m.nevoa;
      }
      if (m.memoria && m.salvoMemoria !== m.memoria) {
        await gravar('seen_' + id, m.memoria);
        m.salvoMemoria = m.memoria;
      }
      await gravar('m_' + id, { id, name: m.nome, v: 2, ...m.estado } satisfies RegistroDeMapa);
    }
    status('✓ salvo às ' + relogio());
    if (avisarNuvem) for (const id of ids) observador?.({ tipo: 'salvo', id });
    const f = JSON.stringify(fotos());
    if (fotosGravadas !== null && f !== fotosGravadas && avisarNuvem)
      observador?.({ tipo: 'fotos' });
    fotosGravadas = f;
    return true;
  } catch (e) {
    status('⚠ não foi possível salvar: ' + ((e as Error)?.message ?? String(e)));
    return false;
  }
}

/** Lê de volta o que foi gravado e compara com o que está na tela. */
async function conferirGravado(id: string): Promise<boolean> {
  const m = MAPAS.get(id);
  const r = await ler<RegistroDeMapa>('m_' + id);
  const meta = await ler<Meta>('meta');
  if (!m || !r || !meta || meta.current !== id) return false;
  const igual = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  return (
    igual(r.walls, m.estado.walls) &&
    igual(r.tokPos, m.estado.tokPos) &&
    igual(r.crit, m.estado.crit) &&
    igual(r.grid, m.estado.grid) &&
    igual(meta.tokens ?? [], fotos()) &&
    !!(await ler<Blob>('img_' + id))
  );
}

export async function salvar(manual: boolean): Promise<boolean> {
  if (!E.mapa || !atual) {
    if (manual) avisar('Abra um mapa antes de salvar.');
    return false;
  }
  try {
    await guardarAtual();
  } catch (e) {
    status('⚠ não foi possível preparar o salvamento: ' + (e as Error).message);
    if (manual) avisar('Não consegui salvar.');
    return false;
  }
  let ok = await persistir([atual]);
  if (ok && manual) {
    ok = await conferirGravado(atual).catch(() => false);
    if (!ok)
      status('⚠ o navegador não confirmou o salvamento. Use ⬇ Todos para guardar um backup.');
  }
  if (ok) {
    pendente = false;
    $('saveNow').classList.remove('dirty');
  }
  if (manual)
    avisar(
      ok
        ? 'Salvo no navegador às ' + relogio() + '.'
        : 'Não consegui salvar no navegador. Use ⬇ Todos para guardar um backup agora.',
    );
  return ok;
}

/** Algo mudou: salva sozinho em 700 ms. */
export function salvarEmBreve(): void {
  pendente = true;
  $('saveNow').classList.add('dirty');
  clearTimeout(tempoSalvar);
  status('● alterações ainda não salvas');
  tempoSalvar = window.setTimeout(() => void salvar(false), 700);
}

/* ---------- lista ---------- */

function atualizarLista(): void {
  const opcoes = ordem.map(
    (id) =>
      `<option value="${esc(id)}"${id === atual ? ' selected' : ''}>${esc(MAPAS.get(id)!.nome)}</option>`,
  );
  // Nenhum mapa aberto (ex.: campanha recém-baixada ou import às cegas): a escolha precisa ser explícita.
  if (ordem.length && !atual)
    opcoes.unshift('<option value="" selected disabled>— escolha um mapa —</option>');
  lista('mapSel').innerHTML = ordem.length ? opcoes.join('') : '<option>(nenhum mapa)</option>';
  const vazio = !ordem.length;
  lista('mapSel').disabled = vazio;
  botao('mapRen').disabled = vazio;
  botao('mapDel').disabled = vazio;
}

async function trocarMapa(id: string): Promise<void> {
  const m = MAPAS.get(id);
  if (trocando || id === atual || !m) return;
  trocando = true;
  lista('mapSel').disabled = true;
  clearTimeout(tempoSalvar);
  try {
    if (atual && E.mapa) {
      await guardarAtual();
      await persistir([atual]);
    }
    atual = id;
    await abrirMapa(m);
    await persistir([]);
  } finally {
    trocando = false;
    atualizarLista();
  }
}

const ehImagem = (f: File): boolean => /^image\//.test(f.type);

export async function adicionarMapas(arquivos: File[]): Promise<void> {
  const imagens = arquivos.filter(ehImagem);
  if (!imagens.length) return;
  const novos: string[] = [];
  for (const f of imagens) {
    const id = novoId();
    MAPAS.set(id, {
      id,
      nome: (f.name || 'Mapa').replace(/\.[^.]+$/, ''),
      imagem: new Blob([await f.arrayBuffer()], { type: f.type }),
      nevoa: null,
      memoria: null,
      estado: { walls: [], tokPos: null, crit: [], grid: null },
    });
    ordem.push(id);
    novos.push(id);
    await persistir([id]);
  }
  atualizarLista();
  await trocarMapa(novos[0]!);
  avisar(
    imagens.length === 1
      ? 'Mapa adicionado. A névoa cobre tudo: use o pincel para revelar.'
      : `${imagens.length} mapas adicionados. Use a lista para trocar de mapa.`,
  );
}

async function renomear(): Promise<void> {
  if (trocando) return; // no meio de uma troca de mapa, "o mapa atual" ainda não é o da tela
  const m = atual ? MAPAS.get(atual) : undefined;
  if (!m) return;
  const n = prompt('Nome do mapa:', m.nome);
  if (n === null || !n.trim()) return;
  m.nome = n.trim();
  atualizarLista();
  await persistir([m.id]);
}

async function remover(): Promise<void> {
  if (trocando) return; // no meio de uma troca de mapa, "o mapa atual" ainda não é o da tela
  const m = atual ? MAPAS.get(atual) : undefined;
  if (
    !m ||
    !confirm(`Remover o mapa "${m.nome}" da lista? A névoa e as paredes dele serão perdidas.`)
  )
    return;
  await removerLocal(m.id);
  observador?.({ tipo: 'apagado', id: m.id });
}

/** Tira o mapa da lista e do banco local (sem perguntar e sem avisar a nuvem). */
export async function removerLocal(id: string): Promise<void> {
  ordem = ordem.filter((x) => x !== id);
  MAPAS.delete(id);
  try {
    for (const k of ['m_', 'img_', 'fog_', 'seen_']) await apagar(k + id);
  } catch {
    /* o registro já não existia */
  }
  if (atual !== id) {
    atualizarLista();
    await persistir([], false);
    return;
  }
  atual = null;
  if (ordem.length) {
    await trocarMapa(ordem[0]!);
    return;
  }
  fecharMapa();
  atualizarLista();
  await persistir([], false);
}

/** Deixa o editor sem mapa aberto. */
function fecharMapa(): void {
  E.mapa?.close();
  E.mapa = null;
  E.largura = E.altura = 0;
  E.paredes = [];
  E.objetos = [];
  E.luzes = [];
  E.pins = [];
  E.pinSelecionado = null;
  E.criaturas = [];
  renderizarCriaturas();
  renderizarLuzes();
  renderizarPins();
  desfazer.limpar();
  atualizarDesfazer();
  $('drop').style.display = 'flex';
  redesenhar();
}

/* ---------- exportar e importar ---------- */

function baixar(blob: Blob, nome: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function exportar(todos: boolean): Promise<void> {
  const ids = todos ? ordem.slice() : atual ? [atual] : [];
  if (!ids.length) {
    avisar('Não há mapas para exportar.');
    return;
  }
  try {
    await guardarAtual();
    const mapas = ids.map((id) => MAPAS.get(id)!).filter(Boolean);
    const blob = montarArquivoNevoa({ fotos: fotos(), mapas });
    const dia = new Date().toISOString().slice(0, 10);
    const nome = todos
      ? `nevoa-todos-os-mapas-${dia}`
      : `nevoa-${MAPAS.get(atual!)!.nome.replace(/[^\w-]+/g, '_')}`;
    baixar(blob, nome + '.nevoa');
    avisar(ids.length + (ids.length === 1 ? ' mapa exportado.' : ' mapas exportados.'));
  } catch {
    alert('Não consegui gerar o arquivo de exportação.');
  }
}

/** Resumo do arquivo, sem mostrar nenhum mapa. */
export function resumoDoImport(
  c: { fotos: (string | null)[]; mapas: MapaGuardado[] },
  bytes: number,
): string {
  const soma = (f: (m: MapaGuardado) => number): number => c.mapas.reduce((t, m) => t + f(m), 0);
  const linhas = [
    `Importar ${c.mapas.length} mapa(s)${espacoDeCampanha ? ' para a campanha' : ''}?`,
    '',
    `Paredes e portas: ${soma((m) => m.estado.walls.length)}`,
    `Criaturas: ${soma((m) => m.estado.crit.length)}`,
    `Notas: ${soma((m) => m.estado.grid?.pins?.length ?? 0)}`,
    `Luzes: ${soma((m) => m.estado.grid?.lights?.length ?? 0)}`,
    `Fotos de jogador: ${c.fotos.filter(Boolean).length}`,
    `Tamanho: ${(bytes / 1024 / 1024).toFixed(1)} MB`,
  ];
  if (espacoDeCampanha)
    linhas.push('', 'Nenhum mapa será aberto: escolha na lista quando quiser ver.');
  return linhas.join('\n');
}

async function importar(arquivo: File): Promise<void> {
  try {
    const conteudo = await lerArquivoNevoa(arquivo);
    // Conferência às cegas (docs/arquitetura-cloud.md, B-1): só números, nada é desenhado.
    if (!confirm(resumoDoImport(conteudo, arquivo.size))) return;
    const adicionados: string[] = [];
    for (const m of conteudo.mapas) {
      const id = m.id && !MAPAS.has(m.id) ? m.id : novoId();
      // Copia os blobs: um pedaço de File deixa de valer se o arquivo mudar no disco.
      const copia = async (b: Blob | null): Promise<Blob | null> =>
        b ? new Blob([await b.arrayBuffer()], { type: b.type }) : null;
      MAPAS.set(id, {
        ...m,
        id,
        imagem: (await copia(m.imagem))!,
        nevoa: await copia(m.nevoa),
        memoria: await copia(m.memoria),
      });
      ordem.push(id);
      adicionados.push(id);
      await persistir([id]);
    }
    let restauradas = 0; // fotos dos jogadores: só nos espaços vazios
    for (let i = 0; i < JOGADORES; i++) {
      const d = conteudo.fotos[i];
      if (E.jogadores[i] || !d) continue;
      const img = await carregarImagem(d);
      if (!img) continue;
      E.jogadores[i] = { img, data: d, x: E.largura / 2, y: E.altura / 2 };
      restauradas++;
    }
    if (restauradas) renderizarSlots();
    atualizarLista();
    if (!atual && adicionados.length && !espacoDeCampanha) await trocarMapa(adicionados[0]!);
    else await persistir([]);
    avisar(
      adicionados.length +
        (adicionados.length === 1 ? ' mapa importado' : ' mapas importados') +
        (restauradas ? ` e ${restauradas} foto(s) de jogador restaurada(s)` : '') +
        '.',
    );
  } catch (e) {
    alert(
      e instanceof ArquivoNevoaInvalido
        ? 'Esse arquivo não parece uma exportação desta ferramenta (.nevoa).'
        : 'Não consegui importar esse arquivo.',
    );
  }
}

/* ---------- início ---------- */

async function restaurarFotos(lista: (string | null)[]): Promise<void> {
  for (let i = 0; i < JOGADORES; i++) {
    E.jogadores[i] = null;
    const data = lista[i];
    if (!data) continue;
    const img = await carregarImagem(data);
    if (img) E.jogadores[i] = { img, data, x: 0, y: 0 };
  }
  renderizarSlots();
}

export async function restaurarSessao(): Promise<void> {
  try {
    const meta = await ler<Meta>('meta');
    if (!meta) return;
    for (const id of meta.order ?? []) {
      const r = await ler<RegistroDeMapa>('m_' + id);
      const imagem = await ler<Blob>('img_' + id);
      if (!r || !imagem) continue;
      const nevoa = (await ler<Blob>('fog_' + id)) ?? null;
      const memoria = (await ler<Blob>('seen_' + id)) ?? null;
      MAPAS.set(id, {
        id,
        nome: r.name,
        imagem,
        nevoa,
        memoria,
        estado: {
          walls: r.walls ?? [],
          tokPos: r.tokPos ?? null,
          crit: r.crit ?? [],
          grid: r.grid ?? null,
        },
        // Já está salvo: não regravar.
        salvoImagem: imagem,
        ...(nevoa ? { salvoNevoa: nevoa } : {}),
        ...(memoria ? { salvoMemoria: memoria } : {}),
      });
      ordem.push(id);
    }
    await restaurarFotos(meta.tokens ?? []);
    atual = meta.current && MAPAS.has(meta.current) ? meta.current : (ordem[0] ?? null);
    const m = atual ? MAPAS.get(atual) : undefined;
    if (m) {
      await abrirMapa(m);
      status('✓ sessão anterior restaurada');
    }
  } finally {
    atualizarLista();
  }
}

/** Grava a lista de fotos dos jogadores (sem mexer nos mapas). */
export const salvarMeta = (): Promise<boolean> => persistir([]);

export function ligarMapas(): void {
  const arquivo = entrada('file');
  arquivo.onchange = () => {
    void adicionarMapas([...(arquivo.files ?? [])]);
    arquivo.value = '';
  };
  const palco = $('stage');
  palco.addEventListener('dragover', (e) => {
    e.preventDefault();
    palco.classList.add('over');
  });
  palco.addEventListener('dragleave', () => palco.classList.remove('over'));
  palco.addEventListener('drop', (e) => {
    e.preventDefault();
    palco.classList.remove('over');
    void adicionarMapas([...(e.dataTransfer?.files ?? [])]);
  });
  lista('mapSel').onchange = () => void trocarMapa(lista('mapSel').value);
  botao('mapRen').onclick = () => void renomear();
  botao('mapDel').onclick = () => void remover();
  botao('expOne').onclick = () => void exportar(false);
  botao('expAll').onclick = () => void exportar(true);
  const imp = entrada('impFile');
  botao('impBtn').onclick = () => imp.click();
  imp.onchange = () => {
    const f = imp.files?.[0];
    imp.value = '';
    if (f) void importar(f);
  };
  botao('saveNow').onclick = () => {
    clearTimeout(tempoSalvar);
    status('salvando…');
    void salvar(true);
  };
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      botao('saveNow').click();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && pendente) {
      clearTimeout(tempoSalvar);
      void salvar(false);
    }
  });
  addEventListener('pagehide', () => {
    if (pendente) void salvar(false);
  });
}

/** Imagem do mapa aberto (para a transmissão ao vivo). */
export const imagemDoMapaAtual = (): Blob | null =>
  atual ? (MAPAS.get(atual)?.imagem ?? null) : null;

/* ---------- para a sincronização com a nuvem (fase 3) ---------- */

export const idsDosMapas = (): string[] => [...ordem];
export const mapaGuardado = (id: string): MapaGuardado | null => MAPAS.get(id) ?? null;
export const mapaAberto = (): string | null => atual;

/** Guarda (ou substitui) um mapa vindo da nuvem. Se ele estiver aberto, reabre com a versão nova. */
export async function guardarDaNuvem(m: MapaGuardado): Promise<void> {
  const existente = MAPAS.has(m.id);
  MAPAS.set(m.id, { ...m });
  if (!existente) ordem.push(m.id);
  await persistir([m.id], false);
  if (atual === m.id) await abrirMapa(MAPAS.get(m.id)!);
  atualizarLista();
}

/** Troca as fotos dos jogadores pelas da nuvem, mantendo a posição dos tokens no mapa aberto. */
export async function definirFotos(lista: (string | null)[]): Promise<void> {
  for (let i = 0; i < JOGADORES; i++) {
    const data = lista[i] ?? null;
    const t = E.jogadores[i];
    if (!data) {
      E.jogadores[i] = null;
      continue;
    }
    if (t?.data === data) continue;
    const img = await carregarImagem(data);
    if (!img) continue;
    E.jogadores[i] = t ? { ...t, img, data } : { img, data, x: E.largura / 2, y: E.altura / 2 };
  }
  renderizarSlots();
  redesenhar();
  await persistir([], false);
}

export const fotosDosJogadores = fotos;

/** Esvazia o editor e carrega o espaço atual do banco (depois de `usarBanco`). */
export async function recarregarEspaco(): Promise<void> {
  clearTimeout(tempoSalvar);
  if (pendente && atual) await salvar(false);
  MAPAS.clear();
  ordem = [];
  atual = null;
  fotosGravadas = null;
  fecharMapa();
  for (let i = 0; i < JOGADORES; i++) E.jogadores[i] = null;
  renderizarSlots();
  status('');
  await restaurarSessao();
  fotosGravadas = JSON.stringify(fotos());
}
