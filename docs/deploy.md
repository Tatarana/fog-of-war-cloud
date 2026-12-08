# Névoa de Guerra Cloud: deploy

**Status:** preparado em 08/12/2026, ainda não executado. Depende da conta Cloudflare do grupo (decisão 13).

O deploy é sempre feito pelo **CI** (`.github/workflows/ci.yml`), nunca da máquina de alguém. O CI já roda formatação, lint, tipos, testes e build a cada push e pull request. O job de deploy em preview existe, mas fica **desligado** até os passos abaixo serem feitos.

## 1. Uma vez: conta e recursos

Quem faz: um dos administradores da conta do grupo.

1. Criar a conta Cloudflare do grupo, com **2FA**, e convidar o segundo administrador (também com 2FA).
2. Em **Workers & Pages**, escolher o subdomínio gratuito `<subdominio>.workers.dev` (decisão 11).
3. Instalar e entrar no Wrangler numa máquina de administrador:

   ```powershell
   npx wrangler login
   ```

4. Criar os recursos de **preview**:

   ```powershell
   npx wrangler d1 create nevoa-preview
   ```

   ```powershell
   npx wrangler r2 bucket create nevoa-arquivos-preview
   ```

5. Criar os recursos de **produção** (só quando for a hora de produção):

   ```powershell
   npx wrangler d1 create nevoa-producao
   ```

   ```powershell
   npx wrangler r2 bucket create nevoa-arquivos-producao
   ```

6. No `wrangler.jsonc`, em `env.preview` (e depois `env.production`):
   - trocar o `database_id` de placeholder (`...0001` / `...0002`) pelo id que o `d1 create` mostrou;
   - trocar `SUBDOMINIO` em `APP_URL` pelo subdomínio escolhido.
7. Rodar `npm run cf-typegen` e commitar.

O Durable Object `Mesa` é criado sozinho no primeiro deploy (migration `v1` do `wrangler.jsonc`).

## 2. Uma vez: token do CI

1. Em **My Profile → API Tokens**, criar um token com **permissão mínima**:
   - Account → Workers Scripts: Edit
   - Account → D1: Edit
   - Account → Workers R2 Storage: Edit
   - restrito à conta do grupo.
2. No GitHub, em **Settings → Secrets and variables → Actions**:
   - segredo `CLOUDFLARE_API_TOKEN` = o token;
   - segredo `CLOUDFLARE_ACCOUNT_ID` = o id da conta (painel da Cloudflare, coluna da direita);
   - variável `DEPLOY_PREVIEW` = `true`.
3. Em **Settings → Environments**, criar o ambiente `preview`. Opcional: exigir aprovação de um administrador.

A partir daí, cada push no `main` que passar nas verificações aplica as migrations no D1 de preview e publica em `https://nevoa-preview.<subdominio>.workers.dev`.

## 3. Segredos do Worker (fase 2)

Quando o login Google existir, cadastrar em cada ambiente (nunca no repositório):

```powershell
npx wrangler secret put GOOGLE_CLIENT_ID --env preview
```

```powershell
npx wrangler secret put GOOGLE_CLIENT_SECRET --env preview
```

```powershell
npx wrangler secret put ADMIN_EMAILS --env preview
```

`DEV_LOGIN` **nunca** é definido em preview nem em produção.

## 4. Produção

Ainda não há job de produção. Ele será adicionado quando a fase 2 estiver em preview, com aprovação manual obrigatória no ambiente `production` do GitHub. A ordem é sempre **local → preview → produção**, inclusive para migrations.

> A campanha restrita (decisão 14, B-1) só entra em **produção**, migrada pelo mestre na fase 3. Nunca no preview.
