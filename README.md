# Névoa de Guerra Cloud

Versão cloud do [Névoa de Guerra](https://github.com/Tatarana/fog-of-war), uma ferramenta de _fog of war_ para mesas de RPG presenciais.

O mestre controla o mapa no notebook. Uma ou mais TVs e monitores, além dos tablets dos jogadores, mostram em tempo real só o que os personagens podem ver.

> **Status:** fase 1 em andamento. O editor do mestre (o da v1, reescrito em TypeScript sobre o motor portado) roda em `/` como PWA: salva no navegador, pode ser instalado como app e abre sem internet. Falta publicar no ambiente de preview, o que depende da conta Cloudflare do grupo. A página de diagnóstico do ambiente ficou em `/diagnostico.html`.
>
> **Fase 2 concluída:** login (desenvolvimento e Google, que só espera o client OAuth do grupo), campanhas, convites, transmissão ao vivo do editor, visão do jogador (`/ver.html`), TVs pareadas por código e QR (`/tela.html`) e o link aberto de emergência.
>
> **Fase 3 concluída:** mapas da campanha na nuvem (D1 + R2), com cache offline e sincronização em segundo plano no editor, e import de `.nevoa` direto para a campanha, com resumo às cegas.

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
