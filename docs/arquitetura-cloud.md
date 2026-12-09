# Névoa de Guerra Cloud: arquitetura

**Status:** arquitetura **aprovada**, v4 (08/12/2026). Fase 0 em andamento.

**Origem:** a v1 offline (um único HTML) está em [Tatarana/fog-of-war](https://github.com/Tatarana/fog-of-war) e **não será alterada**. A versão cloud nasce neste repositório (`fog-of-war-cloud`).

Documentos relacionados: [ambiente-local.md](ambiente-local.md).

## 0. Decisões tomadas

| #   | Decisão                                                                                                                                                                                                                          | Consequência                                                                                                             |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1   | Uso **só do nosso grupo**, sem uso público no curto ou médio prazo                                                                                                                                                               | Sem multi-tenant, planos ou cobrança. Free tier basta                                                                    |
| 2   | **Mesa presencial** com 1 ou mais TVs e monitores. No futuro, cada tela pode exibir um conteúdo diferente                                                                                                                        | Tempo real 1 mestre → N telas. Modelo com **configuração por tela**                                                      |
| 3   | Provedor: **Cloudflare** (Workers, Durable Objects, D1, R2), escolhido por custo e encaixe técnico. Comparativo no [Anexo A](#anexo-a-comparativo-de-provedores)                                                                 | Custo esperado de US$ 0/mês, com teto de US$ 5                                                                           |
| 4   | Armazenamento: **D1 = fonte da verdade**, **R2 = binários**, **Durable Object = só sessão ao vivo**                                                                                                                              | Guardar a campanha dentro do Durable Object foi **descartado**                                                           |
| 5   | Login **somente via OAuth**: **Google agora**, Apple opcional no futuro (exige Apple Developer, US$ 99/ano)                                                                                                                      | Sem senha e sem código por e-mail                                                                                        |
| 6   | **OAuth próprio no Worker** (não usar Cloudflare Access)                                                                                                                                                                         | Usuários, identidades e sessões no D1                                                                                    |
| 7   | **Visão das TVs autenticada por padrão (pareamento)**, com **desligamento de emergência pelo mestre**                                                                                                                            | Modo "link aberto" para a mesa não parar                                                                                 |
| 8   | **Perfil "jogador"**: vê no próprio tablet a **mesma visão das TVs** (só leitura, zoom/pan próprio)                                                                                                                              | Não muda o motor de visão                                                                                                |
| 9   | A v1 não é alterada; o código cloud vive em `fog-of-war-cloud`                                                                                                                                                                   | O código do motor de visão será **portado** da v1                                                                        |
| 10  | Biblioteca de OAuth: **Arctic**, com sessões próprias no D1                                                                                                                                                                      | Ver §5.2                                                                                                                 |
| 11  | Endereço: **subdomínio gratuito `*.workers.dev`** por enquanto. Domínio próprio fica para depois                                                                                                                                 | Ver §3.1                                                                                                                 |
| 12  | Contas Cloudflare e Google Cloud **do grupo**, com 2FA e **pelo menos 2 administradores**                                                                                                                                        | Ninguém sozinho tranca o grupo para fora                                                                                 |
| 13  | Ordem do roadmap confirmada: **login + sala + telas antes da nuvem dos mapas**                                                                                                                                                   | §6                                                                                                                       |
| 14  | Campanhas reais: o fluxo recomendado é **criar direto em produção**. Passar pelo ambiente local é permitido. **Exceção:** a campanha existente da v1 nunca passa pelo ambiente local (o responsável pelo projeto não deve vê-la) | Item B-1 do backlog (§7)                                                                                                 |
| 15  | **Só dois ambientes: local e produção** (09/12/2026). Sem preview: tudo é testado localmente. Recursos na Cloudflare chamados **`fog-of-war`**                                                                                   | Deploy de produção pelo CI a cada push na `main`, só após aprovação no environment `production` ([deploy.md](deploy.md)) |

## 1. Ponto de partida (v1)

- Um único `nevoa-de-guerra.html` (~1.300 linhas), em JS vanilla e Canvas 2D, com IndexedDB e exportar/importar `.nevoa`.
- A tela dos jogadores é uma popup desenhada pela janela do mestre, então só funciona na mesma máquina.
- O motor de visão roda inteiro no cliente: `visPoly`, `rebuildCover`, `rebuildDark`, infravisão e pins.
- **Risco ao distribuir:** criaturas escondidas são desenhadas e depois cobertas pela névoa. Uma tela que receba o estado completo exporia monstros, armadilhas e segredos. **Telas e jogadores recebem só o que pode ser mostrado.**

## 2. Arquitetura-alvo

```
                               ┌────────────────────────────────┐
  Mestre (PWA, Google) ─WS──▶  │ Durable Object "mesa"          │ ─WS─▶ TV 1 (token de tela ou link aberto)
  • editor + motor de visão    │ • último frame (efêmero)       │ ─WS─▶ TV 2 / monitor
  • IndexedDB = cache          │ • roteia por tela/jogador      │ ─WS─▶ Jogador (tablet, Google)
        │ HTTPS                └────────────────────────────────┘
        ▼
  Worker (API + OAuth) ── D1 (usuários, campanhas, mapas, telas, sessões)
        └─────────────── R2 privado (imagens, névoa, fotos, backups) ─(via Worker)─▶ telas/jogadores
```

### 2.1 O mestre é a autoridade e telas e jogadores são "burros"

O motor de visão fica no cliente do mestre. A cada mudança, o mestre publica um **frame filtrado**:

| Item            | Conteúdo                                                         | Tamanho |
| --------------- | ---------------------------------------------------------------- | ------- |
| `mapRef`        | ID e versão da imagem (baixada uma vez, com cache)               | —       |
| Névoa           | **Patches** (retângulo que mudou). Máscara inteira só na entrada | 1–30 KB |
| Visão ao vivo   | Polígonos já calculados, sem paredes                             | < 5 KB  |
| Escuridão/luz   | Máscara reduzida ou polígonos de luz                             | 1–20 KB |
| Tokens visíveis | Jogadores, criaturas visíveis/infravisão e pins revelados        | < 2 KB  |
| `viewport`      | Zoom/pan por tela                                                | bytes   |

Paredes, pins ocultos, textos "leia em voz alta" e criaturas escondidas **nunca saem** da máquina do mestre.

**Tráfego:** só enviar quando houver mudança, com no máximo ~10 Hz durante arrastos.

### 2.2 Telas (TVs e monitores)

- **Modo padrão: "pareadas".**
  1. A TV abre `/tela` e mostra um código de 6 dígitos + QR.
  2. O mestre digita o código e dá um nome à tela.
  3. A tela recebe um **token de tela**: só leitura, preso a uma campanha e revogável.
- **Modo de emergência: "link aberto"** (decisão 7).
  - Um interruptor no painel do mestre libera as telas sem pareamento, por um **link público longo e impossível de adivinhar** (`/t/{token}`), também exibido em QR.
  - Qualquer dispositivo com o link recebe os frames. Como os frames já são filtrados, a exposição é só o que a TV mostra.
  - Desligar o modo ou **gerar um novo link** derruba quem entrou pelo link antigo.
  - Telas já pareadas continuam funcionando nos dois modos.
- **Configuração por tela** (entregue depois): `{ tela, mapa, viewport, camadas }`.
  - Fase inicial: todas as telas mostram o mapa atual, com zoom/pan próprio.
  - Mapas diferentes ao mesmo tempo exigem que o mestre calcule a visão de mais de um mapa.

### 2.3 Perfil jogador (decisão 8)

- O jogador entra com Google, por **convite** da campanha, e abre a campanha no tablet.
- Ele recebe **o mesmo frame das TVs**, só leitura, com zoom/pan local.
- Tecnicamente, é uma "tela" autenticada por sessão de usuário em vez de token de tela.
- **Evolução possível (não planejada):** visão individual por personagem, em que o mestre calcula um frame por jogador.

### 2.4 Offline e resiliência na mesa

| Falha               | O que acontece                                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| Internet cai        | O IndexedDB continua salvando, e o **modo popup da v1** fica como fallback (uma tela ligada ao notebook) |
| Google indisponível | Sessões já abertas continuam válidas (30 dias), e telas pareadas não dependem do Google                  |
| Pareamento falha    | O mestre liga o **link aberto** (§2.2)                                                                   |
| TV reconecta        | O Durable Object reenvia o último frame                                                                  |

## 3. Provedor: Cloudflare

| Função                             | Serviço                                                      |
| ---------------------------------- | ------------------------------------------------------------ |
| Front (PWA: mestre, tela, jogador) | Workers Static Assets (ou Pages)                             |
| API + OAuth                        | Workers (TypeScript)                                         |
| Sala em tempo real                 | Durable Objects + WebSocket Hibernation (1 por campanha)     |
| Banco                              | D1                                                           |
| Arquivos                           | R2 (privado)                                                 |
| Tarefas agendadas                  | Cron Triggers (limpeza de sessões, backup `.nevoa` opcional) |

Custo esperado: **US$ 0/mês**, ou US$ 5 (Workers Paid) se o limite diário de requisições do Durable Object for excedido. Comparativo completo no [Anexo A](#anexo-a-comparativo-de-provedores).

### 3.1 Endereço: `*.workers.dev` (decisão 11)

- É o **subdomínio gratuito da própria Cloudflare**, não do GitHub. Toda conta Cloudflare escolhe um subdomínio, e cada Worker publicado ganha o endereço `https://<nome-do-worker>.<subdominio-da-conta>.workers.dev`. Exemplos ilustrativos:
  - produção: `fog-of-war.mesa-do-grupo.workers.dev` (é o único ambiente remoto; os testes são locais)
- HTTPS e certificado são automáticos e gratuitos. Não há DNS para configurar.
- O `workers.dev` está na _Public Suffix List_: cookies de um Worker não vazam para outros Workers do mesmo domínio. O cookie `__Host-sessao` funciona normalmente.
- **Não é o GitHub Pages.** O GitHub Pages só serve arquivos estáticos e não roda o Worker, o Durable Object nem a API. O GitHub entra apenas como repositório do código e como CI (GitHub Actions) que faz o deploy na Cloudflare.
- **Trocar por domínio próprio depois** custa ~US$ 10/ano e uma tarde de trabalho, mas tem efeitos:
  - atualizar o redirect do OAuth no Google;
  - todos fazem login de novo, porque o cookie é por endereço;
  - as **TVs precisam ser pareadas de novo**, porque o token fica guardado por endereço.
  - Dá para manter o endereço antigo redirecionando por um tempo.

## 4. Armazenamento

| Camada             | Serviço            | O que guarda                                                       | Papel                |
| ------------------ | ------------------ | ------------------------------------------------------------------ | -------------------- |
| Dados estruturados | **D1**             | Usuários, campanhas, mapas, estado JSON, telas, sessões, snapshots | **Fonte da verdade** |
| Arquivos           | **R2** (privado)   | Imagem do mapa, PNG de névoa/memória, fotos, backups `.nevoa`      | Binários             |
| Sessão ao vivo     | **Durable Object** | Último frame e conexões                                            | **Só efêmero**       |
| Cache local        | IndexedDB          | Cópia no notebook do mestre                                        | Velocidade e offline |

### 4.1 Tabelas (D1)

```
-- identidade e acesso
usuarios     id, email, nome, avatar_url, ativo, criado_em, ultimo_login
identidades  usuario_id, provedor ('google' | 'apple'), sub, email_provedor, criado_em
             UNIQUE (provedor, sub)
sessoes      id_hash, usuario_id, criada_em, expira_em, ultimo_uso, user_agent, revogada
convites     token_hash, campanha_id, papel, criado_por, expira_em, usos_max, usos
membros      campanha_id, usuario_id, papel ('dono' | 'mestre' | 'jogador'), slot_jogador
eventos      id, campanha_id, usuario_id, tipo, detalhe_json, criado_em      -- auditoria

-- campanha
campanhas    id, nome, modo_telas ('pareadas' | 'link_aberto'), link_aberto_hash, criado_em
jogadores    campanha_id, slot (0–4), nome, foto_key, usuario_id (opcional)
mapas        id, campanha_id, nome, ordem, largura, altura, versao,
             estado_json, imagem_key, nevoa_key, memoria_key, atualizado_em
snapshots    id, mapa_id, versao, estado_json, nevoa_key, memoria_key, motivo, criado_em
telas        id, campanha_id, nome, token_hash, config_json, criado_por, ultimo_acesso, revogada
```

- O usuário é identificado por **`(provedor, sub)`**, não pelo e-mail. Isso permite adicionar o Apple depois (que pode usar e-mail relay) e trocar de e-mail sem perder a conta.
- `estado_json` corresponde ao `m_<id>` da v1. As fotos (hoje em base64 no JSON) passam para o R2 com uma referência `foto_key`.
- Tokens (sessão, tela, convite, link aberto) são guardados **só como hash SHA-256**.

### 4.2 Chaves (R2)

```
campanhas/{campId}/mapas/{mapId}/imagem/{hash}.webp     (imutável, cache longo)
campanhas/{campId}/mapas/{mapId}/nevoa/{versao}.png
campanhas/{campId}/mapas/{mapId}/memoria/{versao}.png
campanhas/{campId}/fotos/{hash}.webp
campanhas/{campId}/backups/{data}.nevoa
```

### 4.3 Salvamento e backup

1. O estado é gravado primeiro no IndexedDB (como na v1).
2. A névoa e a memória sobem para o R2 só quando mudam, sempre numa chave nova.
3. Depois, o D1 é atualizado com controle otimista (`WHERE versao = ?`).
4. Uma regra de ciclo de vida remove versões órfãs.
5. Backup: D1 Time Travel (7 dias no free, 30 no pago), snapshots manuais e, opcionalmente, `.nevoa` semanal via Cron.

Volume para 30 mapas: < 5 MB no D1 e ~150–300 MB no R2.

## 5. Autenticação e segurança

### 5.1 Atores

| Ator                     | Como se autentica                                | Pode                                                                         |
| ------------------------ | ------------------------------------------------ | ---------------------------------------------------------------------------- |
| **Dono**                 | Google (OAuth)                                   | Tudo na campanha, inclusive convidar mestres e excluir                       |
| **Mestre**               | Google (OAuth)                                   | Editar mapas, conduzir a sessão, parear e revogar telas, ligar o link aberto |
| **Jogador**              | Google (OAuth) + convite                         | Só receber frames da campanha (visão da TV)                                  |
| **Tela pareada**         | Token de tela                                    | Só receber frames da campanha                                                |
| **Tela por link aberto** | Link `/t/{token}` (só quando o modo está ligado) | Só receber frames da campanha                                                |

### 5.2 Login com Google (OAuth próprio no Worker)

- **Fluxo:** OpenID Connect Authorization Code com **PKCE + `state` + `nonce`**.
- **Validação do `id_token`:** o Worker confere a assinatura (JWKS do Google em cache), `iss`, `aud`, `exp` e `nonce`, e exige `email_verified`.
- **Primeiro login:** cria `usuarios` + `identidades`. Quem não é membro de nenhuma campanha **não vê nada**: o Google autentica, e o D1 autoriza.
- **Bootstrap:** os e-mails em `ADMIN_EMAILS` (secret) viram dono no primeiro login. Os demais entram por **convite** (link com validade, papel definido e limite de usos).
- **Sessão:**
  - Token opaco aleatório de 256 bits, guardado como hash no D1.
  - Cookie `__Host-sessao` com `HttpOnly`, `Secure` e `SameSite=Lax`.
  - Validade deslizante de 30 dias.
  - Logout e "encerrar todas as sessões" revogam no D1.
- **CSRF:** `SameSite=Lax` + verificação do header `Origin` em toda requisição que altera dados.
- **Apple (futuro):** novo provedor em `identidades`. O _client secret_ (um JWT) é gerado pelo próprio Worker, sem renovação manual. Exige conta Apple Developer.
- **Implementação:** [Arctic](https://arcticjs.dev) para o protocolo OAuth/OIDC (PKCE, troca de código, provedores Google e, no futuro, Apple). As sessões são escritas por nós no D1, conforme acima (decisão 10).

### 5.3 Tempo real (WebSocket)

- **Mestre e jogador:** a conexão é aberta com o cookie de sessão. O Worker valida a sessão e o papel e encaminha ao Durable Object da campanha.
- **Tela:** o token vai na primeira mensagem, nunca na URL.
- **Regras no Durable Object:**
  - **Só conexões de mestre publicam frames.** Mensagens de telas e jogadores, além de ping e confirmação, são ignoradas.
  - Limite de tamanho por mensagem e rate limit por conexão, o que também protege a cota do free tier.
  - Revogar uma tela, remover um membro ou desligar o link aberto **derruba a conexão na hora**.

### 5.4 Arquivos

- **R2 é privado**, sem URL pública.
- **Upload:** feito pelo Worker (ou por URL pré-assinada curta), com tipo e tamanho máximo (imagens de até 20 MB). O Worker valida os bytes iniciais para confirmar que é uma imagem.
- **Download por telas e jogadores:** sempre pelo Worker, só de arquivos **referenciados no frame atual**, numa allowlist mantida pelo Durable Object. As PNGs de névoa e memória nunca são servidas a eles.

### 5.5 Plataforma

- O D1 só é acessível pelo _binding_ do Worker.
- Segredos (`GOOGLE_CLIENT_SECRET`, `ADMIN_EMAILS` etc.) ficam em `wrangler secret` e nunca no front.
- O front tem CSP restritiva, e o HTTPS é padrão.
- A tabela `eventos` registra logins, convites, pareamentos, revogações, ligações do link aberto e exclusões.
- Conta Cloudflare com **2FA obrigatório**. O deploy usa um token de API com permissão mínima. O projeto OAuth do Google pertence a uma conta com 2FA.

### 5.6 Limitação assumida

A **imagem do mapa** vai inteira para telas e jogadores, e a névoa é aplicada lá. Quem inspecionar o dispositivo vê o mapa todo, incluindo portas secretas desenhadas, **mas não** criaturas, pins ou textos ocultos. Isso é aceito porque se trata de uso em grupo fechado.

Se virar problema (por exemplo, com tablets dos jogadores), a evolução é enviar **o mapa já mascarado em blocos**, só nas áreas reveladas.

## 6. Roadmap (após aprovação)

| Fase                                                                              | Entrega                                                                                                                                     | Esforço     |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 0 · Base ✅ (concluída em 08/12/2026)                                             | Estrutura do repositório, ambiente local ([ambiente-local.md](ambiente-local.md)), porte do motor de visão da v1 para módulos TS com testes | 1–2 sem.    |
| 1 · PWA do mestre ✅ (editor pronto em 08/12/2026; o deploy virou só de produção) | Editor da v1 rodando como PWA (ainda com IndexedDB)                                                                                         | 3–5 dias    |
| 2 · Login + sala + telas 🟡 (em andamento)                                        | OAuth Google, convites, Durable Object, pareamento, link aberto, frames filtrados, perfil jogador. **É o maior ganho para a mesa**          | ~2–3 sem.   |
| 3 · Nuvem dos mapas ✅ (08/12/2026)                                               | D1 + R2, sync em segundo plano, import de `.nevoa`                                                                                          | ~2 sem.     |
| 4 · Conteúdo por tela                                                             | Mapa/camadas/handout por tela e histórico                                                                                                   | sob demanda |

### 6.1 Motor portado na fase 0 (`src/motor`)

| Módulo         | Conteúdo (funções da v1 equivalentes)                                                                                                                     |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tipos.ts`     | Formato do `estado_json`, igual ao da v1 (paredes, tokens, criaturas, objetos, luzes, pins, grid)                                                         |
| `geometria.ts` | Raio × segmento, polígono de visibilidade, contorno de objetos, linha de visão, objeto visto (`rayHit`, `visPoly`, `objSegsOf`, `blockedLine`, `objSeen`) |
| `cena.ts`      | Grid, tochas e luzes, escuridão, alcance, bloqueadores, infravisão, criatura escondida, pins (proximidade, trajeto, salas)                                |
| `camadas.ts`   | Névoa, memória, cobertura e escuridão em canvas (`newFog`, `stamp`, `applyRect`, `fillAll`, `rebuildCover`, `rebuildDark`, trajeto de `stepToken`)        |

- **Fidelidade:** os testes comparam o porte com uma **cópia literal** do código da v1 em centenas de cenas aleatórias, e os resultados são idênticos.
- **O que mudou:** as regras viraram funções puras. O que dependia dos controles da tela (alcance da visão, "revelar ao mover", "lembrar áreas vistas") virou `OpcoesVisao`, e as leituras de pixel viraram um `Amostrador` fornecido por quem tem os canvas.
- **Entrou na fase 1, junto com o editor:**

| Módulo             | Conteúdo (funções da v1 equivalentes)                                                                    |
| ------------------ | -------------------------------------------------------------------------------------------------------- |
| `deteccao.ts`      | Detecção automática de paredes, experimental (`detectFromLum`, `otsu`), idêntica à v1 nos testes         |
| `desfazer.ts`      | Pilha de desfazer com limite de 8 passos, de névoa ou de vetor (`pushUndo`, `pushUndoWalls`)             |
| `selecao.ts`       | O que está sob o ponteiro: encaixe em pontas, parede/porta, luz, pin, token, borracha (`snap`, `hitTok`) |
| `arquivo-nevoa.ts` | Ler e montar o arquivo `.nevoa` (`buildExport`, `importMaps`), com validação dos tamanhos                |

### 6.2 Editor do mestre na fase 1 (`src/client/editor`)

O editor da v1 foi reescrito em módulos TypeScript sobre o motor. A marcação e o CSS são os da v1, para o mestre não estranhar nada.

| Arquivo                  | Papel                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| `estado.ts`              | Estado do mapa aberto, camadas (névoa, memória, cobertura, escuridão) e leituras de pixel       |
| `pintura.ts`             | Desenho da tela do mestre e dos jogadores, zoom e enquadramento                                 |
| `ponteiro.ts`            | Pincel, retângulo, paredes, portas, objetos, luzes, notas, grid, tokens, grupo, arrastar/pinça  |
| `mapas.ts`               | Lista de mapas, salvamento automático com conferência, exportar e importar `.nevoa`             |
| `armazenamento.ts`       | IndexedDB, com as mesmas chaves da v1 (`meta`, `m_`, `img_`, `fog_`, `seen_`) num banco próprio |
| `janela-jogadores.ts`    | Janela dos jogadores (segundo monitor), igual à v1                                              |
| `paineis/*.ts`           | Criaturas, tochas e infravisão, luzes, notas, detecção e os tokens dos jogadores                |
| `pwa.ts`, `src/sw/sw.js` | Instalação como app e cache para abrir sem internet                                             |

- **PWA:** manifesto e ícones em `public/` (gerados por `npm run icones`). O service worker é montado no build com a lista exata dos arquivos e uma versão derivada do conteúdo; páginas vão pela rede primeiro (com o cache como reserva em até 3 s), arquivos com hash vêm do cache e `/api/*` nunca passa pelo cache. Em desenvolvimento ele não é registrado.
- **Janela dos jogadores:** continua sendo uma janela local, como na v1, para jogar sem rede. Na fase 2 as telas passam a receber quadros pela sala ao vivo.
- **Correções em relação à v1:**
  - a barra de espaço funciona nos textos das notas (na v1 ela era capturada pelo atalho de arrastar o mapa);
  - ligar ou desligar "revelar ao mover" e mudar o alcance recompõem a névoa na hora;
  - fotos e nomes vindos de arquivos importados são escapados antes de ir para o HTML.
- **Importação de `.nevoa`:** o editor já importa arquivos da v1. A campanha restrita (decisão 14, B-1) **não** pode ser importada no ambiente local; ela só vai direto para produção.
- **Deploy:** só há ambiente de produção (decisão 15); ver [deploy.md](deploy.md).

### 6.3 Fase 2

| Etapa                                                              | Situação                                                                      |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Sessões (cookie `__Host-sessao`, hash no D1, 30 dias deslizantes)  | ✅ `src/worker/sessoes.ts`                                                    |
| CSRF (`Origin` obrigatório em toda alteração)                      | ✅ `src/worker/http.ts`                                                       |
| Login de desenvolvimento com trava dupla                           | ✅ `src/worker/dev.ts`                                                        |
| Campanhas, membros e convites (com auditoria em `eventos`)         | ✅ `src/worker/campanhas.ts`, página `/conta.html`                            |
| Login Google (Arctic, PKCE, `state`, `nonce`, id_token verificado) | ✅ `src/worker/google.ts`, `id-token.ts`; falta o client OAuth do grupo       |
| Sala ao vivo com papéis, frames filtrados e reconexão              | ✅ `src/worker/mesa.ts`, `ao-vivo.ts`, `src/client/editor/transmissao.ts`     |
| Pareamento de telas, link aberto e página `/tela.html`             | ✅ `src/worker/telas.ts`, migration `0002_pareamentos.sql`, `src/client/tela` |
| Perfil jogador no tablet                                           | ✅ `/ver.html?campanha=<id>` (`src/client/ver`)                               |

- **Rotas da API:** `GET /api/eu`, `POST /api/sair`, `POST /api/sair-de-todos`, `POST /api/campanhas`, `GET /api/campanhas/:id`, `GET /api/campanhas/:id/membros`, `DELETE /api/campanhas/:id/membros/:usuario`, `POST /api/campanhas/:id/convites`, `GET /api/convites/:token`, `POST /api/convites/:token/aceitar`. Os formatos estão em `src/shared/api.ts`.
- **Quem não é membro** recebe 404 (não 403), para não revelar que a campanha existe.
- **Convites:** link `/conta.html?convite=<token>` (a página não envia `Referer`). Quem já é membro mantém o papel; o limite de usos é garantido por um `UPDATE` condicional.
- **Bootstrap:** e-mails em `ADMIN_EMAILS` podem criar campanhas e viram donos delas.
- **Sala ao vivo:**
  - Entrada: `GET /api/campanhas/:id/ao-vivo` (WebSocket). O Worker confere sessão, papel e `Origin` e encaminha à sala com o papel em headers internos. Dono e mestre entram como mestre; `?como=jogador` deixa o mestre só assistir (no tablet dele).
  - Protocolo em `src/shared/protocolo.ts`: o mestre envia `frame`, `fotos` e `pausa`; quem assiste recebe os mesmos; o mestre recebe `presenca` (quantos jogadores e telas estão conectados). Ping/pong é respondido pela Cloudflare sem acordar a sala.
  - O **frame** leva a imagem do mapa por hash, a região enquadrada, a cobertura e a escuridão como PNG (lado maior de até 1024 px), as criaturas visíveis, os pins revelados (só onde a névoa está aberta) e os tokens dos jogadores. Criatura escondida, paredes, notas ocultas e textos de sala nunca entram. Um frame típico tem ~60 KB; o editor envia no máximo ~8 por segundo, só quando algo muda, e nada enquanto "congelar jogadores" estiver ligado.
  - A sala guarda só o último frame, as fotos e o hash da imagem em uso (allowlist de download). Mensagens de quem só assiste são ignoradas; depois de 20, a conexão é derrubada. O mestre tem limite de 30 mensagens/s.
  - Remover um membro derruba as conexões dele na hora (código 4003).
  - **Imagem do mapa:** `PUT /api/campanhas/:id/imagens` (dono/mestre; PNG, JPEG ou WebP conferido pelos bytes, até 20 MB) grava no R2 privado em `campanhas/<id>/ao-vivo/<sha256>`. `GET /api/campanhas/:id/imagens/:hash` só entrega a imagem do frame atual, a membros.
  - A sala de diagnóstico (`/api/mesas/diagnostico/ws`) agora só existe no ambiente local.
- **Telas (TVs):**
  - A TV abre `/tela.html`, gera o **próprio token** e envia só para receber um código de 6 dígitos (10 min). O banco guarda o hash; nem o pareamento nem a tela guardam o token em texto (tabela `pareamentos`, migration 0002).
  - O mestre confirma em **Conta → Telas** (ou escaneia o QR da TV, que abre `/conta.html?parear=<código>`) e dá um nome. O código some ao ser usado.
  - O token vai em `Authorization: Bearer` nas requisições e no **subprotocolo do WebSocket** (`nevoa, <token>`), que o navegador envia como header. Assim ele nunca aparece em URL nem em log de acesso. (A versão anterior deste documento previa o token "na primeira mensagem"; o subprotocolo dá a mesma proteção e deixa o Worker recusar a conexão antes de abrir a sala.)
  - Rotas da TV: `POST /api/telas/pareamentos`, `GET /api/telas/eu` (200 pareada, 202 aguardando, 401 desconhecida ou revogada), `GET /api/telas/ao-vivo`, `GET /api/telas/imagens/:hash`.
  - Rotas do mestre: `GET/POST /api/campanhas/:id/telas`, `DELETE /api/campanhas/:id/telas/:tela` (revoga e derruba na hora; a TV volta sozinha a mostrar um código novo).
- **Link aberto:** `POST /api/campanhas/:id/link-aberto { ligado }`. Ligar devolve, uma única vez, o link `/tela.html#link=<token>` (o token fica no fragmento, que não vai ao servidor) e o QR. Ligar de novo gera outro link e derruba quem usava o anterior; desligar derruba todos. Telas pareadas continuam valendo nos dois modos.
- **Quedas de conexão:** antes de reconectar, telas e jogadores conferem se o acesso continua valendo; se não, apagam o mapa da tela em vez de manter o último frame (nem todo proxy repassa o código de fechamento).
- **Login Google:** `GET /api/auth/google?volta=/caminho` guarda `state`, verificador PKCE e `nonce` num cookie `__Host-oauth` de 10 minutos e redireciona ao Google. O retorno (`/api/auth/google/callback`) confere o `state`, troca o código pelo Arctic e valida o `id_token` com as chaves públicas do Google (assinatura RS256, `iss`, `aud`, `exp`, `nonce`, `email_verified`). O primeiro login cria o usuário, sem campanha nenhuma; os seguintes atualizam nome e foto. O destino depois do login só aceita caminhos do próprio site. Sem `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` a rota responde 503 e o botão fica desligado.

### 6.4 Fase 3: mapas na nuvem

- **Espaço de trabalho:** o editor tem um seletor ao lado do título: **💻 Neste navegador** (como na v1, só local) ou **☁ <campanha>** (dono e mestre). Cada campanha tem um banco local próprio, que funciona como cache offline; o espaço escolhido é lembrado.
- **Sincronização** (`src/client/editor/nuvem.ts`, §4.3):
  1. o editor grava primeiro no banco local da campanha;
  2. a fila envia a imagem uma vez, e névoa e memória só quando mudam (cada conteúdo numa chave nova, pelo hash);
  3. depois grava o estado no D1 informando a versão em que se baseou;
  4. se outro aparelho gravou antes (409), o mestre escolhe entre ficar com a versão deste aparelho ou trazer a da nuvem;
  5. ao abrir a campanha, traz o que está mais novo na nuvem e remove o que foi apagado em outro aparelho.
  - A fila fica no próprio banco local: sobrevive a recarregar a página e a ficar sem rede (tenta de novo a cada 30 s e quando a rede volta). O estado aparece ao lado do seletor (☁ sincronizado, sincronizando, sem rede).
  - Salvar sem mudança (ex.: ao trocar de mapa) não gera versão nova.
- **API** (`src/worker/mapas.ts`, só dono e mestre): `GET /api/campanhas/:id/mapas`, `GET|PUT|DELETE /api/campanhas/:id/mapas/:mapa`, `PUT|GET /api/campanhas/:id/mapas/:mapa/arquivos/{imagem|nevoa|memoria}` (tipo conferido pelos bytes; névoa e memória só PNG), `GET /api/campanhas/:id/jogadores` e `PUT /api/campanhas/:id/jogadores/:slot` (fotos dos 5 jogadores no R2).
  - Controle otimista com `WHERE versao = ?`; a versão anterior vai para `snapshots` no máximo uma vez por hora, por mapa.
  - As chaves de arquivo precisam ser do próprio mapa e existir no R2; um mapa de outra campanha responde 404.
  - As fotos das criaturas continuam dentro do estado (data URL, como na v1), com limite de 1 MB por estado.
- **Import de `.nevoa`** com uma campanha aberta: mostra antes um **resumo só com números** (mapas, paredes, criaturas, notas, luzes, fotos, tamanho), não abre nenhum mapa e envia tudo para a nuvem pela fila. É o caminho do B-1. A fidelidade é coberta por um teste com um arquivo sintético no formato exato da v1, com todos os campos.
- **Ainda não feito (sob demanda):** regra de ciclo de vida no R2 para apagar versões órfãs de névoa e memória (precisa da conta Cloudflare), restaurar um snapshot pela interface e o `.nevoa` semanal por Cron.

## 7. Backlog e pendências

**Pendências de arquitetura:** nenhuma em aberto. Arquitetura **aprovada em 08/12/2026**, e a fase 0 foi iniciada.

### B-1 · Migrar a campanha existente da v1 para produção (decisão 14)

**Onde a campanha está hoje:** **não** está no repositório da v1, porque arquivos `.nevoa` são ignorados pelo `.gitignore` e o repositório só tem o código. Ela está no armazenamento local (IndexedDB) do navegador ou do app instalado (`%LOCALAPPDATA%\NevoaDeGuerra\perfil`) na máquina de quem a criou, ou num arquivo `.nevoa` exportado.

**Regras (inegociáveis, só para esta campanha):**

1. A campanha **nunca** é carregada em ambiente local nem em máquina de desenvolvimento. O responsável pelo projeto não deve ter acesso a ela.
2. Ela **nunca** entra no repositório, em seeds, em fixtures de teste ou em issues e PRs (nem como captura de tela).
3. O desenvolvimento e os testes do import usam **apenas arquivos `.nevoa` sintéticos**, gerados por script com mapas fictícios.
4. Quem migra é **o mestre dono da campanha**, não quem desenvolve.
5. A conferência é **"às cegas"**: o import mostra só um resumo (nº de mapas, paredes, criaturas, pins e tamanho), sem renderizar os mapas.
6. Administradores da conta Cloudflare não navegam nos dados dessa campanha (D1 e R2) pelo painel. Quem não é membro da campanha não a vê pela aplicação.

**Procedimento (o import ficou pronto na fase 3; falta só a produção existir):**

1. Na v1, o mestre usa **"⬇ Todos"** e gera o `.nevoa`.
2. Ele faz login em **produção** e cria a campanha (em **Conta**).
3. No editor, escolhe a campanha no seletor de espaço (**☁ <campanha>**) e usa **"⬆ Importar"**. O arquivo é lido no navegador dele e enviado direto para o D1 e o R2 de produção.
4. Antes de importar, o editor mostra só um resumo com números; nenhum mapa é aberto. Depois, se quiser, o mestre abre os mapas (só ele) para validar.
5. A v1 continua instalada como fallback até a primeira sessão bem-sucedida na nuvem. Depois, o mestre decide se apaga o `.nevoa` ou o guarda como backup pessoal.

> As demais campanhas não têm essas restrições. O fluxo recomendado é criá-las direto em produção, mas podem passar pelo ambiente local quando necessário.

**Depende de:** fase 3 (import `.nevoa`), mais testes de fidelidade do import com arquivos sintéticos que cubram todos os campos (paredes, portas, objetos, luzes, pins, criaturas, fotos, névoa e memória).

---

## Anexo A: comparativo de provedores

> Mantido como registro da decisão 3. Onde o texto cita **Cloudflare Access**, a decisão posterior 6 o substituiu por **OAuth próprio no Worker**, com custo igualmente zero.

### A.1 Componentes avaliados

| Função                    | O que precisamos                                                  |
| ------------------------- | ----------------------------------------------------------------- |
| Hospedagem do front (PWA) | Arquivos estáticos + HTTPS + CDN                                  |
| Tempo real                | WebSocket "sala" com fan-out 1 → N e estado da última mensagem    |
| Banco                     | Campanhas, mapas (estado em JSON), telas pareadas, snapshots      |
| Arquivos                  | Imagens de mapa (1–15 MB cada), PNG de névoa e memória, fotos     |
| Autenticação              | Login do(s) mestre(s) do grupo e tokens de display para as telas  |
| Lógica de servidor        | Pequena: pareamento, URLs assinadas de upload/download, validação |

### A.2 Opções

Avaliei quatro combinações: as três pedidas e um híbrido comum.

#### Opção A: Cloudflare (tudo em um)

| Componente | Serviço                                                                                                                                                                      |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Front      | Cloudflare Pages                                                                                                                                                             |
| Tempo real | **Durable Objects** com WebSocket Hibernation: 1 objeto = 1 mesa, com fan-out e último frame guardados no próprio objeto                                                     |
| Banco      | D1 (SQLite) ou o SQLite embutido do próprio Durable Object                                                                                                                   |
| Arquivos   | **R2**, **sem cobrança de egress**                                                                                                                                           |
| Auth       | **Cloudflare Access** (Zero Trust, gratuito até 50 usuários): login por e-mail/Google para uma lista fechada, **sem escrever código de auth**. Telas usam o token de display |
| Lógica     | Workers (TypeScript)                                                                                                                                                         |

- ✅ O Durable Object é exatamente o formato "uma sala por mesa".
- ✅ Free tier **sem pausa por inatividade**.
- ✅ R2 sem egress: as TVs baixarem mapas pesados não custa nada.
- ✅ Um único painel, um único deploy (`wrangler`).
- ✅ POP em São Paulo, com latência baixa.
- ⚠️ No free plan, o Durable Object tem limite de **100 mil requisições/dia**. Mensagens WebSocket **recebidas** contam; o envio para as telas não conta. Com a regra de "só enviar quando muda", uma sessão de 4 h fica bem abaixo disso. Se não ficar, o plano pago custa US$ 5/mês.
- ⚠️ Runtime próprio dos Workers (não é Node completo) e lock-in moderado. D1 e SQLite são mais simples que Postgres (para este projeto, isso é suficiente).

#### Opção B: Supabase (tudo em um)

| Componente | Serviço                                                                       |
| ---------- | ----------------------------------------------------------------------------- |
| Front      | Supabase não hospeda front; usar Cloudflare Pages, Netlify ou Vercel (grátis) |
| Tempo real | **Supabase Realtime (Broadcast)**: canal por mesa                             |
| Banco      | **Postgres** gerenciado, com RLS (Row Level Security)                         |
| Arquivos   | Supabase Storage (S3-like)                                                    |
| Auth       | **Supabase Auth** (magic link, Google), pronto                                |
| Lógica     | Edge Functions (Deno)                                                         |

- ✅ Postgres "de verdade", Auth pronto e RLS. Experiência de desenvolvimento muito boa e rápida de começar.
- ⚠️ **No Free, projetos inativos por ~1 semana são pausados.** Um grupo que joga a cada 15 dias vai encontrar o projeto pausado antes da sessão. Contornos: um ping agendado (gambiarra) ou o plano Pro a **US$ 25/mês**, caro para o uso.
- ⚠️ O Broadcast **não guarda o último estado**. Uma TV que reconecta precisa pedir o frame ao mestre (presença + "request sync") ou ler do banco. Os frames passam pelo servidor do Supabase, com limites de payload e de mensagens/s (100/s no Free).
- ⚠️ No Free: 1 GB de Storage e ~5 GB/mês de egress. Cerca de 30 mapas de 5 MB cabem, e as telas fazem cache. Mesmo assim, é mais apertado que o R2.

#### Opção C: AWS (serverless)

| Componente | Serviço                                                                         |
| ---------- | ------------------------------------------------------------------------------- |
| Front      | S3 + CloudFront (CloudFront tem 1 TB/mês grátis permanente)                     |
| Tempo real | **API Gateway WebSocket + Lambda**, com a lista de conexões da sala no DynamoDB |
| Banco      | DynamoDB (always-free de 25 GB)                                                 |
| Arquivos   | S3 (+ CloudFront)                                                               |
| Auth       | Cognito                                                                         |
| Lógica     | Lambda                                                                          |
| IaC        | SAM, CDK ou Terraform (na prática, obrigatório)                                 |

- ✅ Custo de uso desprezível: WebSocket a ~US$ 1 por milhão de mensagens e US$ 0,25 por milhão de minutos de conexão; Lambda e DynamoDB dentro do always-free.
- ✅ É o padrão do mercado, bom se houver interesse em aprender AWS.
- ⚠️ **É a opção mais complexa**: 6–7 serviços, IAM, IaC e Cognito (que é verboso).
- ⚠️ O API Gateway WebSocket é **sem estado**. O fan-out é um loop em Lambda e o último frame fica no DynamoDB ou S3. Isso significa mais código e mais latência que um Durable Object.
- ⚠️ O free tier de contas novas mudou para um modelo de **créditos com prazo**, então é preciso confirmar na criação da conta. Depois que os créditos acabam, o custo continua em centavos. A região `sa-east-1` custa ~30–50% mais, mas o valor absoluto continua irrisório.
- ⚠️ Alternativa AWS "simples": **Lightsail** (VPS a ~US$ 5/mês) com um servidor Node + Socket.IO + SQLite. É fácil, mas aí você administra um servidor (atualizações, backup, TLS).

#### Opção D: Híbrido Cloudflare + Supabase

Cloudflare Pages (front) + Durable Objects (sala em tempo real) + R2 (arquivos) + **Supabase** só para Postgres + Auth.

- ✅ Usa o melhor de cada um: a sala com estado da Cloudflare e o banco/auth do Supabase.
- ⚠️ Continua com o problema de **pausa do Supabase Free**. São dois provedores, duas contas e dois painéis, o que é mais complexidade sem ganho real para um grupo fechado.

#### A.2.1 Matriz de avaliação (1 = ruim, 5 = ótimo)

| Critério                         | Peso | A · Cloudflare                    | B · Supabase                 | C · AWS serverless         | D · Híbrido |
| -------------------------------- | ---- | --------------------------------- | ---------------------------- | -------------------------- | ----------- |
| Custo para o nosso uso           | 30%  | **5** (US$ 0, US$ 5 no pior caso) | 3 (US$ 0 com pausa / US$ 25) | 4 (centavos após créditos) | 3           |
| Encaixe com "1 mestre → N telas" | 25%  | **5** (Durable Object com estado) | 3 (broadcast sem estado)     | 3 (sem estado + Dynamo)    | **5**       |
| Simplicidade (dev + operação)    | 20%  | 4                                 | **5**                        | 2                          | 3           |
| Confiabilidade no dia do jogo    | 15%  | **5**                             | 2 (pausa)                    | 5                          | 3           |
| Auth para grupo fechado          | 5%   | **5** (Access, zero código)       | **5**                        | 3 (Cognito)                | 5           |
| Portabilidade / lock-in          | 5%   | 3                                 | 4 (Postgres)                 | 3                          | 3           |
| **Total ponderado**              |      | **4,70**                          | 3,40                         | 3,40                       | 3,60        |

### A.3 Estimativa de custo para o nosso uso

Premissas: 4 sessões/mês de 4 h, 1 mestre, 3 telas, ~30 mapas de ~5 MB (≈150 MB) e ~20 mil mensagens do mestre por sessão com throttle.

|                                       | Cloudflare                                                     | Supabase                                                  | AWS serverless                  |
| ------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------- |
| Mensagens tempo real                  | ~80 mil/mês recebidas (limite de 100 mil/**dia**) → **grátis** | ~320 mil/mês entregues (limite de 2 milhões) → **grátis** | ~0,3 milhão/mês → **~US$ 0,30** |
| Arquivos (150 MB + downloads das TVs) | R2 grátis até 10 GB, egress zero → **grátis**                  | 1 GB de Storage / 5 GB de egress → **grátis, mais justo** | S3 + CloudFront → **~US$ 0,05** |
| Banco                                 | **grátis**                                                     | **grátis** (500 MB)                                       | DynamoDB **grátis**             |
| Auth                                  | Access **grátis** (≤50)                                        | **grátis**                                                | Cognito **grátis**              |
| Risco operacional                     | nenhum relevante                                               | **pausa após ~1 semana inativo**                          | nenhum relevante                |
| **Total mensal**                      | **US$ 0** (US$ 5 se passar do limite diário)                   | **US$ 0** com risco de pausa, ou **US$ 25** no Pro        | **~US$ 0–1** após os créditos   |
| Domínio (opcional, todas)             | ~US$ 10/ano                                                    | idem                                                      | idem                            |

> Os preços e limites são de referência (dez/2026) e mudam com frequência. Antes de decidir, confirmar em: [Supabase Pricing](https://supabase.com/pricing), [Supabase Realtime limits](https://supabase.com/docs/guides/realtime/limits), [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing), [API Gateway pricing](https://aws.amazon.com/api-gateway/pricing/).
