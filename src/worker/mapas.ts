/**
 * Mapas na nuvem (fase 3), docs/arquitetura-cloud.md §4.
 *
 * - D1 (`mapas`) é a fonte da verdade do estado (paredes, tokens, criaturas, pins…), com controle otimista:
 *   cada gravação informa a versão em que se baseou; se outro aparelho gravou antes, a resposta é 409.
 * - R2 guarda imagem, névoa e memória, cada uma numa chave nova identificada pelo hash do conteúdo:
 *   `campanhas/{c}/mapas/{m}/{imagem|nevoa|memoria}/{sha256}`.
 * - Antes de sobrescrever, guarda a versão anterior em `snapshots` (no máximo uma por hora, por mapa).
 * - Só dono e mestre leem e gravam mapas (jogadores e telas recebem só frames filtrados).
 */
import type { Usuario } from '../shared/api';
import type {
  ArquivoDoMapa,
  MapaCompleto,
  MapaResumo,
  PedidoGravarMapa,
  RespostaGravarMapa,
} from '../shared/mapas';
import { TAMANHO_MAX_IMAGEM } from '../shared/protocolo';
import { exigirPapel, ID_VALIDO } from './campanhas';
import { tipoPelosBytes } from './ao-vivo';
import { sha256Bytes } from './cripto';
import { sqlEvento } from './eventos';
import { ErroHttp, erro, json, lerJson } from './http';

const ARQUIVOS: readonly ArquivoDoMapa[] = ['imagem', 'nevoa', 'memoria'];
/** Névoa e memória são PNG de até 1800 px de lado. */
const TAMANHO_MAX_CAMADA = 8 * 1024 * 1024;
/** Limite do estado JSON (o D1 aceita até ~2 MB por linha; fotos de criatura vão dentro). */
export const TAMANHO_MAX_ESTADO = 1024 * 1024;
const INTERVALO_SNAPSHOT = 60 * 60 * 1000;
const CORPO_MAX_MAPA = TAMANHO_MAX_ESTADO + 16 * 1024;

const prefixo = (c: string, m: string): string => `campanhas/${c}/mapas/${m}/`;
const chaveDe = (c: string, m: string, tipo: ArquivoDoMapa, hash: string): string =>
  `${prefixo(c, m)}${tipo}/${hash}`;
const CHAVE = /^campanhas\/[\w-]{1,64}\/mapas\/[\w-]{1,64}\/(imagem|nevoa|memoria)\/[0-9a-f]{64}$/;

const exigirIdMapa = (m: string): void => {
  if (!ID_VALIDO.test(m)) throw new ErroHttp(404, 'Mapa não encontrado.');
};

interface LinhaMapa {
  id: string;
  nome: string;
  ordem: number;
  largura: number;
  altura: number;
  versao: number;
  estado_json: string;
  imagem_key: string;
  nevoa_key: string | null;
  memoria_key: string | null;
  atualizado_em: number;
}

/** GET /api/campanhas/:id/mapas */
export async function listarMapas(env: Env, c: string, usuario: Usuario): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  const { results } = await env.DB.prepare(
    `SELECT id, nome, ordem, largura, altura, versao, atualizado_em AS atualizadoEm
       FROM mapas WHERE campanha_id = ? ORDER BY ordem, nome`,
  )
    .bind(c)
    .all<MapaResumo>();
  return json(results);
}

async function linha(env: Env, c: string, m: string): Promise<LinhaMapa | null> {
  return env.DB.prepare('SELECT * FROM mapas WHERE id = ? AND campanha_id = ?')
    .bind(m, c)
    .first<LinhaMapa>();
}

const completo = (l: LinhaMapa): MapaCompleto => ({
  id: l.id,
  nome: l.nome,
  ordem: l.ordem,
  largura: l.largura,
  altura: l.altura,
  versao: l.versao,
  atualizadoEm: l.atualizado_em,
  estado: JSON.parse(l.estado_json) as MapaCompleto['estado'],
  imagemKey: l.imagem_key,
  nevoaKey: l.nevoa_key,
  memoriaKey: l.memoria_key,
});

/** GET /api/campanhas/:id/mapas/:mapa */
export async function verMapa(env: Env, c: string, m: string, usuario: Usuario): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  exigirIdMapa(m);
  const l = await linha(env, c, m);
  if (!l) throw new ErroHttp(404, 'Mapa não encontrado.');
  return json(completo(l));
}

/**
 * PUT /api/campanhas/:id/mapas/:mapa/arquivos/:tipo: envia imagem, névoa ou memória.
 * O id do mapa vem do editor (UUID), então o envio pode acontecer antes de o mapa existir no D1.
 */
