import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig, type Plugin } from 'vite';

/** Arquivos de `public/` que o service worker guarda para abrir sem internet. */
const PUBLICOS = [
  '/manifest.webmanifest',
  '/icone.svg',
  '/icone-192.png',
  '/icone-512.png',
  '/icone-maskable-512.png',
];

/**
 * Gera `sw.js` no build do cliente a partir de `src/sw/sw.js`, com a lista de arquivos do editor e uma versão
 * derivada deles (muda a cada build com conteúdo diferente, o que renova o cache nos aparelhos).
 */
function serviceWorker(): Plugin {
  return {
    name: 'nevoa-service-worker',
    apply: 'build',
    generateBundle(_, bundle) {
      if (this.environment.name !== 'client') return;
      const doEditor = Object.keys(bundle).filter(
        (f) =>
          !f.startsWith('.') &&
          !f.endsWith('.map') &&
          !f.endsWith('.html') &&
          !/^assets\/(diagnostico|conta|ver|tela)-/.test(f),
      );
      const arquivos = ['/', ...doEditor.map((f) => '/' + f), ...PUBLICOS];
      const modelo = readFileSync(resolve(import.meta.dirname, 'src/sw/sw.js'), 'utf8');
      const hash = createHash('sha256').update(modelo);
      for (const [nome, item] of Object.entries(bundle))
        hash.update(nome).update(item.type === 'chunk' ? item.code : String(item.source));
      const versao = hash.digest('hex').slice(0, 12);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: modelo
          .replace("'__VERSAO__'", JSON.stringify(versao))
          .replace('/* __ARQUIVOS__ */ []', JSON.stringify(arquivos)),
      });
    },
  };
}

export default defineConfig({
  plugins: [cloudflare(), serviceWorker()],
  environments: {
    // Só o cliente tem páginas; o Worker continua com a própria entrada (wrangler.jsonc).
    client: {
      build: {
        rolldownOptions: {
          input: {
            editor: resolve(import.meta.dirname, 'index.html'),
            diagnostico: resolve(import.meta.dirname, 'diagnostico.html'),
            conta: resolve(import.meta.dirname, 'conta.html'),
            ver: resolve(import.meta.dirname, 'ver.html'),
            tela: resolve(import.meta.dirname, 'tela.html'),
          },
        },
      },
    },
  },
  server: {
    // Permite abrir o ambiente local pelo túnel temporário (npm run tunnel).
    allowedHosts: ['.trycloudflare.com'],
  },
});
