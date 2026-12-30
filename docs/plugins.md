# Plugins

Guia do autor de plugins do Plantão365: como criar, o que o kernel oferece e como o contrato evolui. A decisão de arquitetura está na [ADR 0001](adr/0001-microkernel-plugins.md). O plugin de referência fica em repositório próprio: [emergency-contacts-plugin](https://github.com/plantao365/emergency-contacts-plugin).

## Quando é plugin

Funcionalidade opcional ou de um cliente específico vai como plugin, não no core. O core fica com o que toda instalação usa: escala, trocas, saldo, férias, feriados, equipes e auditoria. Se a funcionalidade precisa de um ponto de extensão que não existe, o ponto entra no kernel e a funcionalidade vira plugin.

## Ciclo do autor

```sh
npx plantao-plugin create meu-plugin                  # projeto novo
npx plantao-plugin build                              # server (esbuild), web (Vite + MF) e lint de estilo
npx plantao-plugin pack                               # meu-plugin-<versão>.p365
npx plantao-plugin install meu-plugin-0.1.0.p365 --url https://plantao.exemplo --token "$PLANTAO365_PLUGIN_TOKEN" --accept-risk
```

O `install` mostra a revisão só na tela; pela CLI, `--grant-all` autoriza todos os acessos ao core que o pacote pede em `requires` (sem ele, nenhum é autorizado).

Depois do install, um gestor habilita e configura em **Configuração › Plugins** (`/plugins`). Detalhes da CLI, do projeto e das variáveis do servidor no [README do plugin-sdk](../packages/plugin-sdk/README.md).

Plugins não moram neste repositório: cada um tem o seu e é instalado como pacote. No core, `apps/api/src/plugins/scaffold-plugin.test.ts` testa o caminho do autor sobre o projeto que a CLI gera (create → build → pack → install por token → enable → rota, migração e front) contra o Postgres do CI. O navegador fica com o job `e2e`, a regressão visual do plugin de referência (ver [CONTRIBUTING](../CONTRIBUTING.md#e2e-de-navegador-playwright)).

O `plugin-sdk` e o `web-sdk` são publicados no GitHub Packages a cada release (a instalação pede um token com `read:packages` no `.npmrc`).

## Instalação

Nesta versão a instalação é só manual: pela CLI ou em **Instalar de arquivo**, com o pacote `.p365`. Na tela, o arquivo passa antes por uma **revisão** (`POST /api/plugins/inspect`, que não grava nada): compatibilidade com a versão do app e do kernel, os acessos ao core que o plugin pede (cada um é marcado ou não pelo administrador) e as permissões que ele oferece aos papéis. Pacote incompatível não instala (422 `incompatible_app` / `incompatible_kernel`). **Não há assinatura nem chave de publicador**: a única barreira é o aceite do risco, exigido na tela (diálogo de confirmação), na CLI (`--accept-risk`) e na API (`acceptRisk: true`). A tela tem a opção **Habilitar após instalar** (sem ela, um plugin novo fica só instalado até ser habilitado). Qualquer gestor instala, habilita, configura e remove; todo gestor, portanto, consegue executar código no servidor. Assinatura, chaves confiáveis e restrição de papel serão tratadas no milestone "Marketplace de plugins" ([#88](https://github.com/plantao365/app/issues/88)).

## Loja (desligada até a v3)

O código da loja existe, mas está desligado ([#73](https://github.com/plantao365/app/issues/73)): sem aba na tela, e o catálogo da API responde `store_disabled` mesmo com `PLUGIN_CATALOG_URL` preenchida. Para religar, mude `PLUGIN_STORE_ENABLED` em `apps/api/src/plugins/store.ts` e em `apps/web/src/plugins-admin/paths.ts`, e devolva a variável aos arquivos de deploy. Antes disso, reponha a verificação de assinatura no install: hoje o kernel a ignora.

A loja é um `catalog.json` estático com os pacotes ao lado, servido por CDN sobre um bucket privado; a infraestrutura fica fora deste repositório. A URL da loja oficial é uma constante em `apps/api/src/plugins/store.ts`; `PLUGIN_CATALOG_URL` troca o endereço (`off` desliga). A API só baixa pacotes da mesma origem do índice, sem seguir redirect, e confere sha256, plugin e versão.

## Pontos de extensão

### Servidor (`definePlugin({ setup(ctx) })`)

| `ctx`                                                                                  | Uso                                                                                                                                             |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `router`                                                                               | Rotas em `/api/extensions/<id>/...`, já com sessão, CSRF e equipe ativa (`c.get('user')`, `c.get('teamId')`).                                   |
| `auth.requireAuth()` / `auth.requirePermission(...)`                                   | Permissão declarada no manifesto (`<id>.recurso:ação`); 401 sem sessão, 403 sem ela. Sem `plugin:use` (ex.: convidado), só lê `guestReadPaths`. |
| `db`, `withSchema(fn)`                                                                 | SQL (`postgres.js`). `withSchema` abre transação com `search_path` no schema `plugin_<id>`.                                                     |
| migrações (`migrations/NNNN_nome.up.sql` / `.down.sql`)                                | Rodam no schema do plugin ao ativar, uma vez entre réplicas (advisory lock). Nunca edite migração publicada.                                    |
| `audit(tx, entry)`                                                                     | Grava no `audit_log`; a ação ganha o prefixo `<id>.`. Toda mutação feita por gestor audita na mesma transação.                                  |
| `events.publish` / `events.subscribe`                                                  | Outbox de eventos do core. Assine eventos do core (ex.: `team.member_added`) ou de outros plugins; erro no handler = nova tentativa.            |
| `enqueueEmail(tx, email)`                                                              | E-mail na outbox do core com o layout base. O plugin manda texto (parágrafos, linhas, ação); nunca HTML próprio.                                |
| `jobs.register({ name, intervalMs, run })`                                             | Job periódico (mínimo 1 s); parado no disable/upgrade.                                                                                          |
| `hooks.rotation.prepare` / `hooks.swaps.beforeAction` / `hooks.schedules.beforeDelete` | Ajustes na geração da escala, veto de ações de troca e veto da exclusão de escala (422 `schedule_delete_blocked`).                              |
| `scheduleImpact.run(tx, trigger)`                                                      | Regra core: mutação que pode invalidar plantão publicado passa por aqui, na transação.                                                          |
| `settings`                                                                             | Configuração salva pela master key, validada contra o `settingsSchema` do manifesto.                                                            |

### Front (`definePluginWeb({ routes, nav, slots })`)

- **Rotas**: em `/ext/<id>/<path>`, com a permissão da rota (`permission`; padrão `plugin:use`).
- **Menu**: `nav` com grupo (`schedule`, `admin` ou uma seção que o plugin declara em `navGroups`, ver abaixo), permissão (`permission`) e ícone como dados `d` de paths SVG 24x24 em traço.
- **Slots**: `home` (kernel `1.2.0`), `schedule.toolbar`, `my-schedule.aside` e `profile.sections`. O host dá a moldura e o isolamento de erro. O conteúdo de `home` aparece abaixo da marca do app na tela inicial, para todos os papéis (use `<Can>` para restringir).
- **Componentes e serviços**: só do `web-sdk` (`PluginPage`, `PageHeader`, `FilterBar`, `ui-table`, `FormPage`/`FormSection`/`FormActions`, `ConfirmDialog`, `EmptyState`, `Pagination`, `api`, `toast`, `usePermissions`/`<Can>`, `useActiveTeam`). Siga o padrão de telas do [CLAUDE.md](../CLAUDE.md) e o [checklist visual](../packages/web-sdk/README.md#checklist-visual-do-plugin).
- **Datas**: sempre `dd/MM/yyyy` (com hora, `dd/MM/yyyy HH:mm`), via `formatDate`, `formatDateTime` e `formatDateRange` do `web-sdk`. Não use `toLocale*String`, `Intl.DateTimeFormat` nem `split('-').reverse()`.
- **CSS**: todo seletor sob `.plg-<id>` (o host aplica essa classe), só tokens semânticos. A CLI reprova no build e o kernel reprova no install o que fugir disso.

### Manifesto (`plantao365.plugin.json`)

`id`, `name`, `version` (semver), `description`, `kernelApi`, `plantao365`, `requires`, `guestReadPaths`, `navGroups`, `settingsSchema`, `permissions`, `mcpTools`, `mcpWriteTools`. A CLI acrescenta `server`, `web` e `styleCheck` no build.

#### Seções de menu (`navGroups`, kernel 2.1.0)

O plugin pode criar uma seção no menu lateral, ou entrar numa que outro plugin já criou, declarando-a no manifesto:

```json
"navGroups": [{ "id": "integrations", "label": "Integrações" }]
```

E apontando os itens de `nav` para ela: `{ label: 'Splunk', group: 'integrations' }`.

- `id` em kebab-case (2 a 30 caracteres); `label` de até 40 caracteres; até 5 seções por plugin.
- As seções do app (`schedule`, `admin`, `settings`) não se declaram, só se referenciam.
- Dois plugins com o mesmo `id` compartilham a seção; vale o rótulo da primeira declaração.
- A ordem do menu é Plantão, Gestão, as seções dos plugins (na ordem declarada) e Configuração. Seção sem nenhum item visível ao usuário some, como as do app.
- Item cujo `group` ninguém declarou cai em Gestão (`admin`), para não sumir do menu. Quem usa `navGroups` deve pedir `kernelApi` `^2.1.0`: num kernel mais antigo o campo é ignorado.

## Permissões

O plugin declara o que oferece ao cadastro de papéis no manifesto:

```json
"permissions": [
  { "resource": "contact", "action": "view", "label": "Ver contatos", "description": "Ver os contatos de emergência." }
]
```

- O kernel prefixa com o id do plugin: a chave é `emergency-contacts.contact:view`. `resource` e `action` em kebab-case; sem repetir o par.
- **Declarar não concede acesso.** Só o Admin recebe automaticamente; o administrador atribui o resto nos papéis.
- Servidor: `ctx.auth.requirePermission('<id>.contact:view')` protege a rota (lista = basta uma). Só vale permissão declarada pelo próprio plugin: outra chave lança no `setup` e o plugin fica `failed`. `c.get('user').permissions` traz as permissões efetivas na equipe ativa (para decisões dentro do handler).
- Front: `permission` em `PluginRoute`/`PluginNavItem`, `can(...)` de `usePermissions()` e `<Can permission="...">` para botões.
- Ciclo de vida: instalar/atualizar sincroniza o catálogo (o que a versão tirou sai dos papéis); desabilitar inativa; desinstalar mantém os vínculos para a reinstalação e `?purge=true` os apaga. Detalhes em [permissions.md](permissions.md#permissões-de-plugins).

## Compatibilidade com a versão do app

`plantao365` (opcional) é a faixa de versões do build do Plantão365 com a qual o plugin funciona, comparada no install com a versão de `apps/api/package.json` (a do release):

```json
"plantao365": ">=1.33.0 <2.0.0"
```

- Comparadores `>=`, `>`, `<=`, `<`, `=` e `^`, separados por espaço (todos valem). Sufixo de pré-lançamento (`-rc.1`) é ignorado: `1.33.0-rc.2` vale como `1.33.0`.
- Fora da faixa, o install responde 422 `incompatible_app`. Sem o campo, só `kernelApi` é checado.
- É independente de `kernelApi` (contrato do kernel): os dois precisam passar.

## Acesso a recursos do core

Plugin que precisa consultar dados do core declara em `requires` o que quer; o administrador revisa e autoriza cada acesso na instalação.

```json
"requires": [
  { "scope": "schedule:read", "reason": "Mostrar quem está de plantão." }
]
```

| `scope`            | Libera em `ctx.core`                                                                                                                                                                                                                                                                    |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schedule:read`    | `schedule.listShifts({ teamId, from, to, userId? })`: plantões publicados (366 dias)                                                                                                                                                                                                    |
| `schedule:import`  | `ctx.core.scheduleImport.analyze(input)` e `.commit(tx, input)`: criar escalas a partir de linhas lidas pelo plugin, com datas passadas opcionalmente sem eventos; confere `schedule:create`/`schedule:publish` de quem importa                                                         |
| `members:read`     | `members.list(teamId)`: id, nome, ativo, participa da escala, convite e `joinedAt` (sem e-mail); `members.listOnRotation(teamId, date)`: quem está no rodízio em `date` pela regra do core (ativo, convite aceito ou pendente se a equipe considera pendentes, participa, já ingressou) |
| `members:email`    | Com `members:read`, acrescenta `email` aos membros devolvidos. Sem `members:read` não libera nada                                                                                                                                                                                       |
| `members:identity` | Com `members:read`, libera `members.listIdentities(teamId)`: `{ id, email, badgeNumber }` só dos membros de `members.list` com convite aceito (sem o usuário master), ordenados por nome. Dado pessoal: a revisão avisa o administrador. `members:read` e `members:email` não mudam     |
| `teams:read`       | `teams.get(teamId)`: `{ id, name }` da equipe, ou `null` se não existir                                                                                                                                                                                                                 |
| `crypto:encrypt`   |                                                                                                                                                                                                                                                                                         | Libera `ctx.crypto.encrypt`: cifrar segredos do plugin com a chave do servidor (`ENCRYPTION_KEY`) |
| `crypto:decrypt`   | Libera `ctx.crypto.decrypt`: decifrar os segredos que o plugin gravou                                                                                                                                                                                                                   |
| `email:transport`  | `ctx.core.email.registerTransport(...)`: entregar todos os e-mails do app no lugar do SMTP                                                                                                                                                                                              |

- `reason` é obrigatório e aparece na revisão. Escopo desconhecido ou repetido reprova o pacote.
- **Sem autorização o recurso não existe no `ctx.core`** (`ctx.core.schedule` é `undefined`); `ctx.core.granted` lista o que foi concedido. Trate a ausência no `setup`.
- Autorizações ficam em `plugin_core_grants`. Atualizar sem lista mantém o já autorizado que a nova versão ainda pede e revoga o que ela deixou de pedir; reinstalar pela tela (com nova revisão) troca as escolhas. Acesso novo de uma atualização começa negado: autorize na revisão ou depois, na tela do plugin (**Autorizar**, `POST /api/plugins/:id/grants`, permissão `plugin:install`), que reinicia o plugin habilitado. Um plugin **Com falha** volta a habilitado se quem autorizou também tem `plugin:enable`. A loja mostra a mesma revisão antes de instalar ou atualizar. Desinstalar apaga.
- A tela **Plugins** mostra, por plugin, os acessos pedidos e a decisão; **Permissões** lista cada acesso com os plugins que o usam (`GET /api/plugins/core-access`).
- Acesso novo = novo escopo em `CORE_SCOPES` (plugin-sdk) e em `CORE_ACCESS` (`apps/api/src/plugins/core-access.ts`), com o recurso em `createCoreContext`. Adicionar escopo é mudança de minor no contrato.
- Isto limita o que o `ctx.core` entrega; o plugin ainda roda no processo da API e enxerga `ctx.db`. O isolamento real fica no milestone do marketplace.

## Transporte de e-mail (`ctx.core.email`, kernel 2.10.0)

O core não se amarra a um provedor de e-mail: SMTP é o padrão, e um plugin com o acesso `email:transport` o substitui (ex.: API do Amazon SES). A outbox, o layout e as tentativas continuam no core.

```ts
ctx.core.email?.registerTransport({
  async send({ to, from, subject, html, text, attachments }) {
    // entregue no provedor; lance erro para o core tentar de novo
  },
});
```

- Um transporte ativo por vez: o segundo plugin que registrar fica `failed`.
- Plugin habilitado que falhar (ou não registrar o transporte) deixa os e-mails pendentes, sem cair no SMTP. Desabilitar ou remover o plugin devolve a entrega ao SMTP.
- `from` é o `SMTP_FROM` da instalação, quando definido.

## Criptografia de segredos (`ctx.crypto`)

Credenciais e tokens que o plugin precisa guardar no banco passam por `ctx.crypto`, nunca por chave própria. Cifrar e decifrar são acessos ao core: o plugin declara `crypto:encrypt` e/ou `crypto:decrypt` em `requires` e o administrador autoriza na instalação; sem a autorização, `encrypt`/`decrypt` lançam `crypto_not_granted` (`mask`, `versionOf`, `available` e `currentVersion` não exigem). A chave é a env `ENCRYPTION_KEY` do servidor (`"<versão>:<base64 de 32 bytes>[,...]"`; gere com `echo "1:$(openssl rand -base64 32)"`).

```ts
if (!ctx.crypto.available) ctx.logger.warn({}, 'ENCRYPTION_KEY ausente: integração desabilitada');
const blob = ctx.crypto.encrypt(apiKey, [teamId, 'api_key']); // grave o blob na coluna
const plain = ctx.crypto.decrypt(blob, [teamId, 'api_key']); // mesmo contexto, senão lança
```

- AES-256-GCM com envelope: cada valor tem uma chave de dados aleatória, cifrada pela chave mestra. O `context` entra na AAD: copiar o blob para outra linha ou campo falha ao decifrar. Partes não vazias e sem `|`; inclua o dono (equipe) e o campo.
- Rotação: acrescente uma versão nova (`1:...,2:...`). A maior cifra, as demais só decifram; `versionOf(blob)` diz o que ainda usa a versão antiga para re-cifrar.
- Sem `ENCRYPTION_KEY`, `available` é `false` e `encrypt`/`decrypt` lançam `encryption_unavailable`: trate no `setup` e responda 503 nas rotas que dependem.
- Perder a chave perde os segredos cifrados; guarde-a fora do banco e do repositório.
- O mesmo formato vale para uso no core (`apps/api/src/crypto`).

## Migração do SDK (1.x para 2.0)

O kernel 2.0.0 troca papel por permissão. Plugin com `kernelApi` `^1.x` é recusado no install; para migrar:

1. **Manifesto**: suba `kernelApi` para `^2.0.0` e declare as permissões que o plugin oferece (`permissions`, ver acima). Suba também a `version`.
2. **Servidor**: troque `requireRole` por `requirePermission` com a chave completa. `PluginUser.role` não existe mais; decida por `c.get('user').permissions`.
3. **Front**: `role` em `PluginRoute`/`PluginNavItem` vira `permission`; `useRole` vira `usePermissions().can(...)` ou `<Can>`. Sem `permission`, o padrão é `plugin:use` (quem usa plugins em geral).
4. **Convidado**: `guestReadPaths` continua liberando leitura (GET/HEAD) a quem não tem `plugin:use`, mas a rota ainda exige a permissão do plugin, que o Admin precisa conceder ao papel Convidado.
5. **Atualize os SDKs** (`@plantao365/plugin-sdk` e `@plantao365/web-sdk` em `^2`), rode `npx plantao-plugin build`, `pack` e `install`.

Antes e depois:

```ts
// 1.x
router.get('/contacts', auth.requireRole('member'), handler);
if (c.get('user')!.role === 'manager') {
  /* ... */
}

// 2.0
router.get('/contacts', auth.requirePermission('meu-plugin.contact:view'), handler);
if (c.get('user')!.permissions.includes('meu-plugin.contact:edit')) {
  /* ... */
}
```

```tsx
// 1.x
{ path: 'new', component: ContactForm, role: 'manager' }
const role = useRole();

// 2.0
{ path: 'new', component: ContactForm, permission: 'meu-plugin.contact:create' }
const { can } = usePermissions();
```

Depois de atualizar o plugin, o Admin concede as permissões novas aos papéis em **Configuração > Papéis**: declarar não concede acesso (só o Admin recebe sozinho). Para manter o comportamento do plugin 1.x, marque nos papéis Gestor e Membro o que antes era de gestor e de membro. Guia completo na [wiki](https://github.com/plantao365/app/wiki/Plugins-Migracao-do-SDK).

## Versionamento do contrato (`KERNEL_API_VERSION`)

O contrato do kernel tem versão própria, `KERNEL_API_VERSION` em `apps/api/src/plugins/types.ts` (hoje `2.13.1`), independente da versão do app. O plugin declara a faixa aceita em `kernelApi`, sempre no formato `^MAJOR.MINOR.PATCH`.

- O kernel instala o plugin se o **major** for o mesmo e o kernel for **igual ou mais novo** que o pedido. Exemplo: kernel `1.1.0` aceita `^1.0.0` e `^1.1.0`, recusa `^1.2.0` e `^2.0.0`.
- **Patch**: correção sem mudar o contrato.
- **Minor**: só adição compatível (novo campo em `ctx`, novo slot, novo evento, campo opcional no manifesto). Plugin antigo continua funcionando.
- **Major**: qualquer quebra (remover ou mudar assinatura em `ctx`, mudar payload de evento do core, tornar obrigatório um campo do manifesto, mudar o formato do pacote). Plugins precisam de nova versão; anote no CHANGELOG do app.
- **2.0.0**: `requireRole`/`PluginRole`/`PluginUser.role` saem; entram `permissions` no manifesto, `ctx.auth.requirePermission` e `PluginUser.permissions`; no front, `permission` substitui `role` e `usePermissions`/`<Can>` substituem `useRole`. Plugin `^1.x` é recusado no install com mensagem pedindo versão nova.
- **2.1.0**: `navGroups` no manifesto (seções de menu declaradas por plugins) e `PluginNavItem.group` aceita o `id` delas; `GET /api/plugins/manifest` devolve `navGroups` de cada plugin. Compatível: plugin `^2.0.0` continua funcionando.
- **2.2.0**: novos eventos do core `unavailability.changed` (férias, folga, outros e férias coletivas: criada, alterada com `previous`, removida), `work_hours.changed` (jornada da equipe) e `shift_exception.changed` (exceção de horário por data). Cifrar/decifrar exigem os acessos `crypto:encrypt`/`crypto:decrypt` em `requires`. Compatível: plugin `^2.0.0` continua funcionando; quem assina os novos eventos deve pedir `kernelApi` `^2.2.0`.
- **2.3.0**: exclusão de escala (rascunho ou publicada, permissão `schedule:delete`, confirmação obrigatória). Novo evento do core `schedule.deleted` (`{ schedule, shifts, wasPublished, actorId, teamId }`; `shifts` só vem quando estava publicada) e novo hook `ctx.hooks.schedules.beforeDelete` para vetar. Cifrar/decifrar exigem os acessos `crypto:encrypt`/`crypto:decrypt` em `requires`. Compatível: plugin `^2.0.0` continua funcionando; quem usa o hook ou o evento deve pedir `kernelApi` `^2.3.0`.
- **2.4.0**: o payload de `schedule.deleted` ganha `teamId` (a equipe da escala; a escala já foi apagada quando o evento chega e `schedule` não a traz). Compatível: só campo novo; quem precisa de `teamId` deve pedir `kernelApi` `^2.4.0`.
- **2.5.0**: novo evento do core `schedule.changed` (`{ scheduleId, teamId, cause, shiftIds, actorId }`, `cause` = `shift_edit` | `swap` | `holiday_recalc`), publicado quando os plantões de uma escala **publicada** mudam. `schedule.published` passa a trazer `teamId`. Plugins de escala (ex.: Splunk On-Call) devem assinar só `schedule.published`, `schedule.changed` e `schedule.deleted`: férias, exceções e feriados são tratados pelo core (críticas e `schedule.impact`) e só chegam ao plugin quando mudam a escala. Cifrar/decifrar exigem os acessos `crypto:encrypt`/`crypto:decrypt` em `requires`. Compatível: plugin `^2.0.0` continua funcionando; quem usa o evento deve pedir `kernelApi` `^2.5.0`.
- **2.6.0**: novo `ctx.crypto` (`encrypt`, `decrypt`, `versionOf`, `mask`, `available`, `currentVersion`): criptografia de segredos em repouso do core (AES-256-GCM, envelope DEK/KEK) com a chave da env `ENCRYPTION_KEY` do servidor. Plugins não têm mais chave própria. Compatível: plugin `^2.0.0` continua funcionando; quem usa `ctx.crypto` deve pedir `kernelApi` `^2.6.0`.
- **2.7.0**: `ctx.crypto.encrypt`/`decrypt` passam a exigir os acessos `crypto:encrypt`/`crypto:decrypt` em `requires` (autorizados pelo administrador na instalação); sem eles lançam `crypto_not_granted`. Plugin que usa `encrypt`/`decrypt` deve declará-los e pedir `kernelApi` `^2.7.0`.
- **2.8.0**: novo acesso `members:identity` e `ctx.core.members.listIdentities(teamId)` (`{ id, email, badgeNumber }`), para integrações que identificam o membro em sistema externo (ex.: ponto/HCM) sem ler tabelas do core. Exige também `members:read`. Compatível: plugin `^2.0.0` continua funcionando; quem usa deve pedir `kernelApi` `^2.8.0`.
- **2.9.0**: novo acesso `teams:read` e `ctx.core.teams.get(teamId)` (`{ id, name }`), para plugins que citam a equipe em e-mails e integrações sem ler a tabela `teams`. Compatível: plugin `^2.0.0` continua funcionando; quem usa deve pedir `kernelApi` `^2.9.0`.
- **2.12.0**: `mcpWriteTools` no manifesto: rotas de alteração do plugin oferecidas a assistentes de IA, desligadas até o administrador ligar. Compatível: apps anteriores ignoram a chave inteira, então não é preciso subir o `kernelApi`.
- **2.13.0**: novo acesso `schedule:import` (`ctx.core.scheduleImport`). Segmento passado sem eventos não publica `schedule.generated`/`schedule.published`; plugin que reconcilia periodicamente ainda enxerga a escala publicada. Compatível: quem usa o acesso deve pedir `kernelApi` `^2.13.0`.
- **2.13.1**: `members.listIdentities` passa a devolver só vínculos com convite aceito (pendentes e recusados ficam de fora); `members.list` não muda. Assinatura igual: plugin `^2.0.0` continua funcionando, mas não deve supor identidade para todo membro de `list`. Quem depende do filtro deve pedir `kernelApi` `^2.13.1`.
- Mudou o contrato? Atualize `KERNEL_API_VERSION`, o comentário de versão em `packages/plugin-sdk/src/index.ts`, o `kernelApi` do template da CLI e o do plugin de referência, juntos.

Eventos do core que plugins assinam (`team.member_added` etc.) fazem parte do contrato: o payload só ganha campos em minor.

## Ferramentas MCP (`mcpTools`, kernel 2.11.0)

Rotas de leitura do plugin podem ser oferecidas a assistentes de IA pelo servidor MCP
([ADR 0002](adr/0002-mcp-server.md)). É só declaração no manifesto:

```json
"mcpTools": [
  {
    "name": "list_contacts",
    "description": "Contatos de emergência da equipe.",
    "path": "/contacts",
    "permission": { "resource": "contact", "action": "view" },
    "sharesContactData": true
  }
]
```

- O nome publicado é `<id>_<name>`; `path` é uma rota `GET` do plugin e cada `:param` vira argumento.
- **Rota `GET` não pode gravar.** O kernel garante só o método: um `GET` com efeito colateral seria
  chamado sem confirmação e por quem liberou apenas consulta.
- `permission` precisa estar em `permissions`; a rota continua fazendo a própria checagem.
- E-mail e telefone são removidos da resposta, salvo com `sharesContactData: true`, mostrado ao
  administrador na revisão. Matrícula e foto nunca saem.
- Não exige subir o `kernelApi`: versões anteriores do app ignoram o campo.
- Na revisão (instalação e atualização) e em **Plugins → Editar**, o administrador liga ou desliga o
  MCP do plugin e cada ferramenta (ligados por padrão), sem desabilitar o plugin. Ferramenta nova
  numa atualização vem desmarcada na tela; pela CLI entra ligada. A mudança vale na requisição
  seguinte e fica na auditoria.

### Ferramentas de alteração (`mcpWriteTools`, kernel 2.12.0)

Rotas que gravam vão em uma chave própria. Exigem alterações via MCP permitidas na instalação (Configurações > Parâmetros) e que a pessoa
tenha liberado alterações ao conectar o assistente.

```json
"mcpWriteTools": [
  {
    "name": "create_contact",
    "description": "Cadastra um contato de emergência.",
    "method": "POST",
    "path": "/contacts",
    "permission": { "resource": "contact", "action": "create" },
    "input": [
      { "name": "name", "type": "string", "required": true, "description": "Nome" },
      { "name": "phone", "type": "string", "required": true, "description": "Telefone" }
    ]
  }
]
```

- `method` é `POST`, `PUT`, `PATCH` ou `DELETE`. `input` aceita `string`, `integer`, `boolean` e
  `date` (`AAAA-MM-DD`) e vai no corpo, em JSON. Cada `:param` do `path` vira argumento obrigatório.
- O nome não pode se repetir entre `mcpTools` e `mcpWriteTools`. `confirm`, `confirmImpact` e
  `teamId` são reservados: o servidor MCP os acrescenta a toda ferramenta de alteração.
- Sem `confirm: true` a rota nem é chamada. Rota que usa `ctx.scheduleImpact.run` funciona sem nada
  a mais: o aviso chega ao assistente, que repete com `confirmImpact` (`?confirmImpact=true`).
- Quem preenche `confirm` é a IA: a rota continua validando tudo e registrando a auditoria.
- Em `PUT` que substitui o registro inteiro, marque todos os campos como `required` e ofereça a
  leitura do registro em `mcpTools`; senão, o campo que o assistente omitir é apagado.
- E-mail e telefone são sempre removidos da resposta.
- **Nascem desligadas** na instalação, na atualização e pela CLI. O administrador liga cada uma na
  revisão ou em **Plugins → Editar**. A que já estava ligada continua ligada na atualização.