export async function enviarArquivo(
  env: Env,
  req: Request,
  c: string,
  m: string,
  tipo: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  exigirIdMapa(m);
  if (!ARQUIVOS.includes(tipo as ArquivoDoMapa))
    throw new ErroHttp(404, 'Tipo de arquivo inválido.');
  const t = tipo as ArquivoDoMapa;
  // Um id de mapa de outra campanha não pode receber arquivos por esta.
  const dono = await env.DB.prepare('SELECT campanha_id FROM mapas WHERE id = ?')
    .bind(m)
    .first<{ campanha_id: string }>();
  if (dono && dono.campanha_id !== c) throw new ErroHttp(404, 'Mapa não encontrado.');

  const limite = t === 'imagem' ? TAMANHO_MAX_IMAGEM : TAMANHO_MAX_CAMADA;
  if (Number(req.headers.get('Content-Length') ?? '0') > limite)
    throw new ErroHttp(413, 'Arquivo grande demais.');
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.byteLength > limite) throw new ErroHttp(413, 'Arquivo grande demais.');
  const tipoReal = tipoPelosBytes(bytes);
  if (!tipoReal || (t !== 'imagem' && tipoReal !== 'image/png'))
    throw new ErroHttp(
      415,
      t === 'imagem' ? 'Envie PNG, JPEG ou WebP.' : 'Névoa e memória são PNG.',
    );
  const chave = chaveDe(c, m, t, await sha256Bytes(bytes));
  if (!(await env.ARQUIVOS.head(chave)))
    await env.ARQUIVOS.put(chave, bytes, { httpMetadata: { contentType: tipoReal } });
  return json({ chave }, 201);
}

