import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MapaCompleto, MapaResumo, PedidoGravarMapa } from '../../src/shared/mapas';
import { api, BASE, entrar, semear } from './ajuda';

beforeEach(semear);

async function campanha(id: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO campanhas (id, nome, criado_em) VALUES (?, ?, 0)').bind(id, id),
    env.DB.prepare(
      `INSERT INTO membros (campanha_id, usuario_id, papel, criado_em) VALUES
        (?, 'u-dono', 'dono', 0), (?, 'u-mestre', 'mestre', 0), (?, 'u-jogador', 'jogador', 0)`,
    ).bind(id, id, id),
  ]);
}

const png = (n: number): Uint8Array =>
  new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n, n, n]);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

async function enviar(
  cookie: string,
  c: string,
  m: string,
  tipo: string,
  bytes: Uint8Array,
  contentType = 'image/png',
) {
  return SELF.fetch(`${BASE}/api/campanhas/${c}/mapas/${m}/arquivos/${tipo}`, {
    method: 'PUT',
    headers: { Cookie: cookie, Origin: BASE, 'Content-Type': contentType },
    body: bytes,
  });
}

async function chave(
  cookie: string,
  c: string,
  m: string,
  tipo: string,
  bytes: Uint8Array,
): Promise<string> {
  const r = await enviar(cookie, c, m, tipo, bytes);
  expect(r.status).toBe(201);
  return ((await r.json()) as { chave: string }).chave;
}

const estado = (paredes = 1): PedidoGravarMapa['estado'] => ({
  walls: Array.from({ length: paredes }, (_, i) => ({ a: [i, 0], b: [i, 10] })),
  tokPos: [{ x: 5, y: 5 }, null, null, null, null],
  crit: [
    { id: 'k', name: 'Goblin', kind: 'monster', x: 1, y: 1, data: 'data:image/jpeg;base64,AAAA' },
  ],
  grid: { px: 50, ox: 0, oy: 0, pins: [{ id: 'p', x: 1, y: 1, kind: 'room', text: 'Sala fria' }] },
});

const gravar = (cookie: string, c: string, m: string, corpo: Partial<PedidoGravarMapa>) =>
  api(`/api/campanhas/${c}/mapas/${m}`, { cookie, metodo: 'PUT', corpo });

async function criarMapa(cookie: string, c: string, m: string): Promise<PedidoGravarMapa> {
  const pedido: PedidoGravarMapa = {
    nome: 'Salão',
    ordem: 0,
    largura: 1000,
    altura: 700,
    estado: estado(),
    imagemKey: await chave(cookie, c, m, 'imagem', jpeg),
    nevoaKey: await chave(cookie, c, m, 'nevoa', png(1)),
    memoriaKey: null,
    versaoBase: 0,
  };
  expect((await gravar(cookie, c, m, pedido)).status).toBe(201);
  return pedido;
}

