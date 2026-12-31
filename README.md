<p align="center"><img src="apps/web/public/favicon.svg" width="96" alt="Plantão365" /></p>

# Plantão365

Gestão de escala de plantão (sobreaviso) para equipes: rodízio automático com revisão do gestor, preferências e exceções dos membros, saldo de horas previsto x realizado e avisos por e-mail.

Este README é para quem desenvolve. Uso, implantação, configuração e SSO estão na **[wiki](https://github.com/plantao365/app/wiki)**:

- [Primeiro acesso](https://github.com/plantao365/app/wiki/Primeiro-Acesso) · [Guia do gestor](https://github.com/plantao365/app/wiki/Guia-do-Gestor) · [Guia do membro](https://github.com/plantao365/app/wiki/Guia-do-Membro)
- [Configuração (variáveis de ambiente)](https://github.com/plantao365/app/wiki/Configuracao) · [SSO Entra ID](https://github.com/plantao365/app/wiki/SSO-Entra-ID)
- [Implantação](https://github.com/plantao365/app/wiki/Implantacao): [Kubernetes](https://github.com/plantao365/app/wiki/Implantacao-Kubernetes), [imagem única](https://github.com/plantao365/app/wiki/Implantacao-Imagem-Unica), [Docker Compose](https://github.com/plantao365/app/wiki/Implantacao-Docker-Compose)
- [Papéis e permissões](https://github.com/plantao365/app/wiki/Papeis-e-Permissoes) · [Migração do SDK de plugins](https://github.com/plantao365/app/wiki/Plugins-Migracao-do-SDK)
- [Solução de problemas](https://github.com/plantao365/app/wiki/Solucao-de-Problemas)
- [Plugins](https://github.com/plantao365/app/wiki/Plugins) (a partir da 2.0.0): [guia do autor](https://github.com/plantao365/app/wiki/Plugins-Guia-do-Autor), [contrato](https://github.com/plantao365/app/wiki/Plugins-Contrato), [operação](https://github.com/plantao365/app/wiki/Plugins-Operacao)

## Stack

| Camada  | Tecnologia                                                            |
| ------- | --------------------------------------------------------------------- |
| API     | Node 22, [Hono](https://hono.dev), TypeScript, postgres.js, zod, pino |
| Web     | React 19, Vite, React Router                                          |
| Domínio | `packages/shared` (TypeScript puro: datas, turnos, motor de rodízio)  |
| Banco   | PostgreSQL com migrações SQL up/down                                  |
| Testes  | Vitest + Testing Library                                              |

## Estrutura (monorepo npm workspaces)

```
apps/
  api/            API Hono, migrações em apps/api/migrations
  web/            SPA React
packages/
  shared/         regras de domínio compartilhadas (@plantao365/shared)
  plugin-sdk/     contrato do kernel e CLI plantao-plugin (@plantao365/plugin-sdk)
  web-sdk/        design system e SDK do front dos plugins (@plantao365/web-sdk)
e2e/              Playwright: aparência do plugin e papéis/permissões
deploy/k8s/       manifests Kubernetes (Kustomize)
docs/             permissões, plugins e ADRs
```

Convenções de código, rotas e padrão de telas: [CLAUDE.md](CLAUDE.md). Plugins moram em repositório próprio: [emergency-contacts-plugin](https://github.com/plantao365/emergency-contacts-plugin) (referência) e [splunk-on-call-plugin](https://github.com/plantao365/splunk-on-call-plugin).

### Papéis e permissões

O acesso é por permissão (`recurso:ação`), agrupada em papéis que o Admin cadastra em **Configuração > Papéis**. Vêm de fábrica Admin, Convidado, Gestor e Membro; quem entra sem vínculo é Convidado. A API nega por padrão: **toda rota, tela e botão novos declaram a permissão que exigem**. Catálogo, matriz e regras em [docs/permissions.md](docs/permissions.md); guia do autor de plugin (que também declara permissões) em [docs/plugins.md](docs/plugins.md).

## Começando

Pré-requisitos: Node >= 22, npm >= 10 e um PostgreSQL acessível.

```bash
npm ci
cp .env.example .env        # ajuste DATABASE_URL e MANAGER_EMAILS
npm run migrate -w @plantao365/api -- up
npm run dev                 # API em :3000 e web em :5173
```

Sem SSO configurado, defina `MASTER_USERNAME`/`MASTER_PASSWORD` no `.env` e entre por "Acesso master" na tela de login. Demais variáveis em [`.env.example`](.env.example) e na [wiki](https://github.com/plantao365/app/wiki/Configuracao).

### Migrações

Novo par numerado `NNNN_nome.up.sql` / `.down.sql` em `apps/api/migrations`; nunca edite migração já aplicada. A API aplica as pendentes ao subir (com lock entre réplicas); `AUTO_MIGRATE=false` desliga.

```bash
npm run migrate -w @plantao365/api -- status
npm run migrate -w @plantao365/api -- up
npm run migrate -w @plantao365/api -- down 1     # reverte N migrações (ou "all")
```

## Scripts

| Comando                           | O que faz                         |
| --------------------------------- | --------------------------------- |
| `npm run dev`                     | API e web em modo desenvolvimento |
| `npm run build`                   | build de shared, api e web        |
| `npm run lint`                    | ESLint                            |
| `npm run format` / `format:check` | Prettier                          |
| `npm run typecheck`               | `tsc -b`                          |
| `npm test`                        | Vitest                            |
| `npm run test:e2e`                | Playwright (ver CONTRIBUTING)     |

Antes de abrir PR: `npm run format:check && npm run lint && npm run typecheck && npm test && npm run build`.

Os testes de API que usam banco pulam sem `TEST_DATABASE_URL`; com ela, criam bancos temporários (o usuário precisa poder criar bancos):

```bash
TEST_DATABASE_URL=postgres://usuario:senha@localhost:5432/postgres npm test
```

## Releases

Versionamento automático com [semantic-release](https://semantic-release.gitbook.io) e [Gitmoji](https://gitmoji.dev) a cada push em `main`: tag `vX.Y.Z`, `CHANGELOG.md` e GitHub Release. Cada release publica:

- `@plantao365/shared`, `@plantao365/api`, `@plantao365/plugin-sdk` e `@plantao365/web-sdk` no GitHub Packages (npm);
- imagens `ghcr.io/plantao365/app-api` e `ghcr.io/plantao365/app` (API + front), tags `X.Y.Z`, `X.Y` e `latest`.

Regras de commit em [CONTRIBUTING.md](CONTRIBUTING.md).

## Segurança

Encontrou uma vulnerabilidade? **Não abra issue pública.** Use o relato privado na aba **Security ›
Report a vulnerability** do repositório, conforme a [política de segurança](https://github.com/plantao365/.github/blob/main/SECURITY.md)
da organização.

## Licença

Distribuído sob a [GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0-only`). Quem rodar uma versão modificada como serviço de rede precisa disponibilizar o código-fonte dessa versão aos usuários.
