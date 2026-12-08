/** Utilidades HTTP do Worker: respostas JSON, erros, leitura de corpo e roteamento simples. */

export class ErroHttp extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = 'ErroHttp';
  }
}

export const json = (dados: unknown, status = 200, headers?: HeadersInit): Response => {
  const h = new Headers(headers);
  h.set('Cache-Control', 'no-store');
  return Response.json(dados, { status, headers: h });
};

export const erro = (status: number, mensagem: string): Response =>
  json({ erro: mensagem }, status);

/** Tamanho máximo de um corpo JSON da API. */
const CORPO_MAX = 16 * 1024;

/** Lê o corpo como JSON (objeto), com limite de tamanho. Lança `ErroHttp` 400/413. */
export async function lerJson<T extends object>(req: Request): Promise<Partial<T>> {
  const texto = await req.text();
  if (texto.length > CORPO_MAX) throw new ErroHttp(413, 'Corpo grande demais.');
  if (!texto) return {};
  let dados: unknown;
  try {
    dados = JSON.parse(texto);
  } catch {
    throw new ErroHttp(400, 'JSON inválido.');
  }
  if (!dados || typeof dados !== 'object' || Array.isArray(dados))
    throw new ErroHttp(400, 'Esperado um objeto JSON.');
  return dados as Partial<T>;
}

const SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Proteção contra CSRF (docs/arquitetura-cloud.md §5.2): além do `SameSite=Lax`, toda requisição que altera
 * dados precisa vir da própria origem, conferida pelo header `Origin`.
 */
export function origemPermitida(req: Request): boolean {
  if (SEGUROS.has(req.method)) return true;
  const origem = req.headers.get('Origin');
  return !!origem && origem === new URL(req.url).origin;
}

export type Parametros = Record<string, string>;

export interface Rota<C> {
  metodo: string;
  padrao: URLPattern;
  executar: (ctx: C, params: Parametros) => Promise<Response> | Response;
}

/** Cria uma rota. `caminho` no formato do URLPattern, ex.: `/api/campanhas/:id`. */
export const rota = <C>(
  metodo: string,
  caminho: string,
  executar: Rota<C>['executar'],
): Rota<C> => ({ metodo, padrao: new URLPattern({ pathname: caminho }), executar });

/** Acha a rota. Devolve 405 se o caminho existe com outro método. */
export function encontrarRota<C>(
  rotas: readonly Rota<C>[],
  metodo: string,
  url: URL,
): { rota: Rota<C>; params: Parametros } | 'metodo' | null {
  let caminhoExiste = false;
  for (const r of rotas) {
    const m = r.padrao.exec({ pathname: url.pathname });
    if (!m) continue;
    caminhoExiste = true;
    if (r.metodo === metodo) {
      const params: Parametros = {};
      for (const [k, v] of Object.entries(m.pathname.groups)) if (v !== undefined) params[k] = v;
      return { rota: r, params };
    }
  }
  return caminhoExiste ? 'metodo' : null;
}
