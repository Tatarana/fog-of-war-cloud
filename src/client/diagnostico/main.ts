import { MESA_DIAGNOSTICO } from '../../shared/limites';

interface Saude {
  ok: boolean;
  d1: { campanhas: number };
  r2: { temArquivos: boolean };
  mesa: { conexoesDiagnostico: number };
}

const el = <T extends HTMLElement>(seletor: string): T => {
  const encontrado = document.querySelector<T>(seletor);
  if (!encontrado) throw new Error(`Elemento não encontrado: ${seletor}`);
  return encontrado;
};

function marcar(chave: string, ok: boolean, detalhe: string): void {
  const item = el(`#servicos [data-chave="${chave}"]`);
  item.classList.toggle('ok', ok);
  item.classList.toggle('falha', !ok);
  item.dataset['detalhe'] = detalhe;
  item.title = detalhe;
}

async function conferirServicos(): Promise<void> {
  try {
    const resposta = await fetch('/api/saude');
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    const s = (await resposta.json()) as Saude;
    marcar('api', s.ok, 'respondendo');
    marcar('d1', true, `${s.d1.campanhas} campanha(s)`);
    marcar('r2', true, s.r2.temArquivos ? 'com arquivos' : 'vazio');
    marcar('mesa', true, `${s.mesa.conexoesDiagnostico} conexão(ões)`);
  } catch (erro) {
    for (const chave of ['api', 'd1', 'r2', 'mesa']) marcar(chave, false, String(erro));
  }
}

function conectarSala(): void {
  const protocolo = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${protocolo}//${location.host}/api/mesas/${MESA_DIAGNOSTICO}/ws`);
  const recebida = el<HTMLParagraphElement>('#recebida');

  ws.addEventListener('message', (e) => {
    recebida.textContent = `Recebida: ${String(e.data)}`;
  });
  ws.addEventListener('close', () => {
    setTimeout(conectarSala, 2000);
  });

  el<HTMLFormElement>('#form').onsubmit = (e) => {
    e.preventDefault();
    const campo = el<HTMLInputElement>('#texto');
    if (campo.value && ws.readyState === WebSocket.OPEN) {
      ws.send(campo.value);
      campo.value = '';
    }
  };
}

void conferirServicos();
conectarSala();
