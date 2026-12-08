/** Limites compartilhados entre o front e o Worker (docs/arquitetura-cloud.md §5.3). */

/** Tamanho máximo, em bytes, de uma mensagem WebSocket aceita pela sala. */
export const TAMANHO_MAX_MENSAGEM = 256 * 1024;

/** Nome da campanha usada pela página de diagnóstico do ambiente local. */
export const MESA_DIAGNOSTICO = 'diagnostico';

/** Ids de mesa aceitos na URL: letras, números, hífen e sublinhado. */
export const ID_MESA = /^[\w-]{1,64}$/;
