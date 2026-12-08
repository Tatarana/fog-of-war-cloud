import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { tokenAleatorio } from '../../src/worker/cripto';
import { api, BASE, entrar, semear } from './ajuda';

beforeEach(semear);

async function campanha(id: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO campanhas (id, nome, criado_em) VALUES (?, ?, 0)').bind(
      id,
      `Campanha ${id}`,
    ),
    env.DB.prepare(
      `INSERT INTO membros (campanha_id, usuario_id, papel, criado_em) VALUES
        (?, 'u-dono', 'dono', 0), (?, 'u-mestre', 'mestre', 0), (?, 'u-jogador', 'jogador', 0)`,
    ).bind(id, id, id),
  ]);
}

const pedirCodigo = (token: string) =>
  SELF.fetch(`${BASE}/api/telas/pareamentos`, {
    method: 'POST',
    headers: { Origin: BASE, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });

const estado = (token: string) =>
  SELF.fetch(`${BASE}/api/telas/eu`, { headers: { Authorization: `Bearer ${token}` } });

async function parear(
  campanhaId: string,
  nome = 'TV da sala',
): Promise<{ token: string; telaId: string }> {
  const token = tokenAleatorio();
  const { codigo } = (await (await pedirCodigo(token)).json()) as { codigo: string };
  const mestre = await entrar('mestre@dev.local');
  const r = await api(`/api/campanhas/${campanhaId}/telas`, {
    cookie: mestre,
    metodo: 'POST',
    corpo: { codigo, nome },
  });
  expect(r.status).toBe(201);
  const { id } = (await r.json()) as { id: string };
  return { token, telaId: id };
}

async function abrirTela(
  token: string,
): Promise<{ ws: WebSocket; mensagens: unknown[]; fechou: Promise<number>; resposta: Response }> {
  const resposta = await SELF.fetch(`${BASE}/api/telas/ao-vivo`, {
    headers: { Upgrade: 'websocket', Origin: BASE, 'Sec-WebSocket-Protocol': `nevoa, ${token}` },
  });
  expect(resposta.status).toBe(101);
  const ws = resposta.webSocket!;
  const mensagens: unknown[] = [];
  ws.addEventListener('message', (e) => mensagens.push(JSON.parse(String(e.data))));
  const fechou = new Promise<number>((ok) => ws.addEventListener('close', (e) => ok(e.code)));
  ws.accept();
  return { ws, mensagens, fechou, resposta };
}

const HASH = 'a'.repeat(64);
const frame = {
  mapa: { hash: HASH, largura: 10, altura: 10 },
  regiao: null,
  cobertura: 'data:,',
  escuridao: null,
  criaturas: [],
  criaturasPorCima: [],
  pins: [],
  jogadores: [],
};

async function mestreAoVivo(campanhaId: string): Promise<WebSocket> {
  const r = await SELF.fetch(`${BASE}/api/campanhas/${campanhaId}/ao-vivo`, {
    headers: { Upgrade: 'websocket', Origin: BASE, Cookie: await entrar('mestre@dev.local') },
  });
  const ws = r.webSocket!;
  ws.accept();
  return ws;
}

const esperarAte = async (cond: () => boolean): Promise<void> => {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 10));
};

