/**
 * Telas (TVs e monitores), docs/arquitetura-cloud.md §2.2 e §5.1.
 *
 * Pareamento:
 * 1. A TV gera um token aleatório (só dela), envia o token e recebe um código de 6 dígitos (10 min).
 *    O banco guarda só o hash do token.
 * 2. O mestre digita o código e dá um nome à tela: a tela passa a existir, presa à campanha.
 * 3. A TV usa o token para saber se já foi pareada e para entrar na sala ao vivo.
 *
 * Link aberto (emergência): o mestre liga e recebe um link com um token novo; qualquer aparelho com o link
 * assiste. Desligar, ou gerar outro link, derruba quem entrou pelo link antigo. Telas pareadas valem nos dois modos.
 *
 * O token nunca vai na URL: nas requisições HTTP vai em `Authorization: Bearer`, e no WebSocket no
 * subprotocolo (`Sec-WebSocket-Protocol: nevoa, <token>`), que o navegador envia como header.
 */
import type { Usuario } from '../shared/api';
import { HASH_VALIDO } from '../shared/protocolo';
import { exigirPapel, ID_VALIDO } from './campanhas';
import { TOKEN_VALIDO, sha256, tokenAleatorio } from './cripto';
import { sqlEvento } from './eventos';
import { ErroHttp, erro, json, lerJson } from './http';
import { HEADER_PAPEL, HEADER_PROTOCOLO, HEADER_TELA } from './mesa';
import { servirImagem } from './ao-vivo';

export const VALIDADE_CODIGO = 10 * 60 * 1000;
export const SUBPROTOCOLO = 'nevoa';

/* ---------- identificação pelo token ---------- */

export type Identidade =
  | { tipo: 'tela'; telaId: string; nome: string; campanhaId: string; campanhaNome: string }
  | { tipo: 'link'; campanhaId: string; campanhaNome: string }
  | { tipo: 'pendente' };

/** Token da tela em `Authorization: Bearer` ou no subprotocolo do WebSocket. */
export function tokenDaRequisicao(req: Request): string | null {
  const auth = req.headers.get('Authorization');
  if (auth?.startsWith('Bearer ')) {
    const t = auth.slice(7).trim();
    return TOKEN_VALIDO.test(t) ? t : null;
  }
  const protocolos = (req.headers.get('Sec-WebSocket-Protocol') ?? '')
    .split(',')
    .map((p) => p.trim());
  if (protocolos[0] !== SUBPROTOCOLO) return null;
  const t = protocolos[1] ?? '';
  return TOKEN_VALIDO.test(t) ? t : null;
}

export async function identificar(env: Env, token: string): Promise<Identidade | null> {
  const hash = await sha256(token);
  const tela = await env.DB.prepare(
    `SELECT t.id, t.nome, t.campanha_id, c.nome AS campanha_nome
       FROM telas t JOIN campanhas c ON c.id = t.campanha_id
      WHERE t.token_hash = ? AND t.revogada = 0`,
  )
    .bind(hash)
    .first<{ id: string; nome: string; campanha_id: string; campanha_nome: string }>();
  if (tela)
    return {
      tipo: 'tela',
      telaId: tela.id,
      nome: tela.nome,
      campanhaId: tela.campanha_id,
      campanhaNome: tela.campanha_nome,
    };
  const link = await env.DB.prepare(
    "SELECT id, nome FROM campanhas WHERE link_aberto_hash = ? AND modo_telas = 'link_aberto'",
  )
    .bind(hash)
    .first<{ id: string; nome: string }>();
  if (link) return { tipo: 'link', campanhaId: link.id, campanhaNome: link.nome };
  const pendente = await env.DB.prepare(
    'SELECT 1 AS ok FROM pareamentos WHERE token_hash = ? AND expira_em > ?',
  )
    .bind(hash, Date.now())
    .first();
  return pendente ? { tipo: 'pendente' } : null;
}

async function exigirTela(
  env: Env,
  req: Request,
): Promise<Exclude<Identidade, { tipo: 'pendente' }>> {
  const token = tokenDaRequisicao(req);
  const id = token ? await identificar(env, token) : null;
  if (!id || id.tipo === 'pendente') throw new ErroHttp(401, 'Tela não autorizada.');
  return id;
}

/* ---------- lado da TV ---------- */

