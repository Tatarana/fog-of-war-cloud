# Ambiente local de desenvolvimento

**Status:** v4 (09/12/2026). Fases 0 a 3 implementadas; ambientes reduzidos a local e produção.

## 1. Princípios

1. **Um comando para subir tudo.** `npm run dev` sobe o front, o Worker (API), o Durable Object da mesa, o D1 e o R2, **todos locais**.
2. **100% offline por padrão.** O desenvolvimento local não precisa de conta Cloudflare nem de internet. Os serviços da Cloudflare são emulados pelo próprio runtime de produção (`workerd`, via Wrangler/Miniflare).
3. **Nunca tocar dados de produção** a partir da máquina local. Não há ambiente de preview: os testes são todos locais, e só o CI publica em produção (após aprovação de um revisor).
4. **Mesmo código em todo lugar.** A diferença entre local e produção fica só na configuração (`wrangler.jsonc` com o ambiente `production` e secrets).
5. **Windows como plataforma principal.** Os comandos funcionam em PowerShell, e também em macOS/Linux.
6. **Campanhas reais.**
   - O fluxo recomendado é criá-las **direto em produção**.
   - Trazer uma campanha real para o ambiente local é permitido quando houver necessidade, por exemplo para depurar.
   - **Exceção:** a campanha existente da v1 (item B-1 de [arquitetura-cloud.md](arquitetura-cloud.md#b-1--migrar-a-campanha-existente-da-v1-para-produção-decisão-14)) **nunca** entra no ambiente local.
   - O seed e os testes usam apenas dados fictícios.
   - Arquivos `.nevoa` são ignorados pelo Git.

## 2. Pré-requisitos

| Ferramenta                         | Versão                                                  | Para quê                                                     | Obrigatório                                |
| ---------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------ |
| Git                                | 2.28+                                                   | Código                                                       | Sim                                        |
| Node.js                            | **24 ou superior** (testado no 26)                      | Runtime de build e ferramentas                               | Sim                                        |
| npm                                | **12 ou superior**                                      | Gerenciador de pacotes                                       | Sim                                        |
| Navegador                          | Chrome ou Edge atualizados                              | Mestre/PWA, DevTools                                         | Sim                                        |
| Wrangler                           | 4.x (instalado como dependência do projeto, não global) | Emulação Cloudflare e deploy                                 | Automático                                 |
| `cloudflared`                      | Atual                                                   | Túnel HTTPS para testar em TV, tablet ou celular             | Opcional                                   |
| Projeto Google Cloud (OAuth "dev") | —                                                       | Testar o login Google real **(fase 2)**                      | Opcional (haverá login de desenvolvimento) |
| VS Code                            | Atual                                                   | Editor sugerido (extensões: ESLint, Prettier, SQLite Viewer) | Opcional                                   |

**Por que npm 12:**

- O npm 11.4 tem um bug que impede instalar o Vitest ("Cannot read properties of null (reading 'edgesOut')").
- O npm 12 bloqueia scripts de instalação por padrão. O projeto libera só os que precisa (`esbuild` e `workerd`) na seção `allowScripts` do `package.json`. Ao atualizar essas dependências, revise com `npm install-scripts ls` e aprove com `npm install-scripts approve <pacote>`.

Instalação no Windows (uma vez):

```powershell
winget install Git.Git OpenJS.NodeJS
```

```powershell
npm install -g npm@12
```

```powershell
winget install Cloudflare.cloudflared
```

## 3. Estrutura do repositório

É um único pacote: front e Worker no mesmo projeto Vite, usando o `@cloudflare/vite-plugin`.

```
fog-of-war-cloud/
├─ docs/                      arquitetura e este guia
├─ index.html                 editor do mestre (/)
├─ diagnostico.html           página de diagnóstico do ambiente (/diagnostico.html)
├─ public/                    manifesto e ícones do PWA (os ícones saem de `npm run icones`)
├─ src/
│  ├─ client/editor/          editor do mestre (fase 1); depois, TV e jogador
│  ├─ client/diagnostico/     página de diagnóstico
│  ├─ sw/sw.js                modelo do service worker (o build completa a lista de arquivos)
│  ├─ motor/                  motor de visão e névoa portado da v1 (puro, testável)
│  ├─ shared/                 código comum ao front e ao Worker (limites; depois, protocolo de frames)
│  └─ worker/                 API (index.ts) e Durable Object "Mesa" (mesa.ts)
├─ migrations/                SQL do D1 (0001_esquema_inicial.sql, …), nunca editar uma já aplicada
├─ seeds/                     dados FICTÍCIOS (dev.sql + arquivos/salao.png para o R2, gerado por scripts/gerar-mapa-seed.mjs)
├─ scripts/                   seed.mjs, reset.mjs (chamam o Wrangler local), gerar-icones.mjs
├─ tests/
│  ├─ motor/                  testes do motor (Node)
│  └─ worker/                 testes do Worker e do DO (workerd, com D1/R2/DO isolados)
├─ wrangler.jsonc             bindings: DB (D1), ARQUIVOS (R2), MESA (DO)
├─ worker-configuration.d.ts  tipos gerados por `npm run cf-typegen` (versionado)
├─ vite.config.ts / vitest.config.ts / eslint.config.js / tsconfig.*.json
├─ .dev.vars.example          modelo dos segredos locais (versionado)
└─ .dev.vars                  segredos locais reais (NUNCA versionado)
```

## 4. Primeira execução

```powershell
git clone https://github.com/Tatarana/fog-of-war-cloud.git
```

```powershell
cd fog-of-war-cloud
```

```powershell
npm ci
```

```powershell
Copy-Item .dev.vars.example .dev.vars
```

```powershell
npm run db:reset
```

```powershell
npm run dev
```

Depois abra **http://localhost:5173**: é o editor do mestre. Arraste uma imagem de mapa (PNG, JPG ou WebP) para começar. Os mapas ficam no IndexedDB deste navegador, neste endereço.

Para conferir o ambiente, abra **http://localhost:5173/diagnostico.html**:

- a página deve mostrar ✓ em API, D1 (1 campanha, a "Cripta de Teste", fictícia), R2 e Sala ao vivo;
- abra em duas abas e envie uma mensagem: ela deve aparecer na outra aba.

> **Atenção:** o editor importa arquivos `.nevoa`. A campanha restrita (decisão 14 da arquitetura) **nunca** deve ser importada no ambiente local.

O `npm run db:reset` apaga o estado local, aplica todas as migrations e carrega o seed fictício.

## 5. Scripts

| Script                                  | O que faz                                                                                                      |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                           | Vite + Worker + DO + D1 + R2 locais, com hot reload no front e no Worker                                       |
| `npm run db:migrate`                    | `wrangler d1 migrations apply DB --local`                                                                      |
| `npm run db:seed`                       | Carrega `seeds/dev.sql` no D1 local e o mapa fictício no R2 local                                              |
| `npm run db:reset`                      | Apaga `.wrangler/state` (D1, R2 e DO locais), depois aplica as migrations e o seed                             |
| `npm run db:shell -- "<SQL>"`           | `wrangler d1 execute DB --local --command "<SQL>"`, para inspecionar o banco local                             |
| `npm test`                              | Testes do motor (Node) e do Worker/DO (`@cloudflare/vitest-plugin`, no `workerd`)                              |
| `npm run typecheck`                     | Confere se `worker-configuration.d.ts` está atualizado e roda o TypeScript estrito (front, Worker e scripts)   |
| `npm run lint` / `npm run format:check` | ESLint / Prettier                                                                                              |
| `npm run format`                        | Formata tudo com Prettier                                                                                      |
| `npm run cf-typegen`                    | Regenera os tipos dos bindings depois de mudar o `wrangler.jsonc` ou o `.dev.vars`                             |
| `npm run tunnel`                        | `cloudflared tunnel --url http://localhost:5173`, que gera uma URL HTTPS temporária para TV, tablet ou celular |
| `npm run build` / `npm run preview`     | Build de produção / build servido localmente pelo `workerd` (é onde o service worker do PWA funciona)          |
| `npm run icones`                        | Regenera os ícones do PWA em `public/`                                                                         |

Exemplo de consulta ao banco local:

```powershell
npm run db:shell -- "SELECT id, nome FROM campanhas"
```

## 6. O que é emulado localmente

| Produção                  | Local                                                   | Onde ficam os dados      |
| ------------------------- | ------------------------------------------------------- | ------------------------ |
| Workers (API)             | `workerd` via `@cloudflare/vite-plugin`                 | —                        |
| Durable Object "Mesa"     | `workerd`, com WebSocket e hibernação                   | `.wrangler/state/`       |
| D1                        | SQLite local                                            | `.wrangler/state/v3/d1/` |
| R2                        | Armazenamento local em disco                            | `.wrangler/state/v3/r2/` |
| Cron Triggers             | Disparo manual por URL de teste do Wrangler             | —                        |
| Google OAuth **(fase 2)** | Client OAuth "dev" real **ou** login de desenvolvimento | —                        |

- `.wrangler/` está no `.gitignore`. Para começar do zero, use `npm run db:reset`.
- Os testes (`npm test`) **não** usam `.wrangler/state`: cada arquivo de teste roda com D1, R2 e DO próprios, vazios, e recebe as migrations aplicadas.

## 7. Autenticação no ambiente local (fase 2)

Duas opções, que podem coexistir. A página é **http://localhost:5173/conta.html**.

### 7.1 Login de desenvolvimento (padrão)

- Botão **"Entrar como… (dev)"**, com os usuários do seed: `dono@dev.local`, `mestre@dev.local` e `jogador@dev.local`. No seed eles já existem com o provedor `dev`.
- A sessão criada é **real** (mesma tabela `sessoes`, mesmo cookie), então autorização, convites e papéis são testados de verdade.
- **Trava dupla** (implementada em `src/worker/dev.ts`): a rota só existe quando `DEV_LOGIN=1` **e** o host da requisição é `localhost`, `127.0.0.1` ou o túnel temporário (`*.trycloudflare.com`). Em produção, `DEV_LOGIN` não é definido, e os testes garantem que a rota responde 404 fora de um host local. Sessões de usuários só com identidade `dev` são recusadas fora do ambiente local.
- **Rede local por IP** (ex.: `http://192.168.0.10:5173`) não serve para login: o cookie `__Host-sessao` é `Secure`, e o navegador só o aceita em HTTPS ou em `localhost`. Para tablet ou celular, use o túnel.

### 7.2 Google real (opcional)

1. No Google Cloud Console, crie um client OAuth "Web" **exclusivo de desenvolvimento** (separado do de produção).
2. Cadastre o redirect `http://localhost:5173/api/auth/google/callback`. O Google aceita `http://localhost` para desenvolvimento.
3. Preencha `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no `.dev.vars` e reinicie o `npm run dev`. O botão "Entrar com Google" da página de conta se liga sozinho; sem essas variáveis ele fica desligado.

URLs do `cloudflared` (`*.trycloudflare.com`) mudam a cada execução e **não** servem como redirect do Google. Pelo túnel, use o login de desenvolvimento.

## 8. Segredos e configuração (`.dev.vars`)

O `.dev.vars.example`, versionado, tem apenas nomes e valores de desenvolvimento:

```
APP_URL=http://localhost:5173
ADMIN_EMAILS=dono@dev.local
DEV_LOGIN=1
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
```

- `.dev.vars` **nunca** é versionado.
- Em produção, os mesmos nomes são definidos com `wrangler secret put --env production`.
- Nenhum segredo vai para o código do front.
- Depois de adicionar uma variável, rode `npm run cf-typegen` para atualizar os tipos.

## 9. Testando com TVs, tablets e celulares

| Cenário                        | Como                                                                                     | Limitações                                                                                                                                                                            |
| ------------------------------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mesmo computador (2 janelas)   | Mestre e tela em `http://localhost:5173`, em janelas ou perfis diferentes                | Nenhuma: é o caso mais comum                                                                                                                                                          |
| TV ou tablet na rede local     | `npm run dev -- --host` e abrir `http://<IP-do-PC>:5173`                                 | Fora de "contexto seguro": sem Service Worker (PWA) e sem login Google. Para TVs, que só usam WebSocket + canvas, basta. Pode ser preciso liberar a porta 5173 no Firewall do Windows |
| Qualquer dispositivo com HTTPS | `npm run tunnel` (com `npm run dev` rodando) e abrir a URL `https://….trycloudflare.com` | URL temporária. Login Google indisponível (use o login de dev). Requer internet                                                                                                       |

O pareamento de tela (`/tela.html` na TV) e o link aberto funcionam nos três cenários. Pela rede local por IP (HTTP), a TV deve parear e assistir normalmente, porque usa o próprio token e não o cookie de login (ainda não testado numa TV real).

## 10. Ambientes

Só dois (decisão de 09/12/2026): **local** para desenvolver e testar, e **produção** para a mesa. Não há preview.

| Ambiente       | Onde                                | Dados                           | Login                       |
| -------------- | ----------------------------------- | ------------------------------- | --------------------------- |
| **local**      | Máquina do desenvolvedor            | `.wrangler/state` (descartável) | Dev login e/ou Google "dev" |
| **production** | `fog-of-war.fog-of-war.workers.dev` | D1 e R2 `fog-of-war`            | Google (client de produção) |

- O ambiente `production` está no `wrangler.jsonc`, com o id do banco como placeholder até ele ser criado ([deploy.md](deploy.md)). A configuração do topo do arquivo é a do ambiente local.
- **PWA:** em `npm run dev` o service worker não é registrado. Para testar a instalação e o uso sem internet, use `npm run preview` (http://localhost:4173), abra uma vez, pare o servidor e recarregue. (Apesar do nome, é o build de produção servido **localmente**, não um ambiente remoto.)
- O deploy em produção é feito pelo CI (GitHub Actions), com token de API de permissão mínima, e só depois que um revisor aprova o deploy no environment `production`; o passo a passo está em [deploy.md](deploy.md). Nada de deploy manual a partir da máquina local.
- Migrations sempre passam por **local → produção**: testadas no ambiente local antes do push.

## 11. Solução de problemas

| Sintoma                                                     | Causa provável                                                             | Ação                                                                                           |
| ----------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `npm install` falha com "reading 'edgesOut'"                | npm 11.x                                                                   | `npm install -g npm@12`                                                                        |
| Aviso "install scripts blocked" após atualizar dependências | npm 12 bloqueia scripts não aprovados                                      | `npm install-scripts ls` e, se for `esbuild`/`workerd`, `npm install-scripts approve <pacote>` |
| `npm run typecheck` diz que os tipos estão desatualizados   | `wrangler.jsonc` ou `.dev.vars` mudou                                      | `npm run cf-typegen`                                                                           |
| A TV na rede local não conecta                              | Firewall do Windows                                                        | Liberar a porta 5173 para a rede privada                                                       |
| O Vite recusa o host do túnel                               | `server.allowedHosts`                                                      | Já liberado para `.trycloudflare.com` no `vite.config.ts`                                      |
| O banco local está inconsistente                            | Migration alterada depois de aplicada                                      | `npm run db:reset` (migrations já publicadas nunca são editadas; cria-se uma nova)             |
| O login Google falha localmente **(fase 2)**                | Redirect URI diferente de `http://localhost:5173/api/auth/google/callback` | Conferir o client OAuth "dev" e a porta                                                        |
| O build local (4173) mostra uma versão antiga do editor     | Service worker do build anterior                                           | Recarregar uma vez (a versão nova assume sozinha) ou limpar o site no DevTools → Application   |
| A janela dos jogadores não abre                             | Bloqueio de pop-up do navegador                                            | Permitir pop-ups para o endereço do editor                                                     |
