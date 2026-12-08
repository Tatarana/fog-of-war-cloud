/**
 * Notas do mapa: salas com texto para ler em voz alta, armadilhas, tesouros e segredos.
 * Porte de `checkPins`, `showPinAlert`, `renderPins`, `openPins` e do editor de notas da v1.
 *
 * Sala: quando a névoa abre sobre o pin, o texto aparece para o mestre (uma vez).
 * Oculto (armadilha, tesouro, segredo): os jogadores não veem até o mestre revelar; pode avisar quando alguém
 * chegar perto.
 */
import { escuridaoAtiva, pinsADisparar, type Pin, type TipoPin } from '../../../motor';
import { $, avisar, botao, entrada, esc, mostrar, visivel } from '../dom';
import { E, cena, amostras, recomporCobertura, recomporEscuridao } from '../estado';
import { guardarVetor } from '../desfazer';
import { salvarEmBreve } from '../mapas';
import { ICONE_PIN, NOME_PIN, centralizarEm, redesenhar, renderizar } from '../pintura';

export const proximoNumeroDeSala = (): string =>
  String(E.pins.filter((q) => q.kind === 'room').length + 1);

export const tituloDoPin = (p: Pin): string =>
  (p.kind === 'room' ? `Sala ${p.n || ''}` : NOME_PIN[p.kind] + (p.n ? ' ' + p.n : '')).trim() +
  (p.title ? ' — ' + p.title : '');

let tempoConferir = 0;
let ultimaChave = '';

export function conferirPinsEmBreve(): void {
  clearTimeout(tempoConferir);
  tempoConferir = window.setTimeout(conferirPins, 150);
}

function conferirPins(): void {
  if (!E.mapa || !E.pins.some((p) => !p.fired)) return;
  const cn = cena();
  if (E.coberturaSuja) recomporCobertura();
  if (escuridaoAtiva(cn) && E.escuridaoSuja) recomporEscuridao();
  const chave = [
    E.versaoCobertura,
    E.versaoEscuridao,
    E.jogadores.map((t) => (t ? `${Math.round(t.x)},${Math.round(t.y)}` : '-')).join(';'),
    E.pins
      .map((p) => p.id + p.fired + Math.round(p.x) + ',' + Math.round(p.y) + (p.near || 0) + p.kind)
      .join(';'),
  ].join('|');
  if (chave === ultimaChave) return; // nada mudou desde a última conferência
  ultimaChave = chave;
  const disparar = pinsADisparar(cn, amostras);
  for (const p of disparar) {
    p.fired = true;
    mostrarAvisoPin(p);
  }
  if (disparar.length) {
    renderizarPins();
    renderizar();
    salvarEmBreve();
  }
}

const CHAMADA: Record<TipoPin, string> = {
  room: '📜 Os jogadores acabaram de ver esta sala',
  trap: '⚠️ Alguém chegou perto de uma armadilha',
  loot: '💰 Alguém chegou perto de um tesouro escondido',
  secret: '🔍 Alguém chegou perto de um segredo',
};

export function mostrarAvisoPin(p: Pin): void {
  const caixa = $('pinAlerts');
  if ([...caixa.children].some((el) => (el as HTMLElement).dataset['id'] === p.id)) return;
  const el = document.createElement('div');
  el.className = 'pinAlert ' + p.kind;
  el.dataset['id'] = p.id;
  el.innerHTML =
    `<h3>${CHAMADA[p.kind]}</h3><b>${esc(tituloDoPin(p))}</b>` +
    (p.text ? `<div class="tx">${esc(p.text)}</div>` : '<div class="tx mut">(sem texto)</div>') +
    (p.notes ? `<div class="mn">${esc(p.notes)}</div>` : '') +
    `<div class="row">${p.kind !== 'room' ? '<button data-a="rev">Revelar aos jogadores</button>' : ''}` +
    '<button data-a="loc">🎯 Localizar</button><button data-a="edit">✏️ Editar</button><button data-a="ok">Fechar</button></div>';
  caixa.appendChild(el);
  try {
    navigator.vibrate?.(60);
  } catch {
    /* sem vibração */
  }
}

export function limparAvisosDePin(): void {
  $('pinAlerts').innerHTML = '';
}

const removerAviso = (id: string): void => {
  for (const el of [...$('pinAlerts').children])
    if ((el as HTMLElement).dataset['id'] === id) el.remove();
};

export function abrirNotas(abrir: boolean): void {
  mostrar('pinPanel', abrir);
  if (abrir) renderizarPins();
}