/** Código de 6 dígitos, sem viés. */
function novoCodigo(): string {
  const n = new Uint32Array(1);
  do crypto.getRandomValues(n);
  while (n[0]! >= 4_294_000_000); // múltiplo de 1.000.000 abaixo de 2^32
  return String(n[0]! % 1_000_000).padStart(6, '0');
}

/** POST /api/telas/pareamentos { token } → { codigo, expiraEm } */
export async function iniciarPareamento(env: Env, req: Request): Promise<Response> {
  const { token } = await lerJson<{ token: string }>(req);
  if (typeof token !== 'string' || !TOKEN_VALIDO.test(token))
    throw new ErroHttp(400, 'Token inválido.');
  const hash = await sha256(token);
  const agora = Date.now();
  // Limpa códigos vencidos e um pedido anterior desta mesma TV.
  await env.DB.batch([
    env.DB.prepare('DELETE FROM pareamentos WHERE expira_em <= ? OR token_hash = ?').bind(
      agora,
      hash,
    ),
  ]);
  const jaUsado = await env.DB.prepare('SELECT 1 AS ok FROM telas WHERE token_hash = ?')
    .bind(hash)
    .first();
  if (jaUsado) throw new ErroHttp(409, 'Esta tela já está pareada.');
  const expiraEm = agora + VALIDADE_CODIGO;
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const codigo = novoCodigo();
    const r = await env.DB.prepare(
      'INSERT OR IGNORE INTO pareamentos (codigo, token_hash, criado_em, expira_em) VALUES (?, ?, ?, ?)',
    )
      .bind(codigo, hash, agora, expiraEm)
      .run();
    if (r.meta.changes) return json({ codigo, expiraEm }, 201);
  }
  throw new ErroHttp(503, 'Muitas telas pareando agora. Tente de novo.');
}

/** GET /api/telas/eu: 200 = pareada (ou link aberto), 202 = aguardando o mestre, 401 = desconhecida/revogada. */
export async function estadoDaTela(env: Env, req: Request): Promise<Response> {
  const token = tokenDaRequisicao(req);
  const id = token ? await identificar(env, token) : null;
  if (!id) return erro(401, 'Tela não autorizada.');
  if (id.tipo === 'pendente') return json({ pendente: true }, 202);
  if (id.tipo === 'tela')
    await env.DB.prepare('UPDATE telas SET ultimo_acesso = ? WHERE id = ?')
      .bind(Date.now(), id.telaId)
      .run();
  return json({
    campanha: { id: id.campanhaId, nome: id.campanhaNome },
    tela: id.tipo === 'tela' ? { id: id.telaId, nome: id.nome } : null,
  });
}

/** GET /api/telas/ao-vivo (WebSocket, token no subprotocolo) */
export async function conectarTela(env: Env, req: Request): Promise<Response> {
  if (req.headers.get('Upgrade') !== 'websocket') return erro(426, 'Esperado WebSocket.');
  const origem = req.headers.get('Origin');
  if (origem && origem !== new URL(req.url).origin) return erro(403, 'Origem não permitida.');
  const id = await exigirTela(env, req);
  const encaminhado = new Request(req);
  encaminhado.headers.set(HEADER_PAPEL, 'tela');
  encaminhado.headers.set(HEADER_TELA, id.tipo === 'tela' ? id.telaId : 'link');
  encaminhado.headers.set(HEADER_PROTOCOLO, SUBPROTOCOLO);
  return env.MESA.getByName(id.campanhaId).fetch(encaminhado);
}

/** GET /api/telas/imagens/:hash (Bearer): a imagem do frame atual da campanha da tela. */
export async function imagemParaTela(env: Env, req: Request, hash: string): Promise<Response> {
  const id = await exigirTela(env, req);
  if (!HASH_VALIDO.test(hash)) return erro(404, 'Imagem não encontrada.');
  return servirImagem(env, id.campanhaId, hash);
}

/* ---------- lado do mestre ---------- */

interface LinhaTela {
  id: string;
  nome: string;
  criadoEm: number;
  ultimoAcesso: number | null;
}

/** GET /api/campanhas/:id/telas (dono e mestre) */
export async function listarTelas(env: Env, id: string, usuario: Usuario): Promise<Response> {
  await exigirPapel(env, id, usuario, ['dono', 'mestre']);
  const [telas, c] = await Promise.all([
    env.DB.prepare(
      `SELECT id, nome, criado_em AS criadoEm, ultimo_acesso AS ultimoAcesso
         FROM telas WHERE campanha_id = ? AND revogada = 0 ORDER BY nome`,
    )
      .bind(id)
      .all<LinhaTela>(),
    env.DB.prepare('SELECT modo_telas FROM campanhas WHERE id = ?')
      .bind(id)
      .first<{ modo_telas: string }>(),
  ]);
  return json({ telas: telas.results, linkAberto: c?.modo_telas === 'link_aberto' });
}

