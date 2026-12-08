/** Desfazer do editor (Ctrl/Cmd+Z). Porte de `pushUndo`, `pushUndoWalls`, `undo` e `upd` da v1. */
import { fotografarVetor, restaurarVetor } from '../../motor';
import { botao } from './dom';
import { CAMADAS, E, desfazer } from './estado';
import { salvarEmBreve } from './mapas';
import { renderizarLuzes } from './paineis/luzes';
import { renderizarPins } from './paineis/notas';
import { redesenhar } from './pintura';

export function atualizarDesfazer(): void {
  botao('undo').disabled = !desfazer.tamanho;
}

/** Antes de pintar a névoa: guarda uma cópia dela. */
export function guardarNevoa(): void {
  const { canvas } = CAMADAS.nevoa;
  const c = document.createElement('canvas');
  c.width = canvas.width;
  c.height = canvas.height;
  c.getContext('2d')!.drawImage(canvas, 0, 0);
  desfazer.empilhar({ tipo: 'nevoa', copia: c });
  atualizarDesfazer();
}

/** Antes de mudar paredes, objetos, luzes ou notas: guarda uma fotografia deles. */
export function guardarVetor(): void {
  desfazer.empilhar({
    tipo: 'vetor',
    vetor: fotografarVetor(E.paredes, E.objetos, E.luzes, E.pins),
  });
  atualizarDesfazer();
}

function restaurarNevoa(copia: HTMLCanvasElement): void {
  const { ctx } = CAMADAS.nevoa;
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(copia, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  E.nevoaMudou = true;
}

export function desfazerUltimo(): void {
  const passo = desfazer.desempilhar();
  if (!passo) return;
  if (passo.tipo === 'vetor') {
    const v = restaurarVetor(passo.vetor);
    E.paredes = v.paredes;
    E.objetos = v.objetos;
    E.luzes = v.luzes;
    E.pins = v.pins;
    const sel = E.pinSelecionado;
    E.pinSelecionado = sel ? (E.pins.find((q) => q.id === sel.id) ?? null) : null;
    renderizarLuzes();
    renderizarPins();
  } else restaurarNevoa(passo.copia);
  atualizarDesfazer();
  redesenhar();
  salvarEmBreve();
}

/** Desiste do traço de névoa em andamento (ex.: virou pinça com dois dedos). */
export function descartarTracoDeNevoa(): void {
  const topo = desfazer.topo();
  if (topo?.tipo !== 'nevoa') return;
  desfazer.desempilhar();
  restaurarNevoa(topo.copia);
}

/** Tira o último passo sem aplicar (o retângulo foi cancelado antes de pintar). */
export function descartarUltimo(): void {
  desfazer.desempilhar();
}
