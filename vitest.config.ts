import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        // Motor de visão e névoa: código puro, roda no Node.
        test: { name: 'motor', include: ['tests/motor/**/*.test.ts'], environment: 'node' },
      },
      {
        // Worker e Durable Object: rodam no workerd, com D1, R2 e DO locais e isolados por teste.
        plugins: [
          cloudflareTest(async () => ({
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: { bindings: { TEST_MIGRATIONS: await readD1Migrations('./migrations') } },
          })),
        ],
        test: {
          name: 'worker',
          include: ['tests/worker/**/*.test.ts'],
          setupFiles: ['./tests/worker/preparar.ts'],
        },
      },
    ],
  },
});
