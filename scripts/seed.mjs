// Carrega os dados FICTÍCIOS de desenvolvimento no D1 e no R2 locais (nunca remotos).
import { wrangler } from './wrangler.mjs';

wrangler(['d1', 'execute', 'DB', '--local', '--file', 'seeds/dev.sql']);
wrangler([
  'r2',
  'object',
  'put',
  'nevoa-arquivos/campanhas/c-cripta/mapas/m-salao/imagem/salao.svg',
  '--file',
  'seeds/arquivos/salao.svg',
  '--content-type',
  'image/svg+xml',
  '--local',
]);
console.log('\nSeed de desenvolvimento carregado (D1 + R2 locais).');