/** GET /api/campanhas/:id/mapas/:mapa/arquivos/:tipo: o arquivo atual do mapa. */
export async function baixarArquivo(
  env: Env,
  c: string,
  m: string,
  tipo: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  exigirIdMapa(m);
  if (!ARQUIVOS.includes(tipo as ArquivoDoMapa))
    throw new ErroHttp(404, 'Tipo de arquivo inválido.');
  const l = await linha(env, c, m);
  const chave = l
    ? { imagem: l.imagem_key, nevoa: l.nevoa_key, memoria: l.memoria_key }[tipo as ArquivoDoMapa]
    : null;
  if (!chave) return erro(404, 'Arquivo não encontrado.');
  const obj = await env.ARQUIVOS.get(chave);
  if (!obj) return erro(404, 'Arquivo não encontrado.');
  return new Response(obj.body, {
    headers: {
      'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
      // A chave muda a cada conteúdo novo, mas a URL é a mesma: o navegador não deve guardar.
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/** Confere o formato do estado (o mesmo `m_<id>` da v1). */
function validarEstado(e: unknown): void {
  if (!e || typeof e !== 'object' || Array.isArray(e)) throw new ErroHttp(400, 'Estado inválido.');
  const s = e as Record<string, unknown>;
  if (!Array.isArray(s['walls']) || !Array.isArray(s['crit']))
    throw new ErroHttp(400, 'Estado inválido.');
  if (s['tokPos'] !== null && !Array.isArray(s['tokPos']))
    throw new ErroHttp(400, 'Estado inválido.');
  if (s['grid'] !== null && (typeof s['grid'] !== 'object' || Array.isArray(s['grid'])))
    throw new ErroHttp(400, 'Estado inválido.');
}

const inteiroPositivo = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 100_000;

/**
 * PUT /api/campanhas/:id/mapas/:mapa: cria (versaoBase 0) ou atualiza (versaoBase = versão lida).
 * Responde 409 com a versão atual se outro aparelho gravou antes.
 */
export async function gravarMapa(
  env: Env,
  req: Request,
  c: string,
  m: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  exigirIdMapa(m);
  const texto = await req.text();
  if (texto.length > CORPO_MAX_MAPA) throw new ErroHttp(413, 'Mapa grande demais.');
  let p: Partial<PedidoGravarMapa>;
  try {
    p = JSON.parse(texto) as Partial<PedidoGravarMapa>;
  } catch {
    throw new ErroHttp(400, 'JSON inválido.');
  }
  const nome = typeof p.nome === 'string' ? p.nome.trim().slice(0, 80) : '';
  if (!nome) throw new ErroHttp(400, 'Informe o nome do mapa.');
  if (!inteiroPositivo(p.largura) || !inteiroPositivo(p.altura))
    throw new ErroHttp(400, 'Dimensões inválidas.');
  const ordem = typeof p.ordem === 'number' && Number.isInteger(p.ordem) ? p.ordem : 0;
  if (typeof p.versaoBase !== 'number' || !Number.isInteger(p.versaoBase) || p.versaoBase < 0)
    throw new ErroHttp(400, 'Informe versaoBase.');
  validarEstado(p.estado);
  const estadoJson = JSON.stringify(p.estado);
  if (estadoJson.length > TAMANHO_MAX_ESTADO)
    throw new ErroHttp(413, 'Estado do mapa grande demais.');

  const atual = await env.DB.prepare('SELECT * FROM mapas WHERE id = ?')
    .bind(m)
    .first<LinhaMapa & { campanha_id: string }>();
  if (atual && atual.campanha_id !== c) throw new ErroHttp(404, 'Mapa não encontrado.');

  // As chaves precisam ser deste mapa, do tipo certo, e existir no R2 (só confere as que mudaram).
  const chaves = { imagem: p.imagemKey, nevoa: p.nevoaKey ?? null, memoria: p.memoriaKey ?? null };
  if (typeof chaves.imagem !== 'string') throw new ErroHttp(400, 'Envie a imagem do mapa antes.');
  for (const t of ARQUIVOS) {
    const k = chaves[t];
    if (k === null) continue;
    if (typeof k !== 'string' || !CHAVE.test(k) || !k.startsWith(`${prefixo(c, m)}${t}/`))
      throw new ErroHttp(400, `Chave de ${t} inválida.`);
    const antes = atual
      ? { imagem: atual.imagem_key, nevoa: atual.nevoa_key, memoria: atual.memoria_key }[t]
      : null;
    if (k !== antes && !(await env.ARQUIVOS.head(k)))
      throw new ErroHttp(400, `Arquivo de ${t} não enviado.`);
  }

  const agora = Date.now();
  if (!atual) {
    if (p.versaoBase !== 0)
      return json({ erro: 'O mapa não existe mais na nuvem.', versaoAtual: 0 }, 409);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO mapas (id, campanha_id, nome, ordem, largura, altura, versao, estado_json, imagem_key,
                            nevoa_key, memoria_key, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
      ).bind(
        m,
        c,
        nome,
        ordem,
        p.largura,
        p.altura,
        estadoJson,
        chaves.imagem,
        chaves.nevoa,
        chaves.memoria,
        agora,
      ),
      sqlEvento(env, {
        campanhaId: c,
        usuarioId: usuario.id,
        tipo: 'mapa_criado',
        detalhe: { mapaId: m },
      }),
    ]);
    return json({ versao: 1, atualizadoEm: agora } satisfies RespostaGravarMapa, 201);
  }

  if (atual.versao !== p.versaoBase)
    return json(
      { erro: 'Este mapa foi alterado em outro aparelho.', versaoAtual: atual.versao },
      409,
    );

  const ultimo = await env.DB.prepare(
    'SELECT max(criado_em) AS em FROM snapshots WHERE mapa_id = ?',
  )
    .bind(m)
    .first<{ em: number | null }>();
  const instrucoes: D1PreparedStatement[] = [];
  if (!ultimo?.em || agora - ultimo.em >= INTERVALO_SNAPSHOT)
    instrucoes.push(
      env.DB.prepare(
        `INSERT INTO snapshots (id, mapa_id, versao, estado_json, nevoa_key, memoria_key, motivo, criado_em)
         VALUES (?, ?, ?, ?, ?, ?, 'automatico', ?)`,
      ).bind(
        crypto.randomUUID(),
        m,
        atual.versao,
        atual.estado_json,
        atual.nevoa_key,
        atual.memoria_key,
        agora,
      ),
    );
  instrucoes.push(
    env.DB.prepare(
      `UPDATE mapas SET nome = ?, ordem = ?, largura = ?, altura = ?, versao = versao + 1, estado_json = ?,
              imagem_key = ?, nevoa_key = ?, memoria_key = ?, atualizado_em = ?
        WHERE id = ? AND campanha_id = ? AND versao = ?`,
    ).bind(
      nome,
      ordem,
      p.largura,
      p.altura,
      estadoJson,
      chaves.imagem,
      chaves.nevoa,
      chaves.memoria,
      agora,
      m,
      c,
      p.versaoBase,
    ),
  );
  const resultados = await env.DB.batch(instrucoes);
  // Outro aparelho pode ter gravado entre a leitura e o UPDATE: o WHERE versao = ? garante.
  if (!resultados.at(-1)?.meta.changes) {
    const v = await env.DB.prepare('SELECT versao FROM mapas WHERE id = ?')
      .bind(m)
      .first<{ versao: number }>();
    return json(
      { erro: 'Este mapa foi alterado em outro aparelho.', versaoAtual: v?.versao ?? 0 },
      409,
    );
  }
  return json({ versao: p.versaoBase + 1, atualizadoEm: agora } satisfies RespostaGravarMapa);
}

/** DELETE /api/campanhas/:id/mapas/:mapa: apaga o mapa, os snapshots e os arquivos no R2. */
export async function apagarMapa(
  env: Env,
  c: string,
  m: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  exigirIdMapa(m);
  const [r] = await env.DB.batch([
    env.DB.prepare('DELETE FROM mapas WHERE id = ? AND campanha_id = ?').bind(m, c),
  ]);
  if (!r?.meta.changes) throw new ErroHttp(404, 'Mapa não encontrado.');
  await env.DB.batch([
    sqlEvento(env, {
      campanhaId: c,
      usuarioId: usuario.id,
      tipo: 'mapa_apagado',
      detalhe: { mapaId: m },
    }),
  ]);
  let cursor: string | undefined;
  do {
    const lista = await env.ARQUIVOS.list({ prefix: prefixo(c, m), ...(cursor ? { cursor } : {}) });
    if (lista.objects.length) await env.ARQUIVOS.delete(lista.objects.map((o) => o.key));
    cursor = lista.truncated ? lista.cursor : undefined;
  } while (cursor);
  return new Response(null, { status: 204 });
}

/* ---------- fotos dos jogadores (os 5 espaços da campanha) ---------- */

const FOTO = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const TAMANHO_MAX_FOTO = 200 * 1024;

/** GET /api/campanhas/:id/jogadores → fotos em data URL (são pequenas: 160×160 JPEG). */
export async function listarJogadores(env: Env, c: string, usuario: Usuario): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  const { results } = await env.DB.prepare(
    'SELECT slot, nome, foto_key FROM jogadores WHERE campanha_id = ? ORDER BY slot',
  )
    .bind(c)
    .all<{ slot: number; nome: string; foto_key: string | null }>();
  const saida = await Promise.all(
    results.map(async (j) => {
      let foto: string | null = null;
      if (j.foto_key) {
        const obj = await env.ARQUIVOS.get(j.foto_key);
        if (obj) {
          const b = new Uint8Array(await obj.arrayBuffer());
          let bin = '';
          for (let i = 0; i < b.length; i += 0x8000)
            bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
          foto = `data:${obj.httpMetadata?.contentType ?? 'image/jpeg'};base64,${btoa(bin)}`;
        }
      }
      return { slot: j.slot, nome: j.nome, foto };
    }),
  );
  return json(saida);
}

/** PUT /api/campanhas/:id/jogadores/:slot { nome?, foto: dataURL | null } */
export async function gravarJogador(
  env: Env,
  req: Request,
  c: string,
  slotTexto: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  const slot = Number(slotTexto);
  if (!Number.isInteger(slot) || slot < 0 || slot > 4)
    throw new ErroHttp(404, 'Espaço de jogador inválido.');
  const p = await lerJson<{ nome: string; foto: string | null }>(req);
  const nome = typeof p.nome === 'string' ? p.nome.trim().slice(0, 40) : '';
  let fotoKey: string | null = null;
  if (typeof p.foto === 'string') {
    const m = FOTO.exec(p.foto);
    if (!m || p.foto.length > TAMANHO_MAX_FOTO) throw new ErroHttp(415, 'Foto inválida.');
    const bytes = Uint8Array.from(atob(m[2]!), (ch) => ch.charCodeAt(0));
    const tipo = tipoPelosBytes(bytes);
    if (!tipo) throw new ErroHttp(415, 'Foto inválida.');
    fotoKey = `campanhas/${c}/fotos/${await sha256Bytes(bytes)}`;
    if (!(await env.ARQUIVOS.head(fotoKey)))
      await env.ARQUIVOS.put(fotoKey, bytes, { httpMetadata: { contentType: tipo } });
  } else if (p.foto !== null && p.foto !== undefined) throw new ErroHttp(400, 'Foto inválida.');
  await env.DB.prepare(
    `INSERT INTO jogadores (campanha_id, slot, nome, foto_key) VALUES (?, ?, ?, ?)
     ON CONFLICT (campanha_id, slot) DO UPDATE SET nome = excluded.nome, foto_key = excluded.foto_key`,
  )
    .bind(c, slot, nome, fotoKey)
    .run();
  return new Response(null, { status: 204 });
}
