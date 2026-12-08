# Névoa de Guerra Cloud

Versão cloud do [Névoa de Guerra](https://github.com/Tatarana/fog-of-war), uma ferramenta de _fog of war_ para mesas de RPG presenciais.

O mestre controla o mapa no notebook. Uma ou mais TVs e monitores, além dos tablets dos jogadores, mostram em tempo real só o que os personagens podem ver.

> **Status:** fase 1 em andamento. O editor do mestre (o da v1, reescrito em TypeScript sobre o motor portado) roda em `/` como PWA: salva no navegador, pode ser instalado como app e abre sem internet. Falta publicar no ambiente de preview, o que depende da conta Cloudflare do grupo. A página de diagnóstico do ambiente ficou em `/diagnostico.html`.
>
> **Fase 2 em andamento:** sessões, login de desenvolvimento, login Google (pronto; falta o client OAuth do grupo), campanhas, membros, convites e a transmissão ao vivo do editor para o tablet do jogador (`/ver.html`) já funcionam. Faltam o pareamento das TVs e o link aberto.

## Começando

Requer Node 24+ e **npm 12+**. Veja o [guia do ambiente local](docs/ambiente-local.md).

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

## Documentação

- [Arquitetura cloud](docs/arquitetura-cloud.md): decisões, Cloudflare, armazenamento, autenticação e segurança, roadmap.
- [Ambiente local](docs/ambiente-local.md): como rodar e testar na sua máquina.
- [Deploy](docs/deploy.md): CI, criação dos recursos na Cloudflare e publicação em preview e produção.