/** POST /api/campanhas/:id/telas { codigo, nome }: confirma o pareamento. */
export async function confirmarTela(
  env: Env,
  req: Request,
  id: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, id, usuario, ['dono', 'mestre']);
  const { codigo, nome } = await lerJson<{ codigo: string; nome: string }>(req);
  const c = typeof codigo === 'string' ? codigo.replace(/\D/g, '') : '';
  if (c.length !== 6) throw new ErroHttp(400, 'O código tem 6 dígitos.');
  const n = typeof nome === 'string' ? nome.trim() : '';
  if (!n || n.length > 40) throw new ErroHttp(400, 'Dê um nome à tela (até 40 caracteres).');
  const p = await env.DB.prepare(
    'SELECT token_hash FROM pareamentos WHERE codigo = ? AND expira_em > ?',
  )
    .bind(c, Date.now())
    .first<{ token_hash: string }>();
  if (!p) throw new ErroHttp(404, 'Código não encontrado ou expirado. Confira o número na TV.');
  const telaId = crypto.randomUUID();
  const [apagado] = await env.DB.batch([
    // Apagar primeiro garante que o mesmo código não vire duas telas.
    env.DB.prepare('DELETE FROM pareamentos WHERE codigo = ? AND token_hash = ?').bind(
      c,
      p.token_hash,
    ),
  ]);
  if (!apagado?.meta.changes) throw new ErroHttp(404, 'Código não encontrado ou expirado.');
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO telas (id, campanha_id, nome, token_hash, criado_por, criado_em) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(telaId, id, n, p.token_hash, usuario.id, Date.now()),
    sqlEvento(env, {
      campanhaId: id,
      usuarioId: usuario.id,
      tipo: 'tela_pareada',
      detalhe: { telaId, nome: n },
    }),
  ]);
  return json({ id: telaId, nome: n }, 201);
}

/** DELETE /api/campanhas/:id/telas/:tela: revoga e derruba a conexão na hora. */
export async function revogarTela(
  env: Env,
  id: string,
  telaId: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, id, usuario, ['dono', 'mestre']);
  if (!ID_VALIDO.test(telaId)) throw new ErroHttp(404, 'Tela não encontrada.');
  const [r] = await env.DB.batch([
    env.DB.prepare(
      'UPDATE telas SET revogada = 1 WHERE id = ? AND campanha_id = ? AND revogada = 0',
    ).bind(telaId, id),
  ]);
  if (!r?.meta.changes) throw new ErroHttp(404, 'Tela não encontrada.');
  await env.DB.batch([
    sqlEvento(env, {
      campanhaId: id,
      usuarioId: usuario.id,
      tipo: 'tela_revogada',
      detalhe: { telaId },
    }),
  ]);
  await env.MESA.getByName(id).desconectarTela(telaId);
  return new Response(null, { status: 204 });
}

/**
 * POST /api/campanhas/:id/link-aberto { ligado }.
 * Ligar (ou ligar de novo) gera um token novo, devolvido uma única vez, e derruba quem usava o link anterior.
 */
export async function alternarLinkAberto(
  env: Env,
  req: Request,
  id: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, id, usuario, ['dono', 'mestre']);
  const { ligado } = await lerJson<{ ligado: boolean }>(req);
  if (typeof ligado !== 'boolean') throw new ErroHttp(400, 'Informe ligado: true ou false.');
  const token = ligado ? tokenAleatorio() : null;
  await env.DB.batch([
    env.DB.prepare('UPDATE campanhas SET modo_telas = ?, link_aberto_hash = ? WHERE id = ?').bind(
      ligado ? 'link_aberto' : 'pareadas',
      token ? await sha256(token) : null,
      id,
    ),
    sqlEvento(env, {
      campanhaId: id,
      usuarioId: usuario.id,
      tipo: ligado ? 'link_aberto_ligado' : 'link_aberto_desligado',
    }),
  ]);
  await env.MESA.getByName(id).desconectarLink();
  return json({ ligado, token });
}
