/** Tokens aleatórios e hashes (docs/arquitetura-cloud.md §4.1: tokens só são guardados como hash). */

const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/** Token opaco de 256 bits, em base64url (43 caracteres). */
export const tokenAleatorio = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));

/** SHA-256 em hexadecimal. */
export async function sha256(texto: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Formato de um token gerado por `tokenAleatorio` (para recusar lixo antes de ir ao banco). */
export const TOKEN_VALIDO = /^[A-Za-z0-9_-]{43}$/;

/** SHA-256 de bytes, em hexadecimal (identifica imagens pelo conteúdo). */
export async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
