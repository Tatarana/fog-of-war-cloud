import { describe, expect, it } from 'vitest';
import {
  OPCOES_PADRAO,
  alcanceDaLinhaDeVisao,
  bloqueadores,
  celula,
  cenaDoEstado,
  escondidaDosJogadores,
  escuridaoAtiva,
  fontesDeLuz,
  infravisaoVe,
  pinPerto,
  pinsADisparar,
  pinsNoTrajeto,
  pontosDoTrajeto,
  raioDaTocha,
  type Amostras,
  type Cena,
  type Pin,
} from '../../src/motor';
import { cripta } from './cenas';

/** Amostras fixas: tudo aberto/coberto e tudo claro/escuro. */
const amostras = (cobertura: number, escuridao: number): Amostras => ({
  cobertura: () => cobertura,
  escuridao: () => escuridao,
});

describe('grid e luz', () => {
  it('sem grid calibrado, 1 quadrado = 1/25 da largura', () => {
    expect(celula({ ...cripta(), gridPx: 0 })).toBe(40);
    expect(celula(cripta())).toBe(50);
  });

  it('tocha de 40 ft = 8 quadrados', () => {
    expect(raioDaTocha(cripta())).toBe(400);
  });

  it('fontes: tochas de jogadores e criaturas e luzes acesas (apagadas não contam)', () => {
    const c: Cena = {
      ...cripta(),
      jogadores: [{ x: 1, y: 1, torch: true }, null, { x: 2, y: 2 }],
      criaturas: [{ id: 'a', name: 'A', kind: 'npc', x: 3, y: 3, torch: true }],
      luzes: [
        { x: 4, y: 4, ft: 20, on: true },
        { x: 5, y: 5, ft: 20, on: false },
      ],
    };
    expect(fontesDeLuz(c)).toEqual([
      { x: 1, y: 1, R: 400 },
      { x: 3, y: 3, R: 400 },
      { x: 4, y: 4, R: 200 },
    ]);
    expect(escuridaoAtiva(c)).toBe(true);
    expect(escuridaoAtiva(cripta())).toBe(false);
  });

  it('alcance da visão: 30% da largura / 2 sem luz; com luz, ao menos 3 tochas', () => {
    expect(alcanceDaLinhaDeVisao(cripta(), OPCOES_PADRAO)).toBe(150);
    const comLuz = { ...cripta(), jogadores: [{ x: 200, y: 350, torch: true }] };
    expect(alcanceDaLinhaDeVisao(comLuz, OPCOES_PADRAO)).toBe(1200);
  });

  it('porta aberta deixa de bloquear; objetos entram como segmentos', () => {
    expect(bloqueadores(cripta(false))).toHaveLength(9);
    expect(bloqueadores(cripta(true))).toHaveLength(8);
    const comBloco = {
      ...cripta(),
      objetos: [{ id: 'b', k: 'r', x1: 0, y1: 0, x2: 1, y2: 1 } as const],
    };
    expect(bloqueadores(comBloco)).toHaveLength(13);
  });
});

describe('criaturas: infravisão e esconderijo', () => {
  const noEscuro = (infra: number, portaAberta: boolean, cold = false): Cena => ({
    ...cripta(portaAberta),
    luzes: [{ x: 120, y: 120, ft: 5, on: true }], // há luz, mas longe da criatura
    jogadores: [{ x: 500, y: 350, infra }],
    criaturas: [{ id: 'g', name: 'Goblin', kind: 'monster', x: 700, y: 350, cold }],
  });
  const goblin = (c: Cena) => c.criaturas[0]!;

  // Jogador em x=500 e goblin em x=700: 200 px = 20 ft.
  it('jogador com infravisão vê criatura de sangue quente no escuro, com a porta aberta', () => {
    const c = noEscuro(60, true);
    expect(infravisaoVe(c, goblin(c), amostras(0, 255))).toBe(true);
    expect(escondidaDosJogadores(c, goblin(c), amostras(0, 255))).toBe(false);
  });

  it('não vê se a porta está fechada, se for de sangue frio, ou fora do alcance', () => {
    for (const c of [noEscuro(60, false), noEscuro(60, true, true), noEscuro(15, true)]) {
      expect(infravisaoVe(c, goblin(c), amostras(0, 255))).toBe(false);
      expect(escondidaDosJogadores(c, goblin(c), amostras(0, 255))).toBe(true);
    }
  });

  it('sob a névoa fica escondida; "sempre visível" nunca se esconde', () => {
    const c = cripta();
    const k = c.criaturas[0]!;
    expect(escondidaDosJogadores(c, k, amostras(255, 0))).toBe(true);
    expect(escondidaDosJogadores(c, k, amostras(0, 0))).toBe(false);
    expect(escondidaDosJogadores(c, { ...k, show: true }, amostras(255, 255))).toBe(false);
  });
});

describe('pins', () => {
  const armadilha: Pin = { id: 't', kind: 'trap', x: 400, y: 350, near: 10 }; // 10 ft = 100 px
  const sala: Pin = { id: 's', kind: 'room', x: 300, y: 300, n: '1' };

  it('aviso por proximidade só para pins ocultos com distância > 0', () => {
    const perto = { ...cripta(), jogadores: [{ x: 350, y: 350 }] };
    expect(pinPerto(perto, armadilha)).toBe(true);
    expect(pinPerto(cripta(), armadilha)).toBe(false);
    expect(pinPerto(perto, { ...armadilha, kind: 'room' })).toBe(false);
    expect(pinPerto(perto, { ...armadilha, near: 0 })).toBe(false);
  });

  it('o trajeto inteiro conta, não só o ponto final', () => {
    const c = { ...cripta(), pins: [armadilha, { ...armadilha, id: 'longe', y: 560 }] };
    expect(pinsNoTrajeto(c, { x: 200, y: 350 }, { x: 580, y: 350 }).map((p) => p.id)).toEqual([
      't',
    ]);
    expect(pinsNoTrajeto(c, { x: 200, y: 200 }, { x: 580, y: 200 })).toEqual([]);
  });

  it('dispara salas visíveis e ocultos próximos; ignora os já disparados', () => {
    const c = {
      ...cripta(),
      jogadores: [{ x: 350, y: 350 }],
      pins: [sala, armadilha, { ...armadilha, id: 'feito', fired: true }],
    };
    expect(pinsADisparar(c, amostras(0, 0)).map((p) => p.id)).toEqual(['s', 't']);
    expect(pinsADisparar(c, amostras(255, 0)).map((p) => p.id)).toEqual(['t']);
  });
});

describe('trajeto e estado', () => {
  it('pontos intermediários a cada alcance/4, sem as pontas', () => {
    // alcance 150 → passo 37,5; trajeto de 100 px → 2 pontos (37,5 e 75)
    const pts = pontosDoTrajeto(cripta(), OPCOES_PADRAO, { x: 200, y: 350 }, { x: 300, y: 350 });
    expect(pts.map((p) => p.x)).toEqual([237.5, 275]);
  });

  it('cenaDoEstado lê o estado_json da v1, com padrões quando faltam campos', () => {
    const c = cenaDoEstado({ walls: [], tokPos: null, crit: [], grid: null }, 800, 600);
    expect(c).toMatchObject({ largura: 800, gridPx: 0, tochaFt: 40, jogadores: [], pins: [] });
    const g = cenaDoEstado(
      {
        walls: [],
        tokPos: [],
        crit: [],
        grid: { px: 64, ox: 0, oy: 0, torch: { ft: 30, mem: true } },
      },
      800,
      600,
    );
    expect(g).toMatchObject({ gridPx: 64, tochaFt: 30 });
  });
});
