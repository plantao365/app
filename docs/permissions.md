# Papéis e permissões

Papel é um agrupamento de permissões; permissão é `recurso:ação`. O catálogo vem do código
(`apps/api/src/permissions/catalog.ts`) e é sincronizado no banco quando a API sobe — ninguém
cadastra permissão à mão. A autorização das rotas ainda usa os papéis antigos; passa a usar as
permissões na [#102](https://github.com/plantao365/app/issues/102).

## Papéis iniciais

| Papel     | Tipo    | Regra                                                                                   |
| --------- | ------- | --------------------------------------------------------------------------------------- |
| Admin     | sistema | Todas as permissões, inclusive de plugins. Calculado, sem linhas em `role_permissions`. |
| Convidado | sistema | Mínimo, somente leitura. Vale para quem não tem papel.                                  |
| Gestor    | comum   | Reproduz o acesso do gestor anterior ao RBAC.                                           |
| Membro    | comum   | Reproduz o acesso do membro anterior ao RBAC.                                           |

O papel é por equipe (`team_members.role_id`), com um papel global opcional no usuário
(`users.role_id`) para o Admin e para quem não tem equipe. Um papel por vínculo.

## Concessões padrão

Os padrões abaixo valem quando a permissão aparece pela primeira vez no banco. Depois disso a
sincronização só atualiza os textos e preserva o que cada papel tiver. Permissão removida do
código fica inativa. Permissão de plugin entra só no Admin.

## Matriz do core

"own" são os registros do próprio usuário; "team", os de qualquer pessoa da equipe.

| Permissão                       | Descrição                                                | Admin | Gestor | Membro | Convidado |
| ------------------------------- | -------------------------------------------------------- | :---: | :----: | :----: | :-------: |
| `schedule:view`                 | Ver o calendário e as escalas publicadas.                |   ✔   |   ✔    |   ✔    |     ✔     |
| `schedule:view-own`             | Ver a lista dos próprios plantões.                       |   ✔   |   ✔    |   ✔    |     —     |
| `schedule:view-draft`           | Ver escalas em rascunho e os conflitos das escalas.      |   ✔   |   ✔    |   —    |     —     |
| `schedule:create`               | Gerar uma nova escala.                                   |   ✔   |   ✔    |   —    |     —     |
| `schedule:edit`                 | Alterar os plantões de uma escala.                       |   ✔   |   ✔    |   —    |     —     |
| `schedule:publish`              | Publicar uma escala em rascunho.                         |   ✔   |   ✔    |   —    |     —     |
| `schedule:delete`               | Excluir uma escala.                                      |   ✔   |   ✔    |   —    |     —     |
| `work-hours:view`               | Ver os horários dos turnos e a jornada.                  |   ✔   |   ✔    |   ✔    |     ✔     |
| `work-hours:view-weekday-times` | Ver os horários específicos por dia da semana.           |   ✔   |   ✔    |   ✔    |     —     |
| `work-hours:edit`               | Alterar turnos, jornada e horários por dia da semana.    |   ✔   |   ✔    |   —    |     —     |
| `shift-exception:view`          | Ver as exceções de horário por data.                     |   ✔   |   ✔    |   ✔    |     —     |
| `shift-exception:edit`          | Criar e alterar exceções de horário.                     |   ✔   |   ✔    |   —    |     —     |
| `shift-exception:delete`        | Excluir exceções de horário.                             |   ✔   |   ✔    |   —    |     —     |
| `swap:view-own`                 | Ver trocas feitas ou recebidas.                          |   ✔   |   ✔    |   ✔    |     —     |
| `swap:view-team`                | Ver todas as trocas da equipe.                           |   ✔   |   ✔    |   —    |     —     |
| `swap:create`                   | Pedir troca ou cessão de um plantão próprio.             |   ✔   |   ✔    |   ✔    |     —     |
| `swap:respond`                  | Aceitar ou recusar uma troca recebida.                   |   ✔   |   ✔    |   ✔    |     —     |
| `swap:cancel`                   | Cancelar uma solicitação própria.                        |   ✔   |   ✔    |   ✔    |     —     |
| `swap:approve`                  | Aprovar ou rejeitar trocas da equipe.                    |   ✔   |   ✔    |   —    |     —     |
| `balance:view-own`              | Ver o próprio saldo de horas.                            |   ✔   |   ✔    |   ✔    |     —     |
| `balance:view-team`             | Ver o saldo e os ajustes dos membros.                    |   ✔   |   ✔    |   —    |     —     |
| `balance-adjustment:create`     | Lançar ajuste no saldo de um membro.                     |   ✔   |   ✔    |   —    |     —     |
| `balance-adjustment:delete`     | Excluir um ajuste de saldo.                              |   ✔   |   ✔    |   —    |     —     |
| `team:view`                     | Ver as equipes a que tem acesso.                         |   ✔   |   ✔    |   ✔    |     ✔     |
| `team:view-all`                 | Acessar qualquer equipe, mesmo sem vínculo.              |   ✔   |   —    |   —    |     ✔     |
| `team:create`                   | Criar uma equipe.                                        |   ✔   |   ✔    |   —    |     —     |
| `team:edit`                     | Alterar os dados de uma equipe.                          |   ✔   |   ✔    |   —    |     —     |
| `team:delete`                   | Excluir uma equipe sem escalas.                          |   ✔   |   ✔    |   —    |     —     |
| `team-member:view`              | Ver os vínculos e o cartão dos membros da equipe.        |   ✔   |   ✔    |   —    |     —     |
| `team-member:edit`              | Vincular pessoas à equipe e alterar papel e rodízio.     |   ✔   |   ✔    |   —    |     —     |
| `team-member:delete`            | Remover pessoas da equipe.                               |   ✔   |   ✔    |   —    |     —     |
| `member:view`                   | Listar as pessoas cadastradas e seus plantões futuros.   |   ✔   |   ✔    |   —    |     —     |
| `member:create`                 | Cadastrar e convidar uma pessoa.                         |   ✔   |   ✔    |   —    |     —     |
| `member:edit`                   | Alterar nome, ativar e desativar uma pessoa.             |   ✔   |   ✔    |   —    |     —     |
| `member:view-colleagues`        | Listar os colegas do rodízio da equipe.                  |   ✔   |   ✔    |   ✔    |     —     |
| `member:view-contact`           | Ver e-mail, telefone e crachá de outra pessoa.           |   ✔   |   ✔    |   ✔    |     —     |
| `profile:edit`                  | Alterar o próprio telefone, crachá e lembretes.          |   ✔   |   ✔    |   ✔    |     —     |
| `holiday:view`                  | Ver os feriados.                                         |   ✔   |   ✔    |   ✔    |     ✔     |
| `holiday:create`                | Cadastrar um feriado.                                    |   ✔   |   ✔    |   —    |     —     |
| `holiday:edit`                  | Alterar um feriado.                                      |   ✔   |   ✔    |   —    |     —     |
| `holiday:delete`                | Excluir um feriado.                                      |   ✔   |   ✔    |   —    |     —     |
| `holiday:recalculate`           | Recalcular os plantões publicados afetados por feriados. |   ✔   |   ✔    |   —    |     —     |
| `unavailability:view-own`       | Ver as próprias férias e exceções e as férias coletivas. |   ✔   |   ✔    |   ✔    |     —     |
| `unavailability:view-team`      | Ver as férias e exceções de todos os membros.            |   ✔   |   ✔    |   —    |     —     |
| `unavailability:create-own`     | Cadastrar férias e exceções para si.                     |   ✔   |   ✔    |   ✔    |     —     |
| `unavailability:create-team`    | Cadastrar férias e exceções para outros membros.         |   ✔   |   ✔    |   —    |     —     |
| `unavailability:edit-own`       | Alterar as próprias férias e exceções.                   |   ✔   |   ✔    |   ✔    |     —     |
| `unavailability:edit-team`      | Alterar férias e exceções de outros membros.             |   ✔   |   ✔    |   —    |     —     |
| `unavailability:delete-own`     | Excluir as próprias férias e exceções.                   |   ✔   |   ✔    |   ✔    |     —     |
| `unavailability:delete-team`    | Excluir férias e exceções de outros membros.             |   ✔   |   ✔    |   —    |     —     |
| `collective-vacation:create`    | Cadastrar férias coletivas da equipe.                    |   ✔   |   ✔    |   —    |     —     |
| `collective-vacation:edit`      | Alterar férias coletivas.                                |   ✔   |   ✔    |   —    |     —     |
| `collective-vacation:delete`    | Excluir férias coletivas.                                |   ✔   |   ✔    |   —    |     —     |
| `preference:view-own`           | Ver as próprias preferências.                            |   ✔   |   ✔    |   ✔    |     —     |
| `preference:edit-own`           | Alterar as próprias preferências.                        |   ✔   |   ✔    |   ✔    |     —     |
| `preference:view-team`          | Ver as preferências de outras pessoas.                   |   ✔   |   ✔    |   —    |     —     |
| `audit:view`                    | Consultar o registro de auditoria.                       |   ✔   |   ✔    |   —    |     —     |
| `plugin:view`                   | Ver os plugins instalados e a loja.                      |   ✔   |   ✔    |   —    |     —     |
| `plugin:install`                | Instalar e atualizar plugins.                            |   ✔   |   ✔    |   —    |     —     |
| `plugin:enable`                 | Habilitar e desabilitar plugins.                         |   ✔   |   ✔    |   —    |     —     |
| `plugin:edit`                   | Alterar a configuração de um plugin.                     |   ✔   |   ✔    |   —    |     —     |
| `plugin:delete`                 | Desinstalar um plugin.                                   |   ✔   |   ✔    |   —    |     —     |
| `role:view`                     | Ver os papéis e o catálogo de permissões.                |   ✔   |   —    |   —    |     —     |
| `role:create`                   | Cadastrar um papel.                                      |   ✔   |   —    |   —    |     —     |
| `role:edit`                     | Alterar um papel e suas permissões.                      |   ✔   |   —    |   —    |     —     |
| `role:delete`                   | Excluir um papel.                                        |   ✔   |   —    |   —    |     —     |
| `system-warning:view`           | Ver os avisos de configuração do sistema.                |   ✔   |   ✔    |   —    |     —     |

Não exigem permissão, só sessão: `GET /api/me` e a foto de usuário
(`GET /api/users/:id/photo`). Regras por registro continuam valendo além da permissão: só o
destinatário responde uma troca, só quem pediu a cancela e o gestor só administra as equipes em
que é gestor.

## Reverter a migração 0027

O `down` **perde os papéis personalizados, as concessões e o catálogo**. Vínculo com Gestor ou
Admin volta como `manager` e qualquer outro como `member`. Papel global Admin ou Gestor volta
como `manager` e Membro como `member`; sem um desses, o papel sai dos vínculos (sem equipe,
`guest`).