export function renderizarPins(): void {
  $('pinList').innerHTML = E.pins.length
    ? E.pins
        .map(
          (p, i) =>
            `<div class="pinRow${p === E.pinSelecionado ? ' sel' : ''}" data-i="${i}"><span>${ICONE_PIN[p.kind]}</span>` +
            `<span class="nm">${esc(tituloDoPin(p))}</span>${p.fired ? '<span title="Já disparou">✓</span>' : ''}` +
            `${p.shown ? '<span title="Revelado aos jogadores">👁</span>' : ''}<button data-a="loc" title="Localizar">🎯</button></div>`,
        )
        .join('')
    : '<span class="mut">Nenhuma nota neste mapa. Use 📍 Nota e clique no mapa.</span>';
  const p = E.pinSelecionado && E.pins.includes(E.pinSelecionado) ? E.pinSelecionado : null;
  mostrar('pinEd', !!p);
  if (!p) return;
  const sala = p.kind === 'room';
  const pre = (id: string, v: string | number): void => {
    const x = $<HTMLInputElement>(id);
    if (document.activeElement !== x) x.value = String(v);
  };
  pre('peKind', p.kind);
  pre('peN', p.n || '');
  pre('peTitle', p.title || '');
  pre('peText', p.text || '');
  pre('peNotes', p.notes || '');
  pre('peNear', p.near || 0);
  $('peTxL').textContent = sala
    ? 'Texto para ler em voz alta'
    : 'O que os jogadores encontram / o que acontece';
  $('peNearRow').style.display = sala ? 'none' : 'flex';
  botao('peReveal').style.display = sala ? 'none' : '';
  botao('peReveal').textContent = p.shown ? 'Ocultar de novo' : 'Revelar aos jogadores';
  $('peHelp').textContent = sala
    ? 'O texto aparece para você quando a névoa abrir sobre o pin (uma vez). Os jogadores nunca veem este pin.'
    : 'Os jogadores não veem este pin até você revelar. Depois de revelado, ele aparece onde a névoa está aberta.';
}

function atualizarSoNomes(): void {
  const linhas = $('pinList').querySelectorAll('.pinRow .nm');
  E.pins.forEach((p, i) => {
    const nm = linhas[i];
    if (nm) nm.textContent = tituloDoPin(p);
  });
}

export function ligarNotas(): void {
  botao('pinBtn').onclick = () => abrirNotas(!visivel('pinPanel'));
  botao('pinClose').onclick = () => abrirNotas(false);
  entrada('showPins').onchange = renderizar;

  $('pinAlerts').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-a]');
    if (!b) return;
    const el = b.closest<HTMLElement>('.pinAlert')!;
    const p = E.pins.find((q) => q.id === el.dataset['id']);
    const acao = b.dataset['a'];
    if (acao === 'ok' || !p) {
      el.remove();
      return;
    }
    if (acao === 'rev') {
      p.shown = true;
      el.remove();
      renderizarPins();
      redesenhar();
      salvarEmBreve();
      avisar('Revelado: os jogadores veem o pin onde a névoa está aberta.');
    } else if (acao === 'loc') centralizarEm(p);
    else {
      E.pinSelecionado = p;
      abrirNotas(true);
      renderizar();
    }
  };

  $('pinList').onclick = (e) => {
    const alvo = e.target as HTMLElement;
    const linha = alvo.closest<HTMLElement>('.pinRow');
    const p = linha ? E.pins[+linha.dataset['i']!] : undefined;
    if (!p) return;
    E.pinSelecionado = p;
    if (alvo.closest('button[data-a=loc]')) centralizarEm(p);
    renderizarPins();
    renderizar();
  };

  const editar = (id: string, aplicar: (p: Pin, v: string) => void): void => {
    $(id).addEventListener(id === 'peKind' ? 'change' : 'input', () => {
      const p = E.pinSelecionado;
      if (!p) return;
      aplicar(p, $<HTMLInputElement>(id).value);
      if (id === 'peKind') renderizarPins();
      else atualizarSoNomes();
      renderizar();
      salvarEmBreve();
    });
  };
  editar('peKind', (p, v) => {
    p.kind = v as TipoPin;
    if (v === 'room') p.shown = false;
    else if (!p.near) p.near = 10;
    p.fired = false;
  });
  editar('peN', (p, v) => (p.n = v.trim().slice(0, 6)));
  editar('peTitle', (p, v) => (p.title = v));
  editar('peText', (p, v) => (p.text = v));
  editar('peNotes', (p, v) => (p.notes = v));
  editar('peNear', (p, v) => (p.near = Math.max(0, parseFloat(v) || 0)));

  botao('peReveal').onclick = () => {
    const p = E.pinSelecionado;
    if (!p) return;
    p.shown = !p.shown;
    renderizarPins();
    redesenhar();
    salvarEmBreve();
  };
  botao('peRearm').onclick = () => {
    const p = E.pinSelecionado;
    if (!p) return;
    p.fired = false;
    removerAviso(p.id);
    renderizarPins();
    renderizar();
    salvarEmBreve();
    conferirPinsEmBreve();
  };
  botao('peDel').onclick = () => {
    const p = E.pinSelecionado;
    if (!p) return;
    guardarVetor();
    const i = E.pins.indexOf(p);
    if (i >= 0) E.pins.splice(i, 1);
    E.pinSelecionado = null;
    renderizarPins();
    redesenhar();
    salvarEmBreve();
  };
  botao('pinRearm').onclick = () => {
    for (const p of E.pins) p.fired = false;
    renderizarPins();
    renderizar();
    salvarEmBreve();
    conferirPinsEmBreve();
    avisar('Notas rearmadas.');
  };
}
