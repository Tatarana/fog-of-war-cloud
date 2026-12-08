/**
 * Campanhas, membros e convites (docs/arquitetura-cloud.md §5.1 e §5.2).
 *
 * - Quem não é membro de nenhuma campanha não vê nada: o login autentica, o D1 autoriza.
 * - E-mails em `ADMIN_EMAILS` podem criar campanhas e viram donos delas (bootstrap).
 * - Dono convida mestres e jogadores e remove membros; mestre convida jogadores.
 */
import type {
  CampanhaResumo,
  InfoConvite,
  Membro,
  Papel,
  PedidoConvite,
  RespostaConvite,
  RespostaEu,
  Usuario,
} from '../shared/api';
import { TOKEN_VALIDO, sha256, tokenAleatorio } from './cripto';
import { sqlEvento } from './eventos';
import { ErroHttp, json, lerJson } from './http';

export const ID_VALIDO = /^[\w-]{1,64}$/;
const DIA = 24 * 60 * 60 * 1000;

/** `ADMIN_EMAILS`: lista separada por vírgula, sem diferenciar maiúsculas. */
export const ehAdmin = (env: Pick<Env, 'ADMIN_EMAILS'>, email: string): boolean =>
  (env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(email.trim().toLowerCase());

/** Papel do usuário na campanha, ou `null` se não for membro. */
export async function papelNaCampanha(
  env: Env,
  campanhaId: string,
  usuarioId: string,
): Promise<Papel | null> {
  const m = await env.DB.prepare(
    'SELECT papel FROM membros WHERE campanha_id = ? AND usuario_id = ?',
  )
    .bind(campanhaId, usuarioId)
    .first<{ papel: Papel }>();
  return m?.papel ?? null;
}

/**
 * Exige um dos papéis. Não-membro recebe 404 (não revela que a campanha existe); membro sem o papel, 403.
 */
export async function exigirPapel(
  env: Env,
  campanhaId: string,
  usuario: Usuario,
  aceitos: readonly Papel[],
): Promise<Papel> {
  if (!ID_VALIDO.test(campanhaId)) throw new ErroHttp(404, 'Campanha não encontrada.');
  const papel = await papelNaCampanha(env, campanhaId, usuario.id);
  if (!papel) throw new ErroHttp(404, 'Campanha não encontrada.');
  if (!aceitos.includes(papel)) throw new ErroHttp(403, 'Sem permissão nesta campanha.');
  return papel;
}

/** GET /api/eu */
export async function eu(env: Env, usuario: Usuario): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.nome, m.papel FROM membros m JOIN campanhas c ON c.id = m.campanha_id
      WHERE m.usuario_id = ? ORDER BY c.nome`,
  )
    .bind(usuario.id)
    .all<CampanhaResumo>();
  return json({
    usuario,
    campanhas: results,
    podeCriarCampanha: ehAdmin(env, usuario.email),
  } satisfies RespostaEu);
}

const nomeValido = (n: unknown): string => {
  if (typeof n !== 'string' || !n.trim()) throw new ErroHttp(400, 'Informe o nome.');
  const nome = n.trim();
  if (nome.length > 80) throw new ErroHttp(400, 'Nome longo demais (máximo 80 caracteres).');
  return nome;
};

/** POST /api/campanhas { nome } */
export async function criarCampanha(env: Env, req: Request, usuario: Usuario): Promise<Response> {
  if (!ehAdmin(env, usuario.email)) throw new ErroHttp(403, 'Só administradores criam campanhas.');
  const { nome } = await lerJson<{ nome: string }>(req);
  const n = nomeValido(nome);
  const id = crypto.randomUUID();
  const agora = Date.now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO campanhas (id, nome, criado_em) VALUES (?, ?, ?)').bind(
      id,
      n,
      agora,
    ),
    env.DB.prepare(
      "INSERT INTO membros (campanha_id, usuario_id, papel, criado_em) VALUES (?, ?, 'dono', ?)",
    ).bind(id, usuario.id, agora),
    sqlEvento(env, { campanhaId: id, usuarioId: usuario.id, tipo: 'campanha_criada' }),
  ]);
  return json({ id, nome: n, papel: 'dono' } satisfies CampanhaResumo, 201);
}

/** GET /api/campanhas/:id */
export async function verCampanha(env: Env, id: string, usuario: Usuario): Promise<Response> {
  const papel = await exigirPapel(env, id, usuario, ['dono', 'mestre', 'jogador']);
  const c = await env.DB.prepare('SELECT id, nome, modo_telas FROM campanhas WHERE id = ?')
    .bind(id)
    .first<{ id: string; nome: string; modo_telas: string }>();
  if (!c) throw new ErroHttp(404, 'Campanha não encontrada.');
  return json({ id: c.id, nome: c.nome, papel, modoTelas: c.modo_telas });
}

/** GET /api/campanhas/:id/membros (dono e mestre) */
export async function listarMembros(env: Env, id: string, usuario: Usuario): Promise<Response> {
  await exigirPapel(env, id, usuario, ['dono', 'mestre']);
  const { results } = await env.DB.prepare(
    `SELECT u.id AS usuarioId, u.nome, u.email, m.papel, m.slot_jogador AS slotJogador
       FROM membros m JOIN usuarios u ON u.id = m.usuario_id
      WHERE m.campanha_id = ? ORDER BY m.papel, u.nome`,
  )
    .bind(id)
    .all<Membro>();
  return json(results);
}

/** DELETE /api/campanhas/:id/membros/:usuarioId (dono). O último dono não pode sair. */
export async function removerMembro(
  env: Env,
  id: string,
  alvo: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, id, usuario, ['dono']);
  const papelAlvo = ID_VALIDO.test(alvo) ? await papelNaCampanha(env, id, alvo) : null;
  if (!papelAlvo) throw new ErroHttp(404, 'Membro não encontrado.');
  if (papelAlvo === 'dono') {
    const donos = await env.DB.prepare(
      "SELECT count(*) AS n FROM membros WHERE campanha_id = ? AND papel = 'dono'",
    )
      .bind(id)
      .first<{ n: number }>();
    if ((donos?.n ?? 0) <= 1) throw new ErroHttp(409, 'A campanha precisa de pelo menos um dono.');
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM membros WHERE campanha_id = ? AND usuario_id = ?').bind(id, alvo),
    sqlEvento(env, {
      campanhaId: id,
      usuarioId: usuario.id,
      tipo: 'membro_removido',
      detalhe: { usuarioId: alvo, papel: papelAlvo },
    }),
  ]);
  // Derruba na hora as conexões ao vivo do membro removido (§5.3).
  await env.MESA.getByName(id).desconectarUsuario(alvo);
  return new Response(null, { status: 204 });
}

const inteiroEntre = (v: unknown, min: number, max: number, padrao: number): number => {
  if (v === undefined) return padrao;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max)
    throw new ErroHttp(400, `Valor fora do intervalo ${min}–${max}.`);
  return v;
};

/** POST /api/campanhas/:id/convites { papel, usosMax?, dias? } */
export async function criarConvite(
  env: Env,
  req: Request,
  id: string,
  usuario: Usuario,
): Promise<Response> {
  const meuPapel = await exigirPapel(env, id, usuario, ['dono', 'mestre']);
  const p = await lerJson<PedidoConvite>(req);
  if (p.papel !== 'mestre' && p.papel !== 'jogador')
    throw new ErroHttp(400, 'Papel do convite: mestre ou jogador.');
  if (p.papel === 'mestre' && meuPapel !== 'dono')
    throw new ErroHttp(403, 'Só o dono convida mestres.');
  const usosMax = inteiroEntre(p.usosMax, 1, 20, 1);
  const dias = inteiroEntre(p.dias, 1, 30, 7);
  const token = tokenAleatorio();
  const agora = Date.now();
  const expiraEm = agora + dias * DIA;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO convites (token_hash, campanha_id, papel, criado_por, criado_em, expira_em, usos_max)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(await sha256(token), id, p.papel, usuario.id, agora, expiraEm, usosMax),
    sqlEvento(env, {
      campanhaId: id,
      usuarioId: usuario.id,
      tipo: 'convite_criado',
      detalhe: { papel: p.papel, usosMax, dias },
    }),
  ]);
  return json({ token, expiraEm } satisfies RespostaConvite, 201);
}

interface LinhaConvite {
  token_hash: string;
  campanha_id: string;
  nome: string;
  papel: 'mestre' | 'jogador';
  expira_em: number;
  usos_max: number;
  usos: number;
}

/** Convite válido (existe, não expirou, ainda tem usos), ou 404. */
async function conviteValido(env: Env, token: string): Promise<LinhaConvite> {
  if (!TOKEN_VALIDO.test(token)) throw new ErroHttp(404, 'Convite inválido ou expirado.');
  const c = await env.DB.prepare(
    `SELECT v.token_hash, v.campanha_id, c.nome, v.papel, v.expira_em, v.usos_max, v.usos
       FROM convites v JOIN campanhas c ON c.id = v.campanha_id WHERE v.token_hash = ?`,
  )
    .bind(await sha256(token))
    .first<LinhaConvite>();
  if (!c || c.expira_em <= Date.now() || c.usos >= c.usos_max)
    throw new ErroHttp(404, 'Convite inválido ou expirado.');
  return c;
}

/** GET /api/convites/:token */
export async function verConvite(env: Env, token: string, usuario: Usuario): Promise<Response> {
  const c = await conviteValido(env, token);
  const papel = await papelNaCampanha(env, c.campanha_id, usuario.id);
  return json({
    campanha: { id: c.campanha_id, nome: c.nome },
    papel: c.papel,
    expiraEm: c.expira_em,
    jaMembro: !!papel,
  } satisfies InfoConvite);
}

/** POST /api/convites/:token/aceitar. Quem já é membro mantém o papel atual (o convite não rebaixa). */
export async function aceitarConvite(env: Env, token: string, usuario: Usuario): Promise<Response> {
  const c = await conviteValido(env, token);
  const atual = await papelNaCampanha(env, c.campanha_id, usuario.id);
  if (atual)
    return json({ id: c.campanha_id, nome: c.nome, papel: atual } satisfies CampanhaResumo);
  // O UPDATE condicional garante o limite de usos mesmo com aceites simultâneos.
  const [uso] = await env.DB.batch([
    env.DB.prepare(
      'UPDATE convites SET usos = usos + 1 WHERE token_hash = ? AND usos < usos_max AND expira_em > ?',
    ).bind(c.token_hash, Date.now()),
  ]);
  if (!uso?.meta.changes) throw new ErroHttp(404, 'Convite inválido ou expirado.');
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO membros (campanha_id, usuario_id, papel, criado_em) VALUES (?, ?, ?, ?)',
    ).bind(c.campanha_id, usuario.id, c.papel, Date.now()),
    sqlEvento(env, {
      campanhaId: c.campanha_id,
      usuarioId: usuario.id,
      tipo: 'convite_aceito',
      detalhe: { papel: c.papel },
    }),
  ]);
  return json({ id: c.campanha_id, nome: c.nome, papel: c.papel } satisfies CampanhaResumo);
}
