import type { Usuario } from '../shared/api';
import { MESA_DIAGNOSTICO } from '../shared/limites';
import {
  aceitarConvite,
  criarCampanha,
  criarConvite,
  eu,
  listarMembros,
  removerMembro,
  verCampanha,
  verConvite,
} from './campanhas';
import { baixarImagem, conectarAoVivo, enviarImagem } from './ao-vivo';
import { ambienteDeDesenvolvimento, entrarDev, listarUsuariosDev } from './dev';
import {
  apagarMapa,
  baixarArquivo,
  enviarArquivo,
  gravarJogador,
  gravarMapa,
  listarJogadores,
  listarMapas,
  verMapa,
} from './mapas';
import { googleConfigurado, iniciarGoogle, retornoGoogle } from './google';
import { ErroHttp, encontrarRota, erro, json, origemPermitida, rota, type Rota } from './http';
import {
  alternarLinkAberto,
  confirmarTela,
  conectarTela,
  estadoDaTela,
  imagemParaTela,
  iniciarPareamento,
  listarTelas,
  revogarTela,
} from './telas';
import { cookieApagado, revogarSessao, revogarTodas, sessaoAtual } from './sessoes';

import { HEADER_PAPEL } from './mesa';

export { Mesa } from './mesa';

interface Contexto {
  req: Request;
  env: Env;
  url: URL;
  /** Usuário logado; rotas autenticadas só rodam com ele presente. */
  usuario: Usuario;
}

/** Confere se os três recursos da Cloudflare respondem: D1, R2 e Durable Object. */
async function saude(env: Env): Promise<Response> {
  const [d1, r2] = await Promise.all([
    env.DB.prepare('SELECT count(*) AS campanhas FROM campanhas').first<{ campanhas: number }>(),
    env.ARQUIVOS.list({ limit: 1 }),
  ]);
  const conexoes = await env.MESA.getByName(MESA_DIAGNOSTICO).conexoes();
  return json({
    ok: true,
    d1: { campanhas: d1?.campanhas ?? 0 },
    r2: { temArquivos: r2.objects.length > 0 },
    mesa: { conexoesDiagnostico: conexoes },
  });
}

/** Rotas que exigem login. */
const AUTENTICADAS: Rota<Contexto>[] = [
  rota('GET', '/api/eu', ({ env, usuario }) => eu(env, usuario)),
  rota('POST', '/api/sair', async ({ env, req }) => {
    await revogarSessao(env, req);
    return json({ ok: true }, 200, { 'Set-Cookie': cookieApagado() });
  }),
  rota('POST', '/api/sair-de-todos', async ({ env, usuario }) => {
    await revogarTodas(env, usuario.id);
    return json({ ok: true }, 200, { 'Set-Cookie': cookieApagado() });
  }),
  rota('POST', '/api/campanhas', ({ env, req, usuario }) => criarCampanha(env, req, usuario)),
  rota('GET', '/api/campanhas/:id', ({ env, usuario }, p) => verCampanha(env, p['id']!, usuario)),
  rota('GET', '/api/campanhas/:id/membros', ({ env, usuario }, p) =>
    listarMembros(env, p['id']!, usuario),
  ),
  rota('DELETE', '/api/campanhas/:id/membros/:usuario', ({ env, usuario }, p) =>
    removerMembro(env, p['id']!, p['usuario']!, usuario),
  ),
  rota('POST', '/api/campanhas/:id/convites', ({ env, req, usuario }, p) =>
    criarConvite(env, req, p['id']!, usuario),
  ),
  rota('GET', '/api/campanhas/:id/ao-vivo', ({ env, req, usuario }, p) =>
    conectarAoVivo(env, req, p['id']!, usuario),
  ),
  rota('PUT', '/api/campanhas/:id/imagens', ({ env, req, usuario }, p) =>
    enviarImagem(env, req, p['id']!, usuario),
  ),
  rota('GET', '/api/campanhas/:id/imagens/:hash', ({ env, usuario }, p) =>
    baixarImagem(env, p['id']!, p['hash']!, usuario),
  ),
  rota('GET', '/api/campanhas/:id/telas', ({ env, usuario }, p) =>
    listarTelas(env, p['id']!, usuario),
  ),
  rota('POST', '/api/campanhas/:id/telas', ({ env, req, usuario }, p) =>
    confirmarTela(env, req, p['id']!, usuario),
  ),
  rota('DELETE', '/api/campanhas/:id/telas/:tela', ({ env, usuario }, p) =>
    revogarTela(env, p['id']!, p['tela']!, usuario),
  ),
  rota('POST', '/api/campanhas/:id/link-aberto', ({ env, req, usuario }, p) =>
    alternarLinkAberto(env, req, p['id']!, usuario),
  ),
  rota('GET', '/api/campanhas/:id/mapas', ({ env, usuario }, p) =>
    listarMapas(env, p['id']!, usuario),
  ),
  rota('GET', '/api/campanhas/:id/mapas/:mapa', ({ env, usuario }, p) =>
    verMapa(env, p['id']!, p['mapa']!, usuario),
  ),
  rota('PUT', '/api/campanhas/:id/mapas/:mapa', ({ env, req, usuario }, p) =>
    gravarMapa(env, req, p['id']!, p['mapa']!, usuario),
  ),
  rota('DELETE', '/api/campanhas/:id/mapas/:mapa', ({ env, usuario }, p) =>
    apagarMapa(env, p['id']!, p['mapa']!, usuario),
  ),
  rota('PUT', '/api/campanhas/:id/mapas/:mapa/arquivos/:tipo', ({ env, req, usuario }, p) =>
    enviarArquivo(env, req, p['id']!, p['mapa']!, p['tipo']!, usuario),
  ),
  rota('GET', '/api/campanhas/:id/mapas/:mapa/arquivos/:tipo', ({ env, usuario }, p) =>
    baixarArquivo(env, p['id']!, p['mapa']!, p['tipo']!, usuario),
  ),
  rota('GET', '/api/campanhas/:id/jogadores', ({ env, usuario }, p) =>
    listarJogadores(env, p['id']!, usuario),
  ),
  rota('PUT', '/api/campanhas/:id/jogadores/:slot', ({ env, req, usuario }, p) =>
    gravarJogador(env, req, p['id']!, p['slot']!, usuario),
  ),
  rota('GET', '/api/convites/:token', ({ env, usuario }, p) =>
    verConvite(env, p['token']!, usuario),
  ),
  rota('POST', '/api/convites/:token/aceitar', ({ env, usuario }, p) =>
    aceitarConvite(env, p['token']!, usuario),
  ),
];

