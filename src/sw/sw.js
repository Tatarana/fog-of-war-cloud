// Service worker do editor do mestre (PWA). O build (vite.config.ts) troca a lista e a versão abaixo.
// Estratégia: páginas pela rede primeiro (com o cache como reserva, para abrir sem internet na mesa);
// arquivos com hash pelo cache primeiro. A API (/api/*) nunca passa pelo cache.

const VERSAO = '__VERSAO__';
const ARQUIVOS = /* __ARQUIVOS__ */ [];
const CACHE = `nevoa-${VERSAO}`;
const ESPERA_REDE_MS = 3000;
// Os arquivos são estáticos e do mesmo domínio: o `Vary: Origin` do servidor não deve impedir o cache de casar
// (o pedido de um script de módulo leva `Origin`; o da instalação, não).
const BUSCA = { ignoreVary: true };

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(ARQUIVOS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((nomes) =>
        Promise.all(
          nomes.filter((n) => n.startsWith('nevoa-') && n !== CACHE).map((n) => caches.delete(n)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** Rede com prazo: numa rede ruim, desiste e usa o cache. */
function redeComPrazo(pedido) {
  return new Promise((ok, falha) => {
    const t = setTimeout(() => falha(new Error('rede lenta')), ESPERA_REDE_MS);
    fetch(pedido).then(
      (r) => {
        clearTimeout(t);
        ok(r);
      },
      (erro) => {
        clearTimeout(t);
        falha(erro);
      },
    );
  });
}

self.addEventListener('fetch', (e) => {
  const pedido = e.request;
  const url = new URL(pedido.url);
  if (
    pedido.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/')
  )
    return;

  if (pedido.mode === 'navigate') {
    e.respondWith(
      // A página em cache é só a da instalação: ela aponta para os arquivos desta mesma versão.
      redeComPrazo(pedido).catch(() =>
        caches.match(pedido, BUSCA).then((r) => r ?? caches.match('/', BUSCA)),
      ),
    );
    return;
  }

  e.respondWith(caches.match(pedido, BUSCA).then((r) => r ?? fetch(pedido)));
});
