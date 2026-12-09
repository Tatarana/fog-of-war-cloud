# Névoa de Guerra Cloud

Versão cloud do [Névoa de Guerra](https://github.com/Tatarana/fog-of-war), uma ferramenta de _fog of war_ para mesas de RPG presenciais.

O mestre controla o mapa no notebook. Uma ou mais TVs e monitores, além dos tablets dos jogadores, mostram em tempo real só o que os personagens podem ver.

> **Status (09/12/2026):** fases 0 a 3 prontas no código. O editor do mestre roda como PWA, com mapas na nuvem e cache offline; há login (desenvolvimento e Google), campanhas, convites, transmissão ao vivo para TVs pareadas e tablets, e o link aberto de emergência. Publicado em produção em `https://fog-of-war.fog-of-war.workers.dev` (deploy pelo CI, com aprovação); falta configurar o login Google de produção: veja [deploy.md](docs/deploy.md). Não há ambiente de preview; os testes são locais.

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
- [Deploy](docs/deploy.md): CI, criação dos recursos na Cloudflare e publicação em produção.
