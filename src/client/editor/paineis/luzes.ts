/** Luzes fixas (braseiros, tochas na parede). Porte de `renderLights` e afins da v1. */
import { $, botao, mostrar, visivel } from '../dom';
import { E } from '../estado';
import { guardarVetor } from '../desfazer';
import { salvarEmBreve } from '../mapas';
import { centralizarEm, redesenhar } from '../pintura';

export function renderizarLuzes(): void {
  $('lightList').innerHTML = E.luzes.length
    ? E.luzes
        .map(
          (l, i) =>
            `<div class="crit"><span class="dot" style="background:${l.on ? '#c79a1b' : '#555'}">💡</span><span class="nm">Luz ${i + 1}</span>
    <input type="checkbox" data-a="on" data-i="${i}" ${l.on ? 'checked' : ''} title="Acesa"><input type="number" data-a="ft" data-i="${i}" min="5" max="200" step="5" value="${+l.ft || 20}" title="Alcance em ft">
    <button data-a="loc" data-i="${i}" title="Localizar">🎯</button><button data-a="del" data-i="${i}" title="Remover">🗑</button></div>`,
        )
        .join('')
    : '<span class="mut">Nenhuma luz fixa neste mapa.</span>';
}

export function ligarLuzes(): void {
  botao('lightBtn').onclick = () => {
    mostrar('lightPanel', !visivel('lightPanel'));
    renderizarLuzes();
  };
  botao('lightClose').onclick = () => mostrar('lightPanel', false);
  $('lightList').onchange = (e) => {
    const el = (e.target as HTMLElement).closest<HTMLInputElement>('[data-a]');
    const l = el ? E.luzes[+el.dataset['i']!] : undefined;
    if (!el || !l) return;
    guardarVetor();
    if (el.dataset['a'] === 'on') l.on = el.checked;
    else if (el.dataset['a'] === 'ft') l.ft = Math.max(5, parseFloat(el.value) || 20);
    renderizarLuzes();
    redesenhar();
    salvarEmBreve();
  };
  $('lightList').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-a]');
    if (!b) return;
    const i = +b.dataset['i']!;
    const l = E.luzes[i];
    if (!l) return;
    if (b.dataset['a'] === 'del') {
      guardarVetor();
      E.luzes.splice(i, 1);
      renderizarLuzes();
      redesenhar();
      salvarEmBreve();
    } else centralizarEm(l);
  };
}
