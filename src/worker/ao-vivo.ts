/**
 * Entrada na sala ao vivo e imagens do mapa (docs/arquitetura-cloud.md §5.3 e §5.4).
 *
 * - GET /api/campanhas/:id/ao-vivo (WebSocket): o Worker autentica pela sessão, descobre o papel na
 *   campanha e encaminha à sala com o papel nos headers internos. Dono e mestre entram como `mestre`.
 * - PUT /api/campanhas/:id/imagens: o mestre envia a imagem do mapa em uso; ela vai para o R2 privado,
 *   identificada pelo hash do conteúdo.
 * - GET /api/campanhas/:id/imagens/:hash: membros baixam a imagem, mas só se ela estiver no frame atual.
 */
import type { Usuario } from '../shared/api';
import { HASH_VALIDO, TAMANHO_MAX_IMAGEM, TIPOS_IMAGEM } from '../shared/protocolo';
import { exigirPapel } from './campanhas';
import { sha256Bytes } from './cripto';
import { ErroHttp, erro, json } from './http';
import { HEADER_PAPEL, HEADER_USUARIO } from './mesa';

/** Conexão WebSocket do mestre ou do jogador. */
export async function conectarAoVivo(
  env: Env,
  req: Request,
  id: string,
  usuario: Usuario,
): Promise<Response> {
  if (req.headers.get('Upgrade') !== 'websocket') return erro(426, 'Esperado WebSocket.');
  // Contra sequestro de WebSocket por outro site: a conexão precisa vir da própria origem.
  if (req.headers.get('Origin') !== new URL(req.url).origin)
    return erro(403, 'Origem não permitida.');
  const papel = await exigirPapel(env, id, usuario, ['dono', 'mestre', 'jogador']);
  const encaminhado = new Request(req);
  // `?como=jogador`: o mestre também pode só assistir (no tablet dele). Só rebaixa, nunca promove.
  const soAssistir = papel === 'jogador' || new URL(req.url).searchParams.get('como') === 'jogador';
  encaminhado.headers.set(HEADER_PAPEL, soAssistir ? 'jogador' : 'mestre');
  encaminhado.headers.set(HEADER_USUARIO, usuario.id);
  return env.MESA.getByName(id).fetch(encaminhado);
}

/** Confere os primeiros bytes: o conteúdo precisa ser mesmo do tipo declarado. */
export function tipoPelosBytes(b: Uint8Array): (typeof TIPOS_IMAGEM)[number] | null {
  const ini = (...v: number[]): boolean => v.every((x, i) => b[i] === x);
  if (ini(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (ini(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (
    ini(0x52, 0x49, 0x46, 0x46) &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42 &&
    b[11] === 0x50
  )
    return 'image/webp';
  return null;
}

const chave = (campanha: string, hash: string): string => `campanhas/${campanha}/ao-vivo/${hash}`;

/** PUT /api/campanhas/:id/imagens (dono e mestre) */
export async function enviarImagem(
  env: Env,
  req: Request,
  id: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, id, usuario, ['dono', 'mestre']);
  const declarado = Number(req.headers.get('Content-Length') ?? '0');
  if (declarado > TAMANHO_MAX_IMAGEM)
    throw new ErroHttp(413, 'Imagem grande demais (máximo 20 MB).');
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.byteLength > TAMANHO_MAX_IMAGEM)
    throw new ErroHttp(413, 'Imagem grande demais (máximo 20 MB).');
  const tipo = tipoPelosBytes(bytes);
  if (!tipo || tipo !== req.headers.get('Content-Type'))
    throw new ErroHttp(415, 'Envie uma imagem PNG, JPEG ou WebP.');
  const hash = await sha256Bytes(bytes);
  const k = chave(id, hash);
  if (!(await env.ARQUIVOS.head(k)))
    await env.ARQUIVOS.put(k, bytes, { httpMetadata: { contentType: tipo } });
  return json({ hash }, 201);
}

/** GET /api/campanhas/:id/imagens/:hash (membros; só a imagem do frame atual) */
export async function baixarImagem(
  env: Env,
  id: string,
  hash: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, id, usuario, ['dono', 'mestre', 'jogador']);
  if (!HASH_VALIDO.test(hash)) return erro(404, 'Imagem não encontrada.');
  return servirImagem(env, id, hash);
}

/** Entrega a imagem do R2 se ela estiver no frame atual da campanha (quem chama já autorizou). */
export async function servirImagem(env: Env, campanhaId: string, hash: string): Promise<Response> {
  if (!(await env.MESA.getByName(campanhaId).imagemPermitida(hash)))
    return erro(404, 'Imagem não encontrada.');
  const obj = await env.ARQUIVOS.get(chave(campanhaId, hash));
  if (!obj) return erro(404, 'Imagem não encontrada.');
  return new Response(obj.body, {
    headers: {
      'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
      // Conteúdo endereçado pelo hash: nunca muda. "private": só o navegador guarda.
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
