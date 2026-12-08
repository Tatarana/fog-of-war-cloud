/**
 * Página de conta (fase 2): entrar, ver e criar campanhas, convidar pessoas e aceitar convites.
 * Link de convite: /conta.html?convite=<token>.
 */
import { renderSVG } from 'uqr';
import type {
  CampanhaResumo,
  InfoConvite,
  Membro,
  RespostaConvite,
  RespostaEu,
  UsuarioDev,
} from '../../shared/api';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Elemento não encontrado: #${id}`);
  return el as T;
};

/** Cria um elemento com texto (nunca HTML), para não interpretar nomes vindos da API. */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  texto = '',
  classe = '',
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (texto) e.textContent = texto;
  if (classe) e.className = classe;
  return e;
}

class ErroApi extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

async function api<T>(caminho: string, metodo = 'GET', corpo?: unknown): Promise<T> {
  const r = await fetch(caminho, {
    method: metodo,
    credentials: 'same-origin',
    headers: corpo !== undefined ? { 'Content-Type': 'application/json' } : {},
    ...(corpo !== undefined ? { body: JSON.stringify(corpo) } : {}),
  });
  if (r.status === 204) return undefined as T;
  const dados = (await r.json().catch(() => ({}))) as T & { erro?: string };
  if (!r.ok) throw new ErroApi(r.status, dados.erro ?? `HTTP ${r.status}`);
  return dados;
}

function avisar(texto: string | null): void {
  const a = $('aviso');
  a.hidden = !texto;
  a.textContent = texto ?? '';
}

const NOME_PAPEL: Record<string, string> = { dono: 'dono', mestre: 'mestre', jogador: 'jogador' };
const tokenDoConvite = (): string | null => new URLSearchParams(location.search).get('convite');

/* ---------- entrar ---------- */

async function mostrarEntrada(): Promise<void> {
  $('entrar').hidden = false;
  const google = $<HTMLButtonElement>('google');
  try {
    const p = await api<{ google: boolean }>('/api/auth/provedores');
    google.disabled = !p.google;
    $('googleOff').hidden = p.google;
  } catch {
    $('googleOff').hidden = false;
  }
  google.onclick = () => {
    // Volta para esta mesma página (com o convite, se houver) depois do login.
    const volta = location.pathname + location.search;
    location.href = `/api/auth/google?volta=${encodeURIComponent(volta)}`;
  };
  try {
    const usuarios = await api<UsuarioDev[]>('/api/auth/dev');
    const caixa = $('devUsuarios');
    caixa.replaceChildren(
      ...usuarios.map((u) => {
        const b = el('button', `${u.nome} (${u.email})`);
        b.onclick = async () => {
          b.disabled = true;
          try {
            await api('/api/auth/dev/entrar', 'POST', { email: u.email });
            location.reload();
          } catch (e) {
            avisar((e as Error).message);
            b.disabled = false;
          }
        };
        return b;
      }),
    );
    $('dev').hidden = !usuarios.length;
  } catch {
    // Fora do ambiente local a rota não existe: só o Google.
  }
}

/* ---------- convite ---------- */

async function mostrarConvite(token: string): Promise<void> {
  const sec = $('convite');
  sec.hidden = false;
  try {
    const c = await api<InfoConvite>(`/api/convites/${encodeURIComponent(token)}`);
    const validade = new Date(c.expiraEm).toLocaleDateString('pt-BR');
    $('conviteTexto').textContent = c.jaMembro
      ? `Você já participa de "${c.campanha.nome}".`
      : `Você foi convidado para "${c.campanha.nome}" como ${NOME_PAPEL[c.papel]}. Válido até ${validade}.`;
    const b = $<HTMLButtonElement>('aceitar');
    b.hidden = c.jaMembro;
    b.onclick = async () => {
      b.disabled = true;
      try {
        await api(`/api/convites/${encodeURIComponent(token)}/aceitar`, 'POST');
        history.replaceState(null, '', '/conta.html');
        location.reload();
      } catch (e) {
        avisar((e as Error).message);
        b.disabled = false;
      }
    };
  } catch (e) {
    $('conviteTexto').textContent =
      e instanceof ErroApi && e.status === 404
        ? 'Este convite é inválido, expirou ou já foi usado.'
        : (e as Error).message;
    $('aceitar').hidden = true;
  }
}

/* ---------- campanhas ---------- */

function linkDeConvite(token: string): string {
  return `${location.origin}/conta.html?convite=${encodeURIComponent(token)}`;
}

async function convidar(
  c: CampanhaResumo,
  papel: 'mestre' | 'jogador',
  destino: HTMLElement,
): Promise<void> {
  try {
    const r = await api<RespostaConvite>(`/api/campanhas/${c.id}/convites`, 'POST', { papel });
    const link = linkDeConvite(r.token);
    const validade = new Date(r.expiraEm).toLocaleDateString('pt-BR');
    const caixa = el('div');
    const texto = el(
      'p',
      `Convite de ${papel} (1 uso, até ${validade}). Envie este link à pessoa:`,
      'mut',
    );
    const l = el('div', link, 'link');
    const copiar = el('button', 'Copiar link');
    copiar.onclick = async () => {
      await navigator.clipboard.writeText(link);
      copiar.textContent = 'Copiado ✓';
    };
    caixa.append(texto, l, copiar);
    destino.replaceChildren(caixa);
  } catch (e) {
    avisar((e as Error).message);
  }
}

