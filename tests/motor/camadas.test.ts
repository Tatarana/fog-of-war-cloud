import { describe, expect, it } from 'vitest';
import {
  ESCURIDAO_LEMBRADA,
  OPCOES_PADRAO,
  carimbar,
  comporCobertura,
  comporEscuridao,
  escalaDasCamadas,
  marcarTrajetoNaMemoria,
  preencherTudo,
  type Camada,
  type Contexto2D,
} from '../../src/motor';
import { cripta } from './cenas';

/** Contexto 2D falso que registra as operações, para conferir a ordem de composição. */
function camadaGravadora(nome: string): Camada & { ops: string[] } {
  const ops: string[] = [];
  const registra =
    (op: string) =>
    (...args: unknown[]) => {
      ops.push(
        `${op}(${args.map((a) => (typeof a === 'object' && a ? ((a as { nome?: string }).nome ?? '…') : String(a))).join(',')})`,
      );
    };
  const estado = {
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '#000' as unknown,
  };
  const ctx = new Proxy(estado, {
    get(alvo, chave: string) {
      if (chave in alvo) return alvo[chave as keyof typeof alvo];
      if (chave === 'createRadialGradient') return () => ({ addColorStop() {} });
      return registra(chave);
    },
    set(alvo, chave: string, valor) {
      if (chave === 'globalCompositeOperation') ops.push(`modo=${String(valor)}`);
      if (chave === 'fillStyle' && typeof valor === 'string') ops.push(`cor=${valor}`);
      (alvo as Record<string, unknown>)[chave] = valor;
      return true;
    },
  }) as unknown as Contexto2D;
  return { ctx, imagem: { nome } as unknown as CanvasImageSource, largura: 100, altura: 70, ops };
}

describe('escalaDasCamadas', () => {
  it('limita o lado maior a 1800 px e nunca amplia', () => {
    expect(escalaDasCamadas(3600, 1800)).toEqual({ K: 0.5, largura: 1800, altura: 900 });
    expect(escalaDasCamadas(1000, 700)).toEqual({ K: 1, largura: 1000, altura: 700 });
  });
});

describe('pincel e preencher', () => {
  it('revelar apaga (destination-out); cobrir pinta (source-over)', () => {
    const nevoa = camadaGravadora('nevoa');
    carimbar(nevoa, 1, 10, 10, 5, true);
    expect(nevoa.ops[0]).toBe('modo=destination-out');
    expect(nevoa.ops.at(-1)).toBe('modo=source-over');
  });

  it('cobrir tudo também apaga a memória; revelar tudo não mexe nela', () => {
    const nevoa = camadaGravadora('nevoa');
    const memoria = camadaGravadora('memoria');
    preencherTudo(nevoa, memoria, true);
    expect(memoria.ops).toEqual([]);
    preencherTudo(nevoa, memoria, false);
    expect(memoria.ops).toEqual(['clearRect(0,0,100,70)']);
  });
});

describe('comporCobertura', () => {
  it('névoa, depois memória (se lembrar) e visão de cada token, em destination-out', () => {
    const [cob, nevoa, mem] = ['cobertura', 'nevoa', 'memoria'].map(camadaGravadora) as [
      ReturnType<typeof camadaGravadora>,
      ReturnType<typeof camadaGravadora>,
      ReturnType<typeof camadaGravadora>,
    ];
    const mudou = comporCobertura(cob, nevoa, mem, 1, cripta(), {
      ...OPCOES_PADRAO,
      lembrarVisto: true,
    });

    expect(mudou).toBe(true);
    expect(cob.ops.slice(0, 5)).toEqual([
      'modo=source-over',
      'clearRect(0,0,100,70)',
      'drawImage(nevoa,0,0)',
      'modo=destination-out',
      'drawImage(memoria,0,0)',
    ]);
    expect(cob.ops.filter((o) => o === 'fill()')).toHaveLength(1); // 1 token, sem objetos
    expect(mem.ops.filter((o) => o === 'fill()')).toHaveLength(1);
    expect(cob.ops.at(-1)).toBe('modo=source-over');
  });

  it('sem "revelar ao mover", só a névoa do mestre vale e a memória não muda', () => {
    const [cob, nevoa, mem] = ['c', 'n', 'm'].map(camadaGravadora) as [
      ReturnType<typeof camadaGravadora>,
      ReturnType<typeof camadaGravadora>,
      ReturnType<typeof camadaGravadora>,
    ];
    expect(
      comporCobertura(cob, nevoa, mem, 1, cripta(), { ...OPCOES_PADRAO, revelarAoMover: false }),
    ).toBe(false);
    expect(cob.ops).not.toContain('fill()');
    expect(mem.ops).toEqual([]);
  });
});

describe('comporEscuridao', () => {
  it('com "lembrar", o fundo é só escurecido; cada luz abre uma área recortada', () => {
    const esc = camadaGravadora('escuridao');
    const c = { ...cripta(), jogadores: [{ x: 200, y: 350, torch: true }] };
    comporEscuridao(esc, 1, c, { ...OPCOES_PADRAO, lembrarVisto: true });
    expect(esc.ops).toContain(`cor=${ESCURIDAO_LEMBRADA}`);
    expect(esc.ops.filter((o) => o === 'clip()')).toHaveLength(1);
  });
});

describe('marcarTrajetoNaMemoria', () => {
  it('guarda a visão dos pontos intermediários; trajeto curto não muda nada', () => {
    const mem = camadaGravadora('memoria');
    expect(
      marcarTrajetoNaMemoria(
        mem,
        1,
        cripta(),
        OPCOES_PADRAO,
        { x: 200, y: 350 },
        { x: 300, y: 350 },
      ),
    ).toBe(true);
    expect(mem.ops.filter((o) => o === 'fill()')).toHaveLength(2);
    const outra = camadaGravadora('memoria');
    expect(
      marcarTrajetoNaMemoria(
        outra,
        1,
        cripta(),
        OPCOES_PADRAO,
        { x: 200, y: 350 },
        { x: 210, y: 350 },
      ),
    ).toBe(false);
  });
});
