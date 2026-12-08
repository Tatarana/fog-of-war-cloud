/** Atalhos de DOM do editor. Os ids são os mesmos da v1 (index.html). */

export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Elemento não encontrado: #${id}`);
  return el as T;
}

export const entrada = (id: string): HTMLInputElement => $<HTMLInputElement>(id);
export const lista = (id: string): HTMLSelectElement => $<HTMLSelectElement>(id);
export const area = (id: string): HTMLTextAreaElement => $<HTMLTextAreaElement>(id);
export const botao = (id: string): HTMLButtonElement => $<HTMLButtonElement>(id);

/** Valor numérico de um controle (range, number). */
export const numero = (id: string): number => +entrada(id).value;
export const marcado = (id: string): boolean => entrada(id).checked;

/** Escapa texto para interpolar em HTML. */
export const esc = (t: unknown): string =>
  String(t).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

/** Escapa uma URL de imagem para atributo `src` (só aceita data: e blob:). */
export const srcSeguro = (url: string): string =>
  /^(data:image\/|blob:)/.test(url) ? esc(url) : '';

let tempoAviso = 0;

/** Mensagem rápida no rodapé do mapa. */
export function avisar(texto: string): void {
  const m = $('msg');
  m.textContent = texto;
  m.classList.add('show');
  clearTimeout(tempoAviso);
  tempoAviso = window.setTimeout(() => m.classList.remove('show'), 2600);
}

export const mostrar = (id: string, visivel: boolean, display = 'flex'): void => {
  $(id).style.display = visivel ? display : 'none';
};
export const visivel = (id: string): boolean => $(id).style.display === 'flex';

/** Iniciais de um nome, para o token sem foto. */
export const iniciais = (n: string): string =>
  String(n)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || '')
    .join('')
    .toUpperCase() || '?';

export const novoId = (): string =>
  Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);

export const carregarImagem = (src: string): Promise<HTMLImageElement | null> =>
  new Promise((ok) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => ok(null);
    i.src = src;
  });

/** Recorta o centro quadrado de uma foto em 160×160 (token). */
export async function fotoDeToken(
  arquivo: Blob,
): Promise<{ img: HTMLCanvasElement; data: string }> {
  const bmp = await createImageBitmap(arquivo);
  const c = document.createElement('canvas');
  const q = Math.min(bmp.width, bmp.height);
  c.width = c.height = 160;
  c.getContext('2d')!.drawImage(
    bmp,
    (bmp.width - q) / 2,
    (bmp.height - q) / 2,
    q,
    q,
    0,
    0,
    160,
    160,
  );
  bmp.close();
  return { img: c, data: c.toDataURL('image/jpeg', 0.85) };
}