async function carregarMembros(c: CampanhaResumo, destino: HTMLElement): Promise<void> {
  const membros = await api<Membro[]>(`/api/campanhas/${c.id}/membros`);
  const ul = el('ul', '', 'membros');
  for (const m of membros) {
    const li = el('li', `${m.nome} · ${m.email} · ${NOME_PAPEL[m.papel]}`);
    if (c.papel === 'dono' && m.papel !== 'dono') {
      const rem = el('button', 'remover');
      rem.onclick = async () => {
        if (!confirm(`Remover ${m.nome} da campanha?`)) return;
        try {
          await api(`/api/campanhas/${c.id}/membros/${m.usuarioId}`, 'DELETE');
          await carregarMembros(c, destino);
        } catch (e) {
          avisar((e as Error).message);
        }
      };
      li.append(rem);
    }
    ul.append(li);
  }
  destino.replaceChildren(el('h3', 'Membros'), ul);
}

/* ---------- telas e link aberto ---------- */

interface ListaTelas {
  telas: { id: string; nome: string; ultimoAcesso: number | null }[];
  linkAberto: boolean;
}

/** QR code (SVG gerado pela biblioteca a partir do texto). */
function qr(texto: string): HTMLDivElement {
  const d = el('div', '', 'qr');
  d.innerHTML = renderSVG(texto, { border: 2 });
  return d;
}

function mostrarLink(token: string, destino: HTMLElement): void {
  const link = `${location.origin}/tela.html#link=${token}`;
  const copiar = el('button', 'Copiar link');
  copiar.onclick = async () => {
    await navigator.clipboard.writeText(link);
    copiar.textContent = 'Copiado ✓';
  };
  destino.replaceChildren(
    el(
      'p',
      'Abra este link (ou o QR code) na TV. Quem tiver o link vê o mapa, como as telas pareadas.',
      'mut',
    ),
    el('div', link, 'link'),
    copiar,
    qr(link),
  );
}

