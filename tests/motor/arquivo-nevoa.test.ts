import { describe, expect, it } from 'vitest';
import {
  ArquivoNevoaInvalido,
  lerArquivoNevoa,
  montarArquivoNevoa,
  type MapaGuardado,
} from '../../src/motor';

const mapa = (id: string, comNevoa: boolean): MapaGuardado => ({
  id,
  nome: `Mapa ${id}`,
  estado: {
    walls: [{ a: [0, 0], b: [10, 0], door: true, open: false }],
    tokPos: [{ x: 5, y: 5, torch: true, infra: 60 }, null, null, null, null],
    crit: [{ id: 'k', name: 'Goblin', kind: 'monster', x: 1, y: 2 }],
    grid: { px: 50, ox: 0, oy: 0, pl: 10 },
  },
  imagem: new Blob(['imagem-' + id], { type: 'image/svg+xml' }),
  nevoa: comNevoa ? new Blob(['nevoa-' + id], { type: 'image/png' }) : null,
  memoria: comNevoa ? new Blob(['memoria'], { type: 'image/png' }) : null,
});

describe('arquivo .nevoa', () => {
  it('ida e volta preserva estado e imagens', async () => {
    const arq = montarArquivoNevoa({
      fotos: ['data:x', null],
      mapas: [mapa('a', true), mapa('b', false)],
    });
    const lido = await lerArquivoNevoa(arq);
    expect(lido.fotos).toEqual(['data:x', null]);
    expect(lido.mapas.map((m) => m.id)).toEqual(['a', 'b']);
    expect(await lido.mapas[0]!.imagem.text()).toBe('imagem-a');
    expect(lido.mapas[0]!.imagem.type).toBe('image/svg+xml');
    expect(await lido.mapas[0]!.nevoa!.text()).toBe('nevoa-a');
    expect(lido.mapas[1]!.nevoa).toBeNull();
    expect(await lido.mapas[1]!.imagem.text()).toBe('imagem-b');
    expect(lido.mapas[0]!.estado.crit[0]).toMatchObject({ name: 'Goblin', scale: 1, show: false });
    expect(lido.mapas[0]!.estado.tokPos![0]).toEqual({ x: 5, y: 5, torch: true, infra: 60 });
  });

  it('começa com NDG1 e o tamanho do cabeçalho', async () => {
    const bytes = new Uint8Array(await montarArquivoNevoa({ fotos: [], mapas: [] }).arrayBuffer());
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('NDG1');
    expect(new DataView(bytes.buffer).getUint32(4)).toBe(bytes.length - 8);
  });

  it('recusa arquivos que não são exportação', async () => {
    await expect(lerArquivoNevoa(new Blob(['PNG qualquer coisa']))).rejects.toBeInstanceOf(
      ArquivoNevoaInvalido,
    );
    const pre = new Uint8Array([78, 68, 71, 49, 0, 0, 0, 200]);
    await expect(lerArquivoNevoa(new Blob([pre, '{}']))).rejects.toThrow(/cabeçalho maior/);
  });

  it('recusa tamanhos que passam do fim do arquivo', async () => {
    const json = new TextEncoder().encode(JSON.stringify({ v: 1, maps: [{ mapLen: 999 }] }));
    const pre = new Uint8Array(8);
    pre.set([78, 68, 71, 49]);
    new DataView(pre.buffer).setUint32(4, json.length);
    await expect(lerArquivoNevoa(new Blob([pre, json, 'abc']))).rejects.toThrow(/truncados/);
  });
});