describe('pareamento de telas', () => {
  it('a TV pede um código e fica aguardando; o mestre confirma e a TV passa a valer', async () => {
    await campanha('t1');
    const token = tokenAleatorio();
    const r = await pedirCodigo(token);
    expect(r.status).toBe(201);
    const { codigo } = (await r.json()) as { codigo: string };
    expect(codigo).toMatch(/^\d{6}$/);
    expect((await estado(token)).status).toBe(202);

    const mestre = await entrar('mestre@dev.local');
    const c = await api('/api/campanhas/t1/telas', {
      cookie: mestre,
      metodo: 'POST',
      corpo: { codigo, nome: 'TV' },
    });
    expect(c.status).toBe(201);
    const e = await estado(token);
    expect(e.status).toBe(200);
    expect(await e.json()).toMatchObject({
      campanha: { id: 't1', nome: 'Campanha t1' },
      tela: { nome: 'TV' },
    });

    // O código some depois de usado; o banco nunca guardou o token.
    expect(
      (
        await api('/api/campanhas/t1/telas', {
          cookie: mestre,
          metodo: 'POST',
          corpo: { codigo, nome: 'X' },
        })
      ).status,
    ).toBe(404);
    const vazamento = await env.DB.prepare('SELECT count(*) AS n FROM telas WHERE token_hash = ?')
      .bind(token)
      .first<{ n: number }>();
    expect(vazamento!.n).toBe(0);
  });

  it('token desconhecido ou malformado não vale', async () => {
    expect((await estado(tokenAleatorio())).status).toBe(401);
    expect((await estado('curto')).status).toBe(401);
    expect((await SELF.fetch(`${BASE}/api/telas/eu`)).status).toBe(401);
    expect((await pedirCodigo('curto')).status).toBe(400);
  });

  it('código expirado não serve', async () => {
    await campanha('t2');
    const token = tokenAleatorio();
    const { codigo } = (await (await pedirCodigo(token)).json()) as { codigo: string };
    await env.DB.prepare('UPDATE pareamentos SET expira_em = 0 WHERE codigo = ?')
      .bind(codigo)
      .run();
    const mestre = await entrar('mestre@dev.local');
    expect(
      (
        await api('/api/campanhas/t2/telas', {
          cookie: mestre,
          metodo: 'POST',
          corpo: { codigo, nome: 'TV' },
        })
      ).status,
    ).toBe(404);
  });

  it('jogador não pareia nem lista telas; valida código e nome', async () => {
    await campanha('t3');
    const jogador = await entrar('jogador@dev.local');
    expect((await api('/api/campanhas/t3/telas', { cookie: jogador })).status).toBe(403);
    expect(
      (
        await api('/api/campanhas/t3/telas', {
          cookie: jogador,
          metodo: 'POST',
          corpo: { codigo: '123456', nome: 'x' },
        })
      ).status,
    ).toBe(403);
    const mestre = await entrar('mestre@dev.local');
    expect(
      (
        await api('/api/campanhas/t3/telas', {
          cookie: mestre,
          metodo: 'POST',
          corpo: { codigo: '12', nome: 'x' },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await api('/api/campanhas/t3/telas', {
          cookie: mestre,
          metodo: 'POST',
          corpo: { codigo: '123456', nome: ' ' },
        })
      ).status,
    ).toBe(400);
  });

  it('a tela pareada recebe os frames e a imagem do frame atual', async () => {
    await campanha('t4');
    const { token } = await parear('t4');
    const tela = await abrirTela(token);
    expect(tela.resposta.headers.get('Sec-WebSocket-Protocol')).toBe('nevoa');
    const mestre = await mestreAoVivo('t4');
    mestre.send(JSON.stringify({ tipo: 'frame', frame }));
    await esperarAte(() => tela.mensagens.length > 0);
    expect(tela.mensagens).toContainEqual({ tipo: 'frame', frame });

    await env.ARQUIVOS.put(`campanhas/t4/ao-vivo/${HASH}`, 'png', {
      httpMetadata: { contentType: 'image/png' },
    });
    const img = await SELF.fetch(`${BASE}/api/telas/imagens/${HASH}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(img.status).toBe(200);
    expect(await img.text()).toBe('png');
    expect((await SELF.fetch(`${BASE}/api/telas/imagens/${HASH}`)).status).toBe(401);
    tela.ws.close();
    mestre.close();
  });

  it('mensagens da tela são ignoradas (só o mestre publica)', async () => {
    await campanha('t5');
    const { token } = await parear('t5');
    const tela = await abrirTela(token);
    const outra = await abrirTela((await parear('t5', 'TV 2')).token);
    tela.ws.send(JSON.stringify({ tipo: 'frame', frame }));
    await new Promise((r) => setTimeout(r, 50));
    expect(outra.mensagens).toEqual([]);
    tela.ws.close();
    outra.ws.close();
  });

  it('revogar a tela derruba a conexão e invalida o token', async () => {
    await campanha('t6');
    const { token, telaId } = await parear('t6');
    const tela = await abrirTela(token);
    const mestre = await entrar('mestre@dev.local');
    const lista = (await (await api('/api/campanhas/t6/telas', { cookie: mestre })).json()) as {
      telas: { id: string }[];
    };
    expect(lista.telas.map((t) => t.id)).toEqual([telaId]);
    expect(
      (await api(`/api/campanhas/t6/telas/${telaId}`, { cookie: mestre, metodo: 'DELETE' })).status,
    ).toBe(204);
    expect(await tela.fechou).toBe(4003);
    expect((await estado(token)).status).toBe(401);
    const r = await SELF.fetch(`${BASE}/api/telas/ao-vivo`, {
      headers: { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': `nevoa, ${token}` },
    });
    expect(r.status).toBe(401);
  });

  it('mestre de outra campanha não revoga a tela', async () => {
    await campanha('t7');
    const { telaId } = await parear('t7');
    await env.DB.prepare(
      "INSERT INTO campanhas (id, nome, criado_em) VALUES ('t7b', 'Outra', 0)",
    ).run();
    await env.DB.prepare(
      "INSERT INTO membros (campanha_id, usuario_id, papel, criado_em) VALUES ('t7b', 'u-fora', 'dono', 0)",
    ).run();
    const fora = await entrar('fora@dev.local');
    expect(
      (await api(`/api/campanhas/t7b/telas/${telaId}`, { cookie: fora, metodo: 'DELETE' })).status,
    ).toBe(404);
  });
});

describe('link aberto', () => {
  it('ligar dá um link que funciona; trocar derruba o antigo; desligar derruba todos', async () => {
    await campanha('l1');
    const mestre = await entrar('mestre@dev.local');
    const ligar = async () =>
      (await (
        await api('/api/campanhas/l1/link-aberto', {
          cookie: mestre,
          metodo: 'POST',
          corpo: { ligado: true },
        })
      ).json()) as {
        token: string;
      };
    const { token: t1 } = await ligar();
    expect(await (await estado(t1)).json()).toMatchObject({ campanha: { id: 'l1' }, tela: null });
    const pareada = await abrirTela((await parear('l1')).token);
    const pelo1 = await abrirTela(t1);

    const { token: t2 } = await ligar();
    expect(await pelo1.fechou).toBe(4003);
    expect((await estado(t1)).status).toBe(401);
    const pelo2 = await abrirTela(t2);

    const off = await api('/api/campanhas/l1/link-aberto', {
      cookie: mestre,
      metodo: 'POST',
      corpo: { ligado: false },
    });
    expect(await off.json()).toEqual({ ligado: false, token: null });
    expect(await pelo2.fechou).toBe(4003);
    expect((await estado(t2)).status).toBe(401);

    // A tela pareada continua conectada nos dois modos.
    const m = await mestreAoVivo('l1');
    m.send(JSON.stringify({ tipo: 'frame', frame }));
    await esperarAte(() => pareada.mensagens.length > 0);
    expect(pareada.mensagens).toContainEqual({ tipo: 'frame', frame });
    pareada.ws.close();
    m.close();
  });

  it('jogador não liga o link', async () => {
    await campanha('l2');
    const jogador = await entrar('jogador@dev.local');
    expect(
      (
        await api('/api/campanhas/l2/link-aberto', {
          cookie: jogador,
          metodo: 'POST',
          corpo: { ligado: true },
        })
      ).status,
    ).toBe(403);
  });

  it('o mestre vê as telas conectadas na presença', async () => {
    await campanha('l3');
    const m = await mestreAoVivo('l3');
    const recebidas: { telas?: number }[] = [];
    m.addEventListener('message', (e) => recebidas.push(JSON.parse(String(e.data))));
    const tela = await abrirTela((await parear('l3')).token);
    await esperarAte(() => recebidas.some((x) => x.telas === 1));
    expect(recebidas.at(-1)).toMatchObject({ tipo: 'presenca', telas: 1 });
    tela.ws.close();
    m.close();
  });
});
