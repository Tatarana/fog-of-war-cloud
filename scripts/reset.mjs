// Apaga o estado local (D1, R2 e Durable Objects em .wrangler/state), reaplica as migrations e o seed.
import { rmSync } from 'node:fs';
import { wrangler } from './wrangler.mjs';

rmSync('.wrangler/state', { recursive: true, force: true });
console.log('Estado local apagado (.wrangler/state).');
wrangler(['d1', 'migrations', 'apply', 'DB', '--local']);
await import('./seed.mjs');
