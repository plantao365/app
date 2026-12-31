# Contribuindo

## Fluxo

1. Todo o trabalho entra na branch `main`; sub-tarefas de uma milestone entram na branch dela (ver [release candidate](#release-candidate-em-branch-de-milestone)).
2. Antes de abrir PR ou fazer push, rode:
   ```bash
   npm run format:check && npm run lint && npm run typecheck && npm test && npm run build
   ```
3. Mantenha mudanças pequenas e com testes. Código de domínio fica em `packages/shared` e deve continuar puro e determinístico (sem `Date.now`, `Math.random`).
4. Mudanças de banco: nova migração numerada em `apps/api/migrations` com `up` e `down`; nunca edite uma migração já aplicada.
5. Ações do gestor que alteram dados devem gravar auditoria (`recordAudit`) na mesma transação.

## E2E de navegador (Playwright)

O job `e2e` do CI sobe Postgres e a API com o build do front, instala o plugin de referência [emergency-contacts](https://github.com/plantao365/emergency-contacts-plugin) (commit fixado em `e2e/env.ts`), habilita com a master key e compara listagem, formulário e slot do perfil (claro/escuro, desktop/mobile) com os snapshots em `e2e/snapshots`. Também compara os estilos computados do plugin com os de telas nativas.

O projeto `rbac` (`e2e/rbac.spec.ts`, só desktop) cobre papéis e permissões: o Admin cria um papel e o atribui a um membro da equipe, que vê só o permitido; quem entra sem vínculo é Convidado; a permissão declarada pelo plugin aparece no catálogo, é concedida e revogada. Os usuários de teste são criados direto no banco com uma sessão própria (o login real é por IdP externo); o Admin é a master key.

Para rodar na máquina, com um Postgres local (o banco `plantao365_e2e` é apagado e recriado):

```bash
npm run build && npx playwright install chromium && npm run test:e2e
```

`E2E_DATABASE_URL` troca o servidor (padrão `postgres://postgres:postgres@localhost:5432/postgres`). Os snapshots são do Linux: em outro sistema as fotos não são comparáveis. Para regerá-los depois de uma mudança visual intencional (revise as imagens no diff):

```bash
docker run -d --name p365-e2e-db -e POSTGRES_PASSWORD=postgres -p 5433:5432 postgres:17
docker run --rm -v "$PWD:/src" --add-host=host.docker.internal:host-gateway -e E2E_DATABASE_URL=postgres://postgres:postgres@host.docker.internal:5433/postgres mcr.microsoft.com/playwright:v1.65.1-noble sh /src/e2e/update-snapshots.sh
docker rm -f p365-e2e-db
```

Ao atualizar o `@playwright/test`, troque a tag da imagem aqui e no workflow.

## Commits

Cada commit segue **Gitmoji + Conventional Commits**:

```
<gitmoji> tipo(escopo): descrição curta no imperativo
```

- O gitmoji vem **primeiro** na linha de assunto e define a versão publicada.
- Assunto com no máximo 100 caracteres.
- `tipo`: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci`, `build`, `perf`.
- `escopo`: `api`, `web`, `shared`, `db`, `ci`, etc.

Exemplos:

```
✨ feat(api): gerar rascunho de escala por período
🐛 fix(web): corrige filtro de ano na tela de saldo
📝 docs: atualiza instruções de migração
```

### Efeito no versionamento

| Gitmoji                                   | Versão      |
| ----------------------------------------- | ----------- |
| 💥 `:boom:` (breaking change)             | major       |
| ✨ `:sparkles:` (funcionalidade)          | minor       |
| 🐛 `:bug:`, 🚑️ `:ambulance:`, 🔒️ `:lock:` | patch       |
| demais (📝 ♻️ ✅ 🔧 …)                    | sem release |

A cada push em `main`, o workflow [Release](.github/workflows/release.yml) valida (formatação, lint, tipos, testes, build) e roda o semantic-release, que cria a tag, atualiza `CHANGELOG.md` e publica o GitHub Release. O commit de release (`🔖 chore(release): …`) leva `[skip ci]`; não o edite à mão.

### Release candidate em branch de milestone

Um push na branch de milestone (`RC_BRANCH` em [release.config.js](release.config.js), a mesma de `on.push.branches` em `release.yml`) roda a mesma validação e publica um pré-release `X.Y.Z-rc.N`: tag, GitHub Release marcado como pré-release, pacotes npm na dist-tag `rc` e imagens Docker com a versão e a tag móvel `rc` (`latest` só muda pela `main`). A RC não gera commit de release nem altera o `CHANGELOG.md`; a versão final sai no merge para a `main`.

A branch atual é `feat/mcp` (milestone "Disponibilização MCP"). Para uma nova milestone, troque a branch nos dois lugares.

## Segurança

Vulnerabilidade de segurança não entra em issue nem PR público: relate em privado pela aba
**Security › Report a vulnerability** do repositório ([política da organização](https://github.com/plantao365/.github/blob/main/SECURITY.md)).

## Ambiente local

Veja o [README](README.md). Nunca commite `.env` ou credenciais.
