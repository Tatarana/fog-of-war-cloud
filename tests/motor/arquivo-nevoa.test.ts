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

describe('fidelidade do import (B-1, arquivo SINTÉTICO com todos os campos)', () => {
  /** Monta o arquivo exatamente como o `buildExport` da v1 (nevoa-de-guerra.html). */
  function exportacaoDaV1(
    mapas: { cab: Record<string, unknown>; blobs: Blob[] }[],
    tokens: (string | null)[],
  ): Blob {
    const hdr = { v: 1, tokens, maps: mapas.map((m) => m.cab) };
    const h = new TextEncoder().encode(JSON.stringify(hdr));
    const pre = new Uint8Array(8);
    pre.set([78, 68, 71, 49]);
    new DataView(pre.buffer).setUint32(4, h.length);
    return new Blob([pre, h, ...mapas.flatMap((m) => m.blobs)], {
      type: 'application/octet-stream',
    });
  }

  const foto = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ';
  const estado = {
    walls: [
      { a: [0, 0], b: [100, 0], door: false, open: false },
      { a: [100, 0], b: [100, 50], door: true, open: true },
      { a: [100, 50], b: [100, 100], door: true, open: false },
    ],
    tokPos: [
      { x: 10, y: 20, torch: true, infra: 60 },
      null,
      { x: 30, y: 40, torch: false, infra: 0 },
      null,
      null,
    ],
    crit: [
      {
        id: 'c1',
        name: 'Goblin 1',
        kind: 'monster',
        data: foto,
        x: 50,
        y: 60,
        show: false,
        scale: 1,
        torch: true,
        cold: false,
      },
      {
        id: 'c2',
        name: 'Esqueleto',
        kind: 'monster',
        data: '',
        x: 70,
        y: 80,
        show: true,
        scale: 2,
        torch: false,
        cold: true,
      },
      {
        id: 'c3',
        name: 'Taverneira',
        kind: 'npc',
        data: '',
        x: 90,
        y: 10,
        show: false,
        scale: 0.5,
        torch: false,
        cold: false,
      },
    ],
    grid: {
      px: 50,
      ox: 3,
      oy: 7,
      pl: 12,
      grp: { on: true, x: 40, y: 40, rs: 4.5 },
      torch: { ft: 30, mem: true },
      objs: [
        { id: 'o1', k: 'c', x: 20, y: 20, r: 8 },
        { id: 'o2', k: 'r', x1: 60, y1: 60, x2: 80, y2: 70 },
      ],
      lights: [
        { id: 'l1', x: 5, y: 5, ft: 20, on: true },
        { id: 'l2', x: 15, y: 5, ft: 40, on: false },
      ],
      pins: [
        {
          id: 'p1',
          x: 10,
          y: 10,
          kind: 'room',
          n: '1',
          title: 'Entrada',
          text: 'Texto fictício.',
          notes: 'Notas fictícias.',
          near: 0,
          shown: false,
          fired: true,
        },
        {
          id: 'p2',
          x: 20,
          y: 10,
          kind: 'trap',
          n: '',
          title: 'Fosso',
          text: '',
          notes: '',
          near: 10,
          shown: true,
          fired: false,
        },
        {
          id: 'p3',
          x: 30,
          y: 10,
          kind: 'loot',
          n: '',
          title: '',
          text: '',
          notes: '',
          near: 5,
          shown: false,
          fired: false,
        },
        {
          id: 'p4',
          x: 40,
          y: 10,
          kind: 'secret',
          n: 'S',
          title: 'Passagem',
          text: '',
          notes: '',
          near: 15,
          shown: false,
          fired: true,
        },
      ],
    },
  };

  it('preserva todos os campos de dois mapas, as imagens, a névoa, a memória e as fotos', async () => {
    const img1 = new Blob(['IMAGEM-1'], { type: 'image/png' });
    const nev1 = new Blob(['NEVOA-1'], { type: 'image/png' });
    const mem1 = new Blob(['MEMORIA-1'], { type: 'image/png' });
    const img2 = new Blob(['IMAGEM-2-sem-nevoa'], { type: 'image/jpeg' });
    const arquivo = exportacaoDaV1(
      [
        {
          cab: {
            id: 'm1',
            name: 'Andar 1',
            ...estado,
            mapType: 'image/png',
            mapLen: img1.size,
            fogLen: nev1.size,
            seenLen: mem1.size,
          },
          blobs: [img1, nev1, mem1],
        },
        {
          cab: {
            id: 'm2',
            name: 'Andar 2',
            walls: [],
            tokPos: null,
            crit: [],
            grid: null,
            mapType: 'image/jpeg',
            mapLen: img2.size,
            fogLen: 0,
            seenLen: 0,
          },
          blobs: [img2],
        },
      ],
      [foto, null, foto, null, null],
    );

    const lido = await lerArquivoNevoa(arquivo);
    expect(lido.fotos).toEqual([foto, null, foto, null, null]);
    const [a, b] = lido.mapas;
    expect(a!.id).toBe('m1');
    expect(a!.nome).toBe('Andar 1');
    expect(a!.estado).toEqual(estado);
    expect(await a!.imagem.text()).toBe('IMAGEM-1');
    expect(await a!.nevoa!.text()).toBe('NEVOA-1');
    expect(await a!.memoria!.text()).toBe('MEMORIA-1');
    expect(b!.estado).toEqual({ walls: [], tokPos: null, crit: [], grid: null });
    expect(b!.imagem.type).toBe('image/jpeg');
    expect(await b!.imagem.text()).toBe('IMAGEM-2-sem-nevoa');
    expect(b!.nevoa).toBeNull();

    // E a volta: exportar de novo e ler dá o mesmo conteúdo.
    const relido = await lerArquivoNevoa(montarArquivoNevoa(lido));
    expect(relido.mapas.map((m) => m.estado)).toEqual(lido.mapas.map((m) => m.estado));
    expect(await relido.mapas[0]!.memoria!.text()).toBe('MEMORIA-1');
  });
});