describe('mapas na nuvem', () => {
  it('cria, lista, lê e baixa os arquivos', async () => {
    await campanha('m1');
    const mestre = await entrar('mestre@dev.local');
    const pedido = await criarMapa(mestre, 'm1', 'mapa-1');
    const lista = (await (
      await api('/api/campanhas/m1/mapas', { cookie: mestre })
    ).json()) as MapaResumo[];
    expect(lista).toEqual([
      expect.objectContaining({ id: 'mapa-1', nome: 'Salão', versao: 1, largura: 1000 }),
    ]);
    const m = (await (
      await api('/api/campanhas/m1/mapas/mapa-1', { cookie: mestre })
    ).json()) as MapaCompleto;
    expect(m.estado).toEqual(pedido.estado);
    expect(m.imagemKey).toMatch(/^campanhas\/m1\/mapas\/mapa-1\/imagem\/[0-9a-f]{64}$/);
    const img = await api('/api/campanhas/m1/mapas/mapa-1/arquivos/imagem', { cookie: mestre });
    expect(img.headers.get('Content-Type')).toBe('image/jpeg');
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(jpeg);
    expect(
      (await api('/api/campanhas/m1/mapas/mapa-1/arquivos/memoria', { cookie: mestre })).status,
    ).toBe(404);
  });

  it('controle otimista: quem grava com versão velha recebe 409', async () => {
    await campanha('m2');
    const mestre = await entrar('mestre@dev.local');
    const pedido = await criarMapa(mestre, 'm2', 'mapa-2');
    const r1 = await gravar(mestre, 'm2', 'mapa-2', {
      ...pedido,
      estado: estado(2),
      versaoBase: 1,
    });
    expect(await r1.json()).toMatchObject({ versao: 2 });
    const r2 = await gravar(mestre, 'm2', 'mapa-2', {
      ...pedido,
      estado: estado(3),
      versaoBase: 1,
    });
    expect(r2.status).toBe(409);
    expect(await r2.json()).toMatchObject({ versaoAtual: 2 });
    // Criar de novo um id que já existe também é conflito.
    expect((await gravar(mestre, 'm2', 'mapa-2', { ...pedido, versaoBase: 0 })).status).toBe(409);
  });

  it('guarda a versão anterior em snapshot (no máximo um por hora)', async () => {
    await campanha('m3');
    const mestre = await entrar('mestre@dev.local');
    const pedido = await criarMapa(mestre, 'm3', 'mapa-3');
    await gravar(mestre, 'm3', 'mapa-3', { ...pedido, estado: estado(2), versaoBase: 1 });
    await gravar(mestre, 'm3', 'mapa-3', { ...pedido, estado: estado(3), versaoBase: 2 });
    const snaps = await env.DB.prepare(
      'SELECT versao, estado_json FROM snapshots WHERE mapa_id = ?',
    )
      .bind('mapa-3')
      .all<{ versao: number; estado_json: string }>();
    expect(snaps.results).toHaveLength(1);
    expect(snaps.results[0]!.versao).toBe(1);
    expect(JSON.parse(snaps.results[0]!.estado_json)).toEqual(pedido.estado);
  });

  it('a névoa sobe numa chave nova a cada conteúdo', async () => {
    await campanha('m4');
    const mestre = await entrar('mestre@dev.local');
    const pedido = await criarMapa(mestre, 'm4', 'mapa-4');
    const nova = await chave(mestre, 'm4', 'mapa-4', 'nevoa', png(2));
    expect(nova).not.toBe(pedido.nevoaKey);
    await gravar(mestre, 'm4', 'mapa-4', { ...pedido, nevoaKey: nova, versaoBase: 1 });
    const n = await api('/api/campanhas/m4/mapas/mapa-4/arquivos/nevoa', { cookie: mestre });
    expect(new Uint8Array(await n.arrayBuffer())).toEqual(png(2));
  });

  it('recusa arquivos falsos e chaves de outro mapa ou não enviadas', async () => {
    await campanha('m5');
    const mestre = await entrar('mestre@dev.local');
    expect((await enviar(mestre, 'm5', 'mapa-5', 'nevoa', jpeg)).status).toBe(415); // névoa só PNG
    expect(
      (await enviar(mestre, 'm5', 'mapa-5', 'imagem', new TextEncoder().encode('<svg>'))).status,
    ).toBe(415);
    expect((await enviar(mestre, 'm5', 'mapa-5', 'outro', png(1))).status).toBe(404);
    const deOutro = await chave(mestre, 'm5', 'outro-mapa', 'imagem', jpeg);
    const base = {
      nome: 'X',
      ordem: 0,
      largura: 10,
      altura: 10,
      estado: estado(),
      nevoaKey: null,
      memoriaKey: null,
      versaoBase: 0,
    };
    expect((await gravar(mestre, 'm5', 'mapa-5', { ...base, imagemKey: deOutro })).status).toBe(
      400,
    );
    const naoEnviada = `campanhas/m5/mapas/mapa-5/imagem/${'f'.repeat(64)}`;
    expect((await gravar(mestre, 'm5', 'mapa-5', { ...base, imagemKey: naoEnviada })).status).toBe(
      400,
    );
    expect((await gravar(mestre, 'm5', 'mapa-5', { ...base, imagemKey: '../../x' })).status).toBe(
      400,
    );
  });

  it('valida o estado, o nome e as dimensões', async () => {
    await campanha('m6');
    const mestre = await entrar('mestre@dev.local');
    const imagemKey = await chave(mestre, 'm6', 'mapa-6', 'imagem', jpeg);
    const base = {
      nome: 'X',
      ordem: 0,
      largura: 10,
      altura: 10,
      estado: estado(),
      imagemKey,
      nevoaKey: null,
      memoriaKey: null,
      versaoBase: 0,
    };
    expect(
      (await gravar(mestre, 'm6', 'mapa-6', { ...base, estado: { walls: 'x' } as never })).status,
    ).toBe(400);
    expect((await gravar(mestre, 'm6', 'mapa-6', { ...base, nome: ' ' })).status).toBe(400);
    expect((await gravar(mestre, 'm6', 'mapa-6', { ...base, largura: 0 })).status).toBe(400);
    expect(
      (await gravar(mestre, 'm6', 'mapa-6', { ...base, versaoBase: undefined as never })).status,
    ).toBe(400);
  });

  it('jogador e quem não é membro não leem nem gravam mapas', async () => {
    await campanha('m7');
    const mestre = await entrar('mestre@dev.local');
    await criarMapa(mestre, 'm7', 'mapa-7');
    const jogador = await entrar('jogador@dev.local');
    expect((await api('/api/campanhas/m7/mapas', { cookie: jogador })).status).toBe(403);
    expect((await api('/api/campanhas/m7/mapas/mapa-7', { cookie: jogador })).status).toBe(403);
    expect(
      (await api('/api/campanhas/m7/mapas/mapa-7/arquivos/imagem', { cookie: jogador })).status,
    ).toBe(403);
    expect((await enviar(jogador, 'm7', 'mapa-7', 'nevoa', png(9))).status).toBe(403);
    const fora = await entrar('fora@dev.local');
    expect((await api('/api/campanhas/m7/mapas', { cookie: fora })).status).toBe(404);
  });

  it('um mapa de outra campanha não é lido nem sobrescrito por esta', async () => {
    await campanha('m8a');
    await campanha('m8b');
    const mestre = await entrar('mestre@dev.local');
    const pedido = await criarMapa(mestre, 'm8a', 'mapa-8');
    expect((await api('/api/campanhas/m8b/mapas/mapa-8', { cookie: mestre })).status).toBe(404);
    expect((await enviar(mestre, 'm8b', 'mapa-8', 'imagem', jpeg)).status).toBe(404);
    expect((await gravar(mestre, 'm8b', 'mapa-8', { ...pedido, versaoBase: 1 })).status).toBe(404);
  });

  it('apagar remove o mapa e os arquivos', async () => {
    await campanha('m9');
    const mestre = await entrar('mestre@dev.local');
    await criarMapa(mestre, 'm9', 'mapa-9');
    expect(
      (await api('/api/campanhas/m9/mapas/mapa-9', { cookie: mestre, metodo: 'DELETE' })).status,
    ).toBe(204);
    expect((await api('/api/campanhas/m9/mapas/mapa-9', { cookie: mestre })).status).toBe(404);
    expect(
      (await env.ARQUIVOS.list({ prefix: 'campanhas/m9/mapas/mapa-9/' })).objects,
    ).toHaveLength(0);
  });
});

