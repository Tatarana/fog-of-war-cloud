/**
 * Instalação como app (PWA). O service worker (`src/sw/sw.js`, gerado no build com a lista de arquivos)
 * guarda o editor para abrir sem internet na mesa. Em desenvolvimento ele não é registrado, para o Vite
 * recarregar os módulos normalmente.
 */
export function registrarServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((erro: unknown) => {
      console.warn('Service worker não registrado:', erro);
    });
  });
}