async function carregarTelas(c: CampanhaResumo, destino: HTMLElement): Promise<void> {
  const dados = await api<ListaTelas>(`/api/campanhas/${c.id}/telas`);
  const ul = el('ul', '', 'membros');
  for (const t of dados.telas) {
    const visto = t.ultimoAcesso ? new Date(t.ultimoAcesso).toLocaleString('pt-BR') : 'nunca';
    const li = el('li', `${t.nome} · último acesso: ${visto}`);
    const rem = el('button', 'desconectar');
    rem.onclick = async () => {
      if (!confirm(`Desconectar a tela "${t.nome}"? Ela precisará ser pareada de novo.`)) return;
      try {
        await api(`/api/campanhas/${c.id}/telas/${t.id}`, 'DELETE');
        await carregarTelas(c, destino);
      } catch (e) {
        avisar((e as Error).message);
      }
    };
    li.append(rem);
    ul.append(li);
  }
  if (!dados.telas.length) ul.append(el('li', 'Nenhuma tela pareada.', 'mut'));

  // Parear: o código aparece na TV (abra /tela.html nela).
  const form = el('form', '', 'linha');
  const codigo = el('input');
  codigo.placeholder = 'Código da TV (6 dígitos)';
  codigo.inputMode = 'numeric';
  codigo.maxLength = 7;
  const nome = el('input');
  nome.placeholder = 'Nome (ex.: TV da sala)';
  nome.maxLength = 40;
  form.append(codigo, nome, el('button', 'Parear'));
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/campanhas/${c.id}/telas`, 'POST', { codigo: codigo.value, nome: nome.value });
      await carregarTelas(c, destino);
    } catch (erro) {
      avisar((erro as Error).message);
    }
  };

  // Link aberto (emergência).
  const linkInfo = el('div');
  const linha = el('div', '', 'linha');
  const estadoLink = el(
    'span',
    dados.linkAberto ? 'Link aberto: LIGADO' : 'Link aberto: desligado',
    dados.linkAberto ? 'alerta' : 'mut',
  );
  const alternar = async (ligado: boolean): Promise<void> => {
    try {
      const r = await api<{ token: string | null }>(`/api/campanhas/${c.id}/link-aberto`, 'POST', {
        ligado,
      });
      await carregarTelas(c, destino);
      if (r.token) mostrarLink(r.token, destino.querySelector<HTMLElement>('.link-info')!);
    } catch (e) {
      avisar((e as Error).message);
    }
  };
  const ligar = el('button', dados.linkAberto ? 'Gerar novo link' : 'Ligar link aberto');
  ligar.title =
    'Emergência: libera qualquer aparelho com o link, sem pareamento. Gerar outro derruba o anterior.';
  ligar.onclick = () => void alternar(true);
  linha.append(estadoLink, ligar);
  if (dados.linkAberto) {
    const desligar = el('button', 'Desligar');
    desligar.onclick = () => void alternar(false);
    linha.append(desligar);
  }
  linkInfo.className = 'link-info';
  destino.replaceChildren(
    el('h3', 'Telas'),
    ul,
    el('p', 'Na TV, abra /tela.html: ela mostra um código para digitar aqui.', 'mut'),
    form,
    linha,
    linkInfo,
  );
}

/** /conta.html?parear=<código>: vindo do QR code da TV. */
function mostrarPareamento(eu: RespostaEu, codigo: string): void {
  const minhas = eu.campanhas.filter((c) => c.papel !== 'jogador');
  if (!minhas.length) return;
  $('parearSec').hidden = false;
  $('parearCodigo').textContent = codigo;
  const sel = $<HTMLSelectElement>('parearCampanha');
  sel.replaceChildren(
    ...minhas.map((c) => {
      const o = el('option', c.nome);
      o.value = c.id;
      return o;
    }),
  );
  const b = $<HTMLButtonElement>('parearOk');
  b.onclick = async () => {
    b.disabled = true;
    try {
      await api(`/api/campanhas/${sel.value}/telas`, 'POST', {
        codigo,
        nome: $<HTMLInputElement>('parearNome').value,
      });
      history.replaceState(null, '', '/conta.html');
      $('parearSec').hidden = true;
      avisar(null);
      alert('Tela pareada. Ela já pode receber a transmissão.');
    } catch (e) {
      avisar((e as Error).message);
      b.disabled = false;
    }
  };
}

function cartao(c: CampanhaResumo): HTMLLIElement {
  const li = el('li', '', 'campanha');
  const topo = el('div', '', 'topo');
  const titulo = el('strong', c.nome);
  topo.append(titulo, el('span', NOME_PAPEL[c.papel], 'papel'));
  li.append(topo);
  const ver = el('a', '👁 Ver ao vivo', 'acao');
  ver.href = `/ver.html?campanha=${encodeURIComponent(c.id)}`;
  li.append(ver);
  if (c.papel === 'jogador') return li;

  const det = el('div', '', 'detalhes');
  const acoes = el('div', '', 'linha');
  const resultado = el('div');
  const membros = el('div');
  const bj = el('button', 'Convidar jogador');
  bj.onclick = () => void convidar(c, 'jogador', resultado);
  acoes.append(bj);
  if (c.papel === 'dono') {
    const bm = el('button', 'Convidar mestre');
    bm.onclick = () => void convidar(c, 'mestre', resultado);
    acoes.append(bm);
  }
  const bv = el('button', 'Ver membros');
  bv.onclick = () => void carregarMembros(c, membros).catch((e: Error) => avisar(e.message));
  acoes.append(bv);
  const telas = el('div');
  const bt = el('button', 'Telas');
  bt.onclick = () => void carregarTelas(c, telas).catch((e: Error) => avisar(e.message));
  acoes.append(bt);
  det.append(acoes, resultado, membros, telas);
  li.append(det);
  return li;
}

function mostrarCampanhas(eu: RespostaEu): void {
  $('campanhas').hidden = false;
  $('lista').replaceChildren(...eu.campanhas.map(cartao));
  $('vazio').hidden = eu.campanhas.length > 0;
  const form = $<HTMLFormElement>('nova');
  form.hidden = !eu.podeCriarCampanha;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const nome = $<HTMLInputElement>('novaNome').value;
    try {
      await api('/api/campanhas', 'POST', { nome });
      location.reload();
    } catch (erro) {
      avisar((erro as Error).message);
    }
  };
}

/* ---------- início ---------- */

async function iniciar(): Promise<void> {
  const params = new URLSearchParams(location.search);
  if (params.get('erro') === 'google') {
    avisar('Não foi possível entrar com o Google. Tente de novo.');
    params.delete('erro');
    history.replaceState(null, '', location.pathname + (params.size ? `?${params}` : ''));
  }
  let eu: RespostaEu;
  try {
    eu = await api<RespostaEu>('/api/eu');
  } catch (e) {
    if (e instanceof ErroApi && e.status === 401) {
      if (tokenDoConvite()) avisar('Entre para aceitar o convite.');
      await mostrarEntrada();
      return;
    }
    avisar(`Não consegui falar com o servidor: ${(e as Error).message}`);
    return;
  }
  $('quem').hidden = false;
  $('nome').textContent = eu.usuario.nome;
  $('sair').onclick = async () => {
    await api('/api/sair', 'POST').catch(() => undefined);
    location.reload();
  };
  const token = tokenDoConvite();
  if (token) await mostrarConvite(token);
  const parear = new URLSearchParams(location.search).get('parear');
  if (parear && /^\d{6}$/.test(parear)) mostrarPareamento(eu, parear);
  mostrarCampanhas(eu);
}

void iniciar();