async function atender(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const { pathname } = url;

  if (!origemPermitida(req)) return erro(403, 'Origem não permitida.');

  if (pathname === '/api/saude' && req.method === 'GET') return saude(env);
  if (pathname === '/api/auth/dev' && req.method === 'GET') return listarUsuariosDev(env, url);
  if (pathname === '/api/auth/provedores' && req.method === 'GET')
    return json({ google: googleConfigurado(env) });
  if (pathname === '/api/auth/google' && req.method === 'GET') return iniciarGoogle(env, url);
  if (pathname === '/api/auth/google/callback' && req.method === 'GET')
    return retornoGoogle(env, req, url);
  if (pathname === '/api/auth/dev/entrar' && req.method === 'POST') return entrarDev(env, req, url);

  // Telas: autenticadas pelo próprio token (sem sessão de usuário).
  if (pathname === '/api/telas/pareamentos' && req.method === 'POST')
    return iniciarPareamento(env, req);
  if (pathname === '/api/telas/eu' && req.method === 'GET') return estadoDaTela(env, req);
  if (pathname === '/api/telas/ao-vivo' && req.method === 'GET') return conectarTela(env, req);
  const img = /^\/api\/telas\/imagens\/([^/]+)$/.exec(pathname);
  if (img && req.method === 'GET') return imagemParaTela(env, req, img[1]!);

  // Sala de diagnóstico (fase 0): só no ambiente local, sem login.
  if (pathname === `/api/mesas/${MESA_DIAGNOSTICO}/ws`) {
    if (!ambienteDeDesenvolvimento(env, url)) return erro(404, 'Não encontrado.');
    const encaminhado = new Request(req);
    encaminhado.headers.set(HEADER_PAPEL, 'diagnostico');
    return env.MESA.getByName(MESA_DIAGNOSTICO).fetch(encaminhado);
  }

  const achada = encontrarRota(AUTENTICADAS, req.method, url);
  if (achada === 'metodo') return erro(405, 'Método não permitido.');
  if (!achada) return erro(404, 'Não encontrado.');

  const sessao = await sessaoAtual(env, req);
  if (!sessao) return erro(401, 'Faça login.');
  const resposta = await achada.rota.executar(
    { req, env, url, usuario: sessao.usuario },
    achada.params,
  );
  // 101 (WebSocket) segue intacto: recriar a resposta perderia o socket.
  if (sessao.renovarCookie && resposta.status !== 101 && !resposta.headers.has('Set-Cookie')) {
    const r = new Response(resposta.body, resposta);
    r.headers.append('Set-Cookie', sessao.renovarCookie);
    return r;
  }
  return resposta;
}

export default {
  async fetch(req, env): Promise<Response> {
    try {
      return await atender(req, env);
    } catch (e) {
      if (e instanceof ErroHttp) return erro(e.status, e.message);
      console.error(e);
      return erro(500, 'Erro interno.');
    }
  },
} satisfies ExportedHandler<Env>;
