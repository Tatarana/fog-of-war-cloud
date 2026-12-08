import { ID_MESA, MESA_DIAGNOSTICO } from '../shared/limites';

export { Mesa } from './mesa';

const json = (dados: unknown, status = 200): Response =>
  Response.json(dados, { status, headers: { 'Cache-Control': 'no-store' } });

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

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/saude' && request.method === 'GET') return saude(env);

    const ws = /^\/api\/mesas\/([^/]+)\/ws$/.exec(pathname);
    if (ws) {
      const id = ws[1] ?? '';
      if (!ID_MESA.test(id)) return json({ erro: 'Mesa inválida.' }, 400);
      return env.MESA.getByName(id).fetch(request);
    }

    return json({ erro: 'Não encontrado.' }, 404);
  },
} satisfies ExportedHandler<Env>;
