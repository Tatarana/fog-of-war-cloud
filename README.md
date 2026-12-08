# Névoa de Guerra Cloud

Versão cloud do [Névoa de Guerra](https://github.com/Tatarana/fog-of-war), uma ferramenta de _fog of war_ para mesas de RPG presenciais.

O mestre controla o mapa no notebook. Uma ou mais TVs e monitores, além dos tablets dos jogadores, mostram em tempo real só o que os personagens podem ver.

> **Status:** fase 0 concluída. O ambiente local funciona (página de diagnóstico, D1, R2 e sala ao vivo), e o motor de visão e névoa da v1 foi portado para `src/motor`, com testes de fidelidade. Próximo passo: fase 1 (editor do mestre como PWA).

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