describe('fotos dos jogadores', () => {
  it('grava no R2 e devolve em data URL', async () => {
    await campanha('j1');
    const mestre = await entrar('mestre@dev.local');
    const foto = `data:image/jpeg;base64,${btoa(String.fromCharCode(...jpeg))}`;
    expect(
      (
        await api('/api/campanhas/j1/jogadores/0', {
          cookie: mestre,
          metodo: 'PUT',
          corpo: { nome: 'Ana', foto },
        })
      ).status,
    ).toBe(204);
    expect(
      (
        await api('/api/campanhas/j1/jogadores/1', {
          cookie: mestre,
          metodo: 'PUT',
          corpo: { foto: null },
        })
      ).status,
    ).toBe(204);
    const lista = await (await api('/api/campanhas/j1/jogadores', { cookie: mestre })).json();
    expect(lista).toEqual([
      { slot: 0, nome: 'Ana', foto },
      { slot: 1, nome: '', foto: null },
    ]);
  });

  it('recusa foto falsa e espaço inválido', async () => {
    await campanha('j2');
    const mestre = await entrar('mestre@dev.local');
    const falsa = `data:image/png;base64,${btoa('<script>')}`;
    expect(
      (
        await api('/api/campanhas/j2/jogadores/0', {
          cookie: mestre,
          metodo: 'PUT',
          corpo: { foto: falsa },
        })
      ).status,
    ).toBe(415);
    expect(
      (
        await api('/api/campanhas/j2/jogadores/5', {
          cookie: mestre,
          metodo: 'PUT',
          corpo: { foto: null },
        })
      ).status,
    ).toBe(404);
  });
});
