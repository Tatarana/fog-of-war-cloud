import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [cloudflare()],
  server: {
    // Permite abrir o ambiente local pelo túnel temporário (npm run tunnel).
    allowedHosts: ['.trycloudflare.com'],
  },
});
