import { env, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

describe('GET /api/saude', () => {
  it('responde com D1, R2 e Durable Object acessíveis', async () => {
    await env.DB.prepare('INSERT INTO campanhas (id, nome, criado_em) VALUES (?, ?, ?)')
      .bind('c1', 'Campanha fictícia', Date.now())
      .run();

    const resposta = await SELF.fetch('https://teste/api/saude');

    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({
      ok: true,
      d1: { campanhas: 1 },
      r2: { temArquivos: false },
      mesa: { conexoesDiagnostico: 0 },
    });
  });

  it('devolve 404 para rotas desconhecidas da API', async () => {
    const resposta = await SELF.fetch('https://teste/api/nao-existe');
    expect(resposta.status).toBe(404);
  });
});
