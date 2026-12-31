# Papéis e permissões

Papel é um agrupamento de permissões; permissão é `recurso:ação`. O catálogo vem do código
(`apps/api/src/permissions/catalog.ts`) e é sincronizado no banco quando a API sobe — ninguém
cadastra permissão à mão. A API decide por permissão, nunca pelo nome do papel, e nega por
padrão.

## Papéis iniciais

| Papel     | Tipo    | Regra                                                                                   |
| --------- | ------- | --------------------------------------------------------------------------------------- |
| Admin     | sistema | Todas as permissões, inclusive de plugins. Calculado, sem linhas em `role_permissions`. |
| Convidado | sistema | Mínimo, somente leitura. Vale para quem não tem papel.                                  |
| Gestor    | comum   | Reproduz o acesso do gestor anterior ao RBAC.                                           |
| Membro    | comum   | Reproduz o acesso do membro anterior ao RBAC.                                           |

O papel é por equipe (`team_members.role_id`), com um papel global opcional no usuário
(`users.role_id`) para o Admin e para quem não tem equipe. Um papel por vínculo. Quem sai da
última equipe (ou tem a última equipe excluída) fica sem vínculo e recebe o papel global
**Convidado**, não mais Membro: sem equipe não deve manter leitura nem contatos entre equipes
(auditoria de segurança [#216](https://github.com/plantao365/app/issues/216)).

## Concessões padrão

Os padrões abaixo valem quando a permissão aparece pela primeira vez no banco. Depois disso a
sincronização só atualiza os textos e preserva o que cada papel tiver. Permissão removida do
código fica inativa. Permissão de plugin não tem concessão padrão: só o Admin a recebe (ver
[Permissões de plugins](#permissões-de-plugins)).

## Matriz do core

"own" são os registros do próprio usuário; "team", os de qualquer pessoa da equipe.

| Permissão                       | Descrição                                                  | Admin | Gestor | Membro | Convidado |
| ------------------------------- | ---------------------------------------------------------- | :---: | :----: | :----: | :-------: |
| `schedule:view`                 | Ver o calendário e as escalas publicadas.                  |   ✔   |   ✔    |   ✔    |     ✔     |
| `schedule:view-own`             | Ver a lista dos próprios plantões.                         |   ✔   |   ✔    |   ✔    |     —     |
| `schedule:view-draft`           | Ver escalas em rascunho e os conflitos das escalas.        |   ✔   |   ✔    |   —    |     —     |
| `schedule:create`               | Gerar uma nova escala.                                     |   ✔   |   ✔    |   —    |     —     |
| `schedule:edit`                 | Alterar os plantões de uma escala.                         |   ✔   |   ✔    |   —    |     —     |
| `schedule:publish`              | Publicar uma escala em rascunho.                           |   ✔   |   ✔    |   —    |     —     |
| `schedule:delete`               | Excluir uma escala.                                        |   ✔   |   ✔    |   —    |     —     |
| `work-hours:view`               | Ver os horários dos turnos e a jornada.                    |   ✔   |   ✔    |   ✔    |     ✔     |
| `work-hours:view-weekday-times` | Ver os horários específicos por dia da semana.             |   ✔   |   ✔    |   ✔    |     —     |
| `work-hours:edit`               | Alterar turnos, jornada e horários por dia da semana.      |   ✔   |   ✔    |   —    |     —     |
| `shift-exception:view`          | Ver as exceções de horário por data.                       |   ✔   |   ✔    |   ✔    |     —     |
| `shift-exception:edit`          | Criar e alterar exceções de horário.                       |   ✔   |   ✔    |   —    |     —     |
| `shift-exception:delete`        | Excluir exceções de horário.                               |   ✔   |   ✔    |   —    |     —     |
| `swap:view-own`                 | Ver trocas feitas ou recebidas.                            |   ✔   |   ✔    |   ✔    |     —     |
| `swap:view-team`                | Ver todas as trocas da equipe.                             |   ✔   |   ✔    |   —    |     —     |
| `swap:create`                   | Pedir troca ou cessão de um plantão próprio.               |   ✔   |   ✔    |   ✔    |     —     |
| `swap:respond`                  | Aceitar ou recusar uma troca recebida.                     |   ✔   |   ✔    |   ✔    |     —     |
| `swap:cancel`                   | Cancelar uma solicitação própria.                          |   ✔   |   ✔    |   ✔    |     —     |
| `swap:approve`                  | Aprovar ou rejeitar trocas da equipe.                      |   ✔   |   ✔    |   —    |     —     |
| `balance:view-own`              | Ver o próprio saldo de horas.                              |   ✔   |   ✔    |   ✔    |     —     |
| `balance:view-team`             | Ver o saldo e os ajustes dos membros.                      |   ✔   |   ✔    |   —    |     —     |
| `balance-adjustment:create`     | Lançar ajuste no saldo de um membro.                       |   ✔   |   ✔    |   —    |     —     |
| `balance-adjustment:delete`     | Excluir um ajuste de saldo.                                |   ✔   |   ✔    |   —    |     —     |
| `team:view`                     | Ver as equipes a que tem acesso.                           |   ✔   |   ✔    |   ✔    |     ✔     |
| `team:create`                   | Criar uma equipe.                                          |   ✔   |   ✔    |   —    |     —     |
| `team:edit`                     | Alterar os dados de uma equipe.                            |   ✔   |   ✔    |   —    |     —     |
| `team:delete`                   | Excluir uma equipe sem escalas.                            |   ✔   |   ✔    |   —    |     —     |
| `team-member:view`              | Ver os vínculos e o cartão dos membros da equipe.          |   ✔   |   ✔    |   —    |     —     |
| `team-member:edit`              | Vincular pessoas à equipe e alterar papel e rodízio.       |   ✔   |   ✔    |   —    |     —     |
| `team-member:delete`            | Remover pessoas da equipe.                                 |   ✔   |   ✔    |   —    |     —     |
| `member:view`                   | Listar as pessoas cadastradas e seus plantões futuros.     |   ✔   |   ✔    |   —    |     —     |
| `member:create`                 | Cadastrar e convidar uma pessoa.                           |   ✔   |   ✔    |   —    |     —     |
| `member:edit`                   | Alterar nome, ativar e desativar uma pessoa.               |   ✔   |   ✔    |   —    |     —     |
| `member:view-colleagues`        | Listar os colegas do rodízio da equipe.                    |   ✔   |   ✔    |   ✔    |     —     |
| `member:view-contact`           | Ver e-mail, telefone e crachá de outra pessoa.             |   ✔   |   ✔    |   ✔    |     —     |
| `profile:edit`                  | Alterar o próprio telefone, crachá e lembretes.            |   ✔   |   ✔    |   ✔    |     —     |
| `holiday:view`                  | Ver os feriados.                                           |   ✔   |   ✔    |   ✔    |     ✔     |
| `holiday:create`                | Cadastrar um feriado.                                      |   ✔   |   —    |   —    |     —     |
| `holiday:edit`                  | Alterar um feriado.                                        |   ✔   |   —    |   —    |     —     |
| `holiday:delete`                | Excluir um feriado.                                        |   ✔   |   —    |   —    |     —     |
| `holiday:recalculate`           | Recalcular os plantões publicados afetados por feriados.   |   ✔   |   —    |   —    |     —     |
| `unavailability:view-own`       | Ver as próprias férias e exceções e as férias coletivas.   |   ✔   |   ✔    |   ✔    |     —     |
| `unavailability:view-team`      | Ver as férias e exceções de todos os membros.              |   ✔   |   ✔    |   —    |     —     |
| `unavailability:create-own`     | Cadastrar férias e exceções para si.                       |   ✔   |   ✔    |   ✔    |     —     |
| `unavailability:create-team`    | Cadastrar férias e exceções para outros membros.           |   ✔   |   ✔    |   —    |     —     |
| `unavailability:edit-own`       | Alterar as próprias férias e exceções.                     |   ✔   |   ✔    |   ✔    |     —     |
| `unavailability:edit-team`      | Alterar férias e exceções de outros membros.               |   ✔   |   ✔    |   —    |     —     |
| `unavailability:delete-own`     | Excluir as próprias férias e exceções.                     |   ✔   |   ✔    |   ✔    |     —     |
| `unavailability:delete-team`    | Excluir férias e exceções de outros membros.               |   ✔   |   ✔    |   —    |     —     |
| `collective-vacation:create`    | Cadastrar férias coletivas da equipe.                      |   ✔   |   ✔    |   —    |     —     |
| `collective-vacation:edit`      | Alterar férias coletivas.                                  |   ✔   |   ✔    |   —    |     —     |
| `collective-vacation:delete`    | Excluir férias coletivas.                                  |   ✔   |   ✔    |   —    |     —     |
| `preference:view-own`           | Ver as próprias preferências.                              |   ✔   |   ✔    |   ✔    |     —     |
| `preference:edit-own`           | Alterar as próprias preferências.                          |   ✔   |   ✔    |   ✔    |     —     |
| `preference:view-team`          | Ver as preferências de outras pessoas.                     |   ✔   |   ✔    |   —    |     —     |
| `audit:view`                    | Consultar o registro de auditoria.                         |   ✔   |   —    |   —    |     —     |
| `audit:manage`                  | Alterar a retenção do histórico de auditoria da instância. |   ✔   |   —    |   —    |     —     |
| `parameter:view`                | Ver os parâmetros da equipe usados na geração da escala.   |   ✔   |   ✔    |   —    |     —     |
| `parameter:edit`                | Alterar os parâmetros da equipe usados na geração.         |   ✔   |   ✔    |   —    |     —     |
| `mcp:edit`                      | Ligar o servidor MCP e as alterações por assistentes.      |   ✔   |   —    |   —    |     —     |
| `plugin:use`                    | Usar as telas e rotas dos plugins ativos.                  |   ✔   |   ✔    |   ✔    |     —     |
| `plugin:view`                   | Ver os plugins instalados e a loja.                        |   ✔   |   ✔    |   —    |     —     |
| `plugin:install`                | Instalar e atualizar plugins.                              |   ✔   |   —    |   —    |     —     |
| `plugin:enable`                 | Habilitar e desabilitar plugins.                           |   ✔   |   —    |   —    |     —     |
| `plugin:edit`                   | Alterar a configuração de um plugin.                       |   ✔   |   —    |   —    |     —     |
| `plugin:delete`                 | Desinstalar um plugin.                                     |   ✔   |   —    |   —    |     —     |
| `role:view`                     | Ver os papéis e o catálogo de permissões.                  |   ✔   |   —    |   —    |     —     |
| `role:create`                   | Cadastrar um papel.                                        |   ✔   |   —    |   —    |     —     |
| `role:edit`                     | Alterar um papel e suas permissões.                        |   ✔   |   —    |   —    |     —     |
| `role:delete`                   | Excluir um papel.                                          |   ✔   |   —    |   —    |     —     |
| `api-token:view`                | Listar os tokens de API.                                   |   ✔   |   —    |   —    |     —     |
| `api-token:create`              | Criar um token de API.                                     |   ✔   |   —    |   —    |     —     |
| `api-token:edit`                | Alterar um token de API.                                   |   ✔   |   —    |   —    |     —     |
| `api-token:delete`              | Revogar um token de API.                                   |   ✔   |   —    |   —    |     —     |
| `system-warning:view`           | Ver os avisos de configuração do sistema.                  |   ✔   |   ✔    |   —    |     —     |
| `system-version:view`           | Ver a versão e a compilação (build) em execução.           |   ✔   |   ✔    |   —    |     —     |

## Como a API decide

Cada rota de `/api` declara a permissão (`requirePermission`) ou é "só autenticado"
(`requireAuth`): hoje só `GET /api/me` e a foto de usuário (`GET /api/users/:id/photo`). Um teste
(`apps/api/src/routes.authz.test.ts`) falha se uma rota ficar sem declaração.

As permissões **efetivas** são as do papel do vínculo na equipe ativa (`X-Team-Id`) somadas às do
papel global; sem nenhum dos dois, as do Convidado. São lidas do banco a cada requisição: mudar um
papel vale na requisição seguinte, sem novo login. `GET /auth/me` devolve `activeRole` e
`permissions` da equipe ativa.

- O seletor de equipe é livre: toda pessoa vê todas as equipes. O que muda por equipe é o papel:
  o do vínculo (somado ao global) e, sem vínculo nem papel global, o **papel padrão**. Se nenhum
  papel carregar, vale o padrão. O Admin global tem todas as permissões em qualquer equipe.
- Operações sobre uma equipe (`/api/teams/:id/...`) exigem a permissão na equipe ativa e também
  na equipe alvo; sem ela na alvo, a resposta é `404`.
- Regras por registro continuam valendo além da permissão: só o destinatário responde uma troca,
  só quem pediu a cancela e registro de outra pessoa fora do alcance responde `404`.

### O que antes dependia de "gestor"

| Regra                                                     | Permissão          |
| --------------------------------------------------------- | ------------------ |
| Lista de gestores da equipe e último a administrar equipe | `team-member:edit` |
| E-mail de troca aguardando aprovação                      | `swap:approve`     |
| E-mail de impacto na escala publicada e de conflito       | `schedule:edit`    |
| E-mail de escala gerada                                   | `schedule:publish` |

Os e-mails vão para quem tem vínculo com a equipe (nunca o usuário master). Também não é possível
desativar o **último Admin** ativo (papel global; o master configurado conta).

`MANAGER_EMAILS` recebe o papel Gestor, o usuário master é Admin e quem cria uma equipe entra
nela como Gestor.

### Nome antigo (`role`)

O front (até a [#104](https://github.com/plantao365/app/issues/104)) e o vínculo de membros (até a
[#103](https://github.com/plantao365/app/issues/103)) ainda usam `manager`, `member` e `guest`.
Em `permissions/compat.ts` o nome é derivado das permissões: `manager` para quem tem
`team-member:edit`, `member` para quem tem `schedule:view-own`, `guest` nos demais casos. O SDK de plugins
não usa mais papel: o plugin recebe as permissões efetivas do usuário. Nas rotas de plugin, quem não
tem `plugin:use` só lê o que o manifesto libera em `guestReadPaths`.

## Tokens de API

Em **Perfil > Integrações**. O token é pessoal: age em nome de quem criou, sem papel próprio.

- Na criação escolhem-se as **equipes**, as **permissões** e a validade (30 a 365 dias).
- A permissão efetiva é a marcada no token **e** que o dono ainda tem na equipe. Dono desativado, token parado.
- Só entra no token o que o criador tem. Permissões `api-token:*` nunca entram, e um token não cria token, não aceita convite nem autoriza conexões.
- Só o dono edita. Ele revoga o próprio com `api-token:edit`; quem tem `api-token:delete` vê e revoga todos.
- Tokens criados antes desta versão (por papel) seguem válidos até serem excluídos e não podem ser editados.

## Permissões de plugins

O `plantao365.plugin.json` declara `permissions: [{ resource, action, label, description }]` e o
kernel publica cada uma como `<id-do-plugin>.<resource>:<action>` (`source` = id do plugin, que agrupa o catálogo). Formato,
tamanho e duplicidade são validados na instalação.

- **Instalar ou atualizar**: sincroniza o catálogo. A permissão que a versão nova deixou de declarar
  sai do catálogo e dos papéis que a tinham.
- **Habilitar / desabilitar**: ativa / inativa as permissões do plugin (inativa não é concedida a
  ninguém); os vínculos dos papéis ficam.
- **Desinstalar**: as permissões ficam inativas e os vínculos são mantidos para a reinstalação.
  `DELETE /api/plugins/:id?purge=true` apaga o catálogo e os vínculos.
- **Declarar não concede acesso**: só o Admin as recebe automaticamente; o resto é configurado nos
  papéis. A rota de plugin continua exigindo `plugin:use` (o papel precisa dela além da permissão
  do plugin).

## Administrar na prática

Em **Configuração** (só quem tem `role:view`; o Admin):

- **Papéis** (`/roles`): lista, cria, edita e exclui papéis. No formulário as permissões vêm agrupadas por origem (core e cada plugin) e por recurso; dá para marcar ação a ação ou o recurso todo. Papel em uso não é excluído (troque o papel de quem o usa antes). Admin e Convidado são de sistema: o Admin não é editável e nenhum dos dois é excluído.
- **Permissões** (`/permissions`): catálogo somente leitura, com busca, filtro por recurso e origem e os papéis que concedem cada uma.
- **Atribuir um papel**: em **Gestão > Equipes > Membros**, escolha o papel de cada vínculo (vale só para aquela equipe). O mesmo usuário pode ser Gestor numa equipe e Membro em outra. Papel global (Admin, ou quem não tem equipe) vem do cadastro do usuário.
- A mudança vale na requisição seguinte; o front relê as permissões ao recarregar a página.

### Papel padrão

Quem não tem papel na equipe selecionada (nem papel global) assume o **papel padrão**. Por padrão é
o Convidado, mas o Admin pode marcar outro papel em **Papéis > Papel padrão**; só um por vez, e ele
não pode ser excluído nem ser o Admin. Se nenhum papel carregar, vale o padrão (na falta dele, o
Convidado). Quem define o padrão precisa ter as permissões do papel (sem escalada de privilégio).

### Convidado

Papel de sistema que nasce como padrão. Quem entra pelo SSO sem convite e sem vínculo não tem papel: vale o padrão, inicialmente o Convidado. Hoje ele lê só o calendário da escala publicada, os feriados, os horários dos turnos e as equipes. O Admin pode ampliar ou reduzir o Convidado como qualquer outro papel; o que ele recebe vale para todos os usuários sem papel.

### Convenção para quem desenvolve

Toda rota, tela e botão novos declaram a permissão que exigem; nenhum código decide por nome de papel.

1. Inclua a permissão em `apps/api/src/permissions/catalog.ts` (com os papéis que a recebem por padrão) e na matriz acima; o teste de paridade falha se divergirem.
2. API: `requirePermission('recurso:ação')` na rota. `routes.authz.test.ts` falha se uma rota ficar sem declaração.
3. Front: a rota entra em `App.tsx` dentro de `RequirePermission` com uma chave de `ACCESS` (`auth/access.ts`), a mesma do item de menu em `layout/nav.ts`. Botões e ações: `<Can permission="...">` ou `can(...)` de `usePermissions()`. Esconder na tela não protege: a API é quem decide.
4. Plugin: declare no manifesto e use `ctx.auth.requirePermission` e `permission` nas rotas e no menu ([plugins.md](plugins.md#permissões)).
5. E2E: se mudou o que cada papel enxerga, ajuste `e2e/rbac.spec.ts`.

## Atualizar de uma versão anterior

A migração 0027 (aplicada ao subir a API) converte o acesso anterior sem ação manual, e a API sincroniza o catálogo com as concessões padrão da matriz:

| Antes                                    | Depois                        |
| ---------------------------------------- | ----------------------------- |
| Gestor (`manager`) num vínculo de equipe | papel Gestor naquele vínculo  |
| Membro (`member`) num vínculo de equipe  | papel Membro naquele vínculo  |
| Gestor ou membro sem equipe              | papel global Gestor ou Membro |
| Convidado (`guest`, sem vínculo)         | sem papel: Convidado          |
| Usuário master                           | Admin (papel global)          |

O teste `apps/api/src/permissions/migration.test.ts` monta uma base na versão anterior (migrações até a 0026, com gestor, membro em duas equipes, convidado e master), migra e confere que as permissões efetivas de cada usuário são as da matriz para o papel que ele tinha; o `down` é coberto no mesmo arquivo. Plugins instalados antes do RBAC com contrato `^1.x` precisam de versão nova ([migração do SDK](plugins.md#migração-do-sdk-1x-para-20)).

## Reverter a migração 0027

O `down` **perde os papéis personalizados, as concessões e o catálogo**. Vínculo com Gestor ou
Admin volta como `manager` e qualquer outro como `member`. Papel global Admin ou Gestor volta
como `manager` e Membro como `member`; sem um desses, o papel sai dos vínculos (sem equipe,
`guest`).
