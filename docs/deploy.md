# Névoa de Guerra Cloud: deploy

**Status:** em preparação desde 09/12/2026, ainda sem deploy. Conta, subdomínio (`fog-of-war`), banco D1 e `wrangler.jsonc` prontos.

**Ambientes:** só **local** e **produção** (decisão de 09/12/2026). Não há preview: cada versão é testada no ambiente local antes de ir para a mesa. Por isso o deploy de produção **nunca roda sozinho**: um administrador dispara manualmente no GitHub.

O deploy é sempre feito pelo **CI** (`.github/workflows/ci.yml`), nunca da máquina de alguém. O CI roda formatação, lint, tipos, testes e build a cada push e pull request. O job de deploy existe, mas fica **desligado** até os passos abaixo serem feitos.

Todos os recursos na Cloudflare se chamam **`fog-of-war`**.

## 1. Uma vez: conta e recursos

Quem faz: um administrador da conta do grupo, no painel (dash.cloudflare.com, em inglês). A busca do topo leva direto a cada tela.

1. **Segurança:** 2FA ligado (ícone do perfil → **Profile → Authentication**) e um segundo administrador convidado (**Manage account → Settings → Members**, papel **Super Administrator**). Cada administrador com o próprio login, sem senha compartilhada.
2. **Subdomínio:** **Build → Compute → Workers & Pages**. O endereço será `fog-of-war.fog-of-war.workers.dev` (worker `fog-of-war` no subdomínio `fog-of-war`).
3. **R2:** **Build → Storage & databases → R2 object storage** e ativar o plano (exige cartão cadastrado, mesmo no gratuito).
4. **Banco:** **Storage & databases → D1 SQL database → Create database**, nome `fog-of-war`. Copiar o **Database ID**.
5. **Bucket:** **R2 object storage → Create bucket**, nome `fog-of-war`, privado (sem acesso público nem domínio).
6. No `wrangler.jsonc`, em `env.production`:
   - trocar o `database_id` de placeholder pelo **Database ID**;
   - trocar `SUBDOMINIO` em `APP_URL` pelo subdomínio.
7. Rodar `npm run cf-typegen` e commitar.

O Durable Object `Mesa` é criado sozinho no primeiro deploy (migration `v1` do `wrangler.jsonc`).

## 2. Uma vez: token do CI e GitHub

1. No painel da Cloudflare, ícone do perfil → **Profile → API Tokens → Create Token → Custom token**, com **permissão mínima**:
   - Account → Workers Scripts: Edit
   - Account → D1: Edit
   - Account → Workers R2 Storage: Edit
   - Account → Account Settings: Read
   - Account Resources: só a conta do grupo.
2. No GitHub (`Tatarana/fog-of-war-cloud`, repositório público), em **Settings → Environments → New environment**, crie `production`:
   - marque **Required reviewers** e adicione quem pode aprovar deploys (pelo menos 1 administrador; com 2, marque também **Prevent self-review** se quiser que um aprove o push do outro);
   - em **Deployment branches and tags**, escolha **Selected branches and tags** e adicione `main`;
   - em **Environment secrets**: `CLOUDFLARE_API_TOKEN` = o token (colado direto no GitHub, nunca em chat ou arquivo) e `CLOUDFLARE_ACCOUNT_ID` = o id da conta (no painel, em **Workers & Pages**, coluna da direita).
3. Em **Settings → Secrets and variables → Actions → Variables**, crie a variável de repositório `DEPLOY_PRODUCAO` = `true`. Ela é a chave geral: com outro valor (ou apagada), nenhum deploy é sequer preparado.

**Para publicar:** todo push na `main` (ou **Actions → CI → Run workflow** na `main`) roda as verificações e deixa o job **Deploy em produção** parado em _Waiting for review_. Um revisor abre o run, clica em **Review deployments → production → Approve and deploy**, e só então o CI aplica as migrations no D1 de produção e publica em `https://fog-of-war.fog-of-war.workers.dev`. Sem aprovação, o deploy expira em 30 dias sem fazer nada.

> Os segredos ficam no environment, então só um job aprovado os recebe. Pull requests (inclusive de forks) rodam apenas as verificações, sem segredo nenhum.

## 3. Segredos do Worker

Cadastrados uma vez, pelo painel (**Workers & Pages → fog-of-war → Settings → Variables and Secrets**) ou pelo Wrangler. Nunca no repositório.

```powershell
npx wrangler secret put GOOGLE_CLIENT_ID --env production
```

```powershell
npx wrangler secret put GOOGLE_CLIENT_SECRET --env production
```

```powershell
npx wrangler secret put ADMIN_EMAILS --env production
```

- O client OAuth de produção é separado do de desenvolvimento, com o redirect `https://fog-of-war.fog-of-war.workers.dev/api/auth/google/callback`.
- `DEV_LOGIN` **nunca** é definido em produção.

## 4. Regras

- Migrations: sempre testadas no ambiente local antes de ir para produção; nunca editar uma migration já aplicada.
- Nada de `wrangler deploy` manual a partir da máquina local.
- A campanha restrita (decisão 14, B-1) só entra em **produção**, migrada pelo próprio mestre.
