/**
 * Login de desenvolvimento (docs/ambiente-local.md §7.1). Só existe no ambiente local, com trava dupla:
 * a variável `DEV_LOGIN=1` (que nunca é definida em preview nem em produção) **e** um host local.
 */
import type { UsuarioDev } from '../shared/api';
import { ErroHttp, erro, json, lerJson } from './http';
import { criarSessao } from './sessoes';
import { registrarEvento } from './eventos';

/** Hosts aceitos: a máquina local e o túnel temporário (`npm run tunnel`), que é HTTPS. */
export function hostDeDesenvolvimento(hostname: string): boolean {
  return (
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.trycloudflare.com')
  );
}

export const ambienteDeDesenvolvimento = (env: Pick<Env, 'DEV_LOGIN'>, url: URL): boolean =>
  env.DEV_LOGIN === '1' && hostDeDesenvolvimento(url.hostname);

/** GET /api/auth/dev: usuários que podem entrar pelo login de desenvolvimento. */
export async function listarUsuariosDev(env: Env, url: URL): Promise<Response> {
  if (!ambienteDeDesenvolvimento(env, url)) return erro(404, 'Não encontrado.');
  const { results } = await env.DB.prepare(
    `SELECT u.email, u.nome FROM usuarios u
       JOIN identidades i ON i.usuario_id = u.id AND i.provedor = 'dev'
      WHERE u.ativo = 1 ORDER BY u.email`,
  ).all<UsuarioDev>();
  return json(results);
}

/** POST /api/auth/dev/entrar { email }: cria uma sessão real para um usuário do seed. */
export async function entrarDev(env: Env, req: Request, url: URL): Promise<Response> {
  if (!ambienteDeDesenvolvimento(env, url)) return erro(404, 'Não encontrado.');
  const { email } = await lerJson<{ email: string }>(req);
  if (typeof email !== 'string') throw new ErroHttp(400, 'Informe o e-mail.');
  const u = await env.DB.prepare(
    `SELECT u.id FROM usuarios u
       JOIN identidades i ON i.usuario_id = u.id AND i.provedor = 'dev'
      WHERE u.email = ? AND u.ativo = 1`,
  )
    .bind(email)
    .first<{ id: string }>();
  if (!u) throw new ErroHttp(404, 'Usuário de desenvolvimento não encontrado.');
  const cookie = await criarSessao(env, u.id, req);
  await registrarEvento(env, { usuarioId: u.id, tipo: 'login', detalhe: { provedor: 'dev' } });
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}
