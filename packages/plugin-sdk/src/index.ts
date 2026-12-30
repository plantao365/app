import type { Hono, MiddlewareHandler } from 'hono';
import type postgres from 'postgres';

/*
 * Contrato v2.13.1 do kernel (KERNEL_API_VERSION em apps/api/src/plugins/types.ts). O manifesto
 * declara `kernelApi: "^MAJOR.MINOR.PATCH"`; o kernel recusa outro major ou minor/patch mais novo.
 * `plantao365` (opcional) limita a versão do app (ex.: `">=1.33.0 <2.0.0"`) e `requires` lista os
 * acessos ao core que o administrador autoriza na instalação.
 * Quase só tipos; em runtime a API usa o lint de estilo e o formato do pacote. A CLI
 * (`plantao-plugin`, em cli.ts) não é exportada aqui.
 */

export { encodePackage, PACKAGE_FORMAT } from './package.js';
export { checkAppRange, parseAppVersion, satisfiesAppRange } from './app-range.js';
export { checkPluginStyles, type StyleViolation } from './style-check.js';

/**
 * Acessos do core que o plugin pode pedir em `requires` no manifesto. O administrador revisa e
 * autoriza cada um na instalação; sem autorização, `ctx.core` não expõe o recurso.
 */
export const CORE_SCOPES = [
  'schedule:read',
  'schedule:import',
  'members:read',
  'members:email',
  'members:identity',
  'teams:read',
  'crypto:encrypt',
  'crypto:decrypt',
  'email:transport',
] as const;
export type CoreScope = (typeof CORE_SCOPES)[number];

/** Item de `requires` no `plantao365.plugin.json`. */
export interface PluginCoreAccessDeclaration {
  scope: CoreScope;
  /** Por que o plugin precisa deste acesso; mostrado ao administrador na revisão. */
  reason: string;
}

/** Linha já interpretada pelo plugin (arquivo lido e responsável resolvido). */
export interface CoreImportRow {
  /** Linha de origem no arquivo, para apontar problemas. */
  line: number;
  /** AAAA-MM-DD. */
  date: string;
  /** Membro da equipe; `null` = sem responsável. */
  userId: string | null;
  hours?: number | null;
  /** HH:mm no fuso do sistema; só vale com `hoursSource: 'file'`. */
  startTime?: string | null;
  endTime?: string | null;
}

export interface CoreImportInput {
  teamId: string;
  /** Quem importa; o core confere `schedule:create` (e `schedule:publish`) dele na equipe. */
  actorId: string;
  rows: CoreImportRow[];
  options: {
    /** Situação da escala das datas anteriores a hoje e das demais. */
    pastStatus: 'draft' | 'published';
    futureStatus: 'draft' | 'published';
    /** Datas passadas disparam eventos (e-mail e plugins); as futuras sempre disparam. */
    emitPastEvents: boolean;
    /** Horas e horários da configuração da equipe ou do arquivo. */
    hoursSource: 'team' | 'file';
  };
}

export interface CoreImportIssue {
  line: number | null;
  message: string;
}

export interface CoreImportSegment {
  from: string;
  to: string;
  past: boolean;
  status: 'draft' | 'published';
  shifts: number;
  emitsEvents: boolean;
}

export interface CoreImportAnalysis {
  errors: CoreImportIssue[];
  warnings: CoreImportIssue[];
  segments: CoreImportSegment[];
}

export interface CoreImportCommit extends CoreImportAnalysis {
  /** Uma por segmento, na mesma ordem; vazio quando há erros. */
  scheduleIds: string[];
}

export interface CoreShift {
  id: string;
  scheduleId: string;
  /** AAAA-MM-DD. */
  date: string;
  dayType: string;
  hours: number;
  startsAt: string | null;
  endsAt: string | null;
  userId: string | null;
  userName: string | null;
}

export interface CoreMember {
  id: string;
  name: string;
  active: boolean;
  participatesInRotation: boolean;
  /** Convite: `pending`, `accepted` ou `declined`. */
  status: string;
  /** Primeiro dia na equipe (AAAA-MM-DD); `null` = desde sempre. */
  joinedAt: string | null;
  /** Só com `members:email` autorizado (além de `members:read`). */
  email?: string;
}

/** Identidade de um membro (`members:identity`): dado pessoal; guarde só o necessário. */
export interface CoreMemberIdentity {
  id: string;
  email: string;
  /** Matrícula do membro; `null` se não cadastrada. */
  badgeNumber: string | null;
}

/** Equipe (`teams:read`). */
export interface CoreTeam {
  id: string;
  name: string;
}

/** Mensagem pronta que o core entrega ao transporte de e-mail do plugin. */
export interface CoreEmailMessage {
  to: string;
  /** `SMTP_FROM` da instalação, quando definido; o plugin pode ter o próprio remetente. */
  from?: string;
  subject: string;
  html: string;
  text: string;
  /** Imagens que o HTML referencia por `cid:` (ex.: o logo). */
  attachments: { filename: string; content: Buffer; contentType: string; cid: string }[];
}

/**
 * Entrega de e-mail por um plugin. O core continua dono da outbox, do layout e das tentativas:
 * lançar erro em `send` reagenda a mensagem.
 */
export interface CoreEmailTransport {
  send(message: CoreEmailMessage): Promise<void>;
}

export type PluginSql = postgres.Sql;
export type PluginTx = postgres.Sql | postgres.TransactionSql;

/**
 * Permissão de plugin: `<pluginId>.recurso:ação`. O manifesto declara só `resource` e `action`; o
 * kernel prefixa com o id do plugin.
 */
export type PluginPermission = `${string}.${string}:${string}`;

/** Item de `permissions` no `plantao365.plugin.json`. */
export interface PluginPermissionDeclaration {
  /** Recurso em kebab-case (ex.: `contact`). */
  resource: string;
  /** Ação em kebab-case (ex.: `view`, `edit`). */
  action: string;
  /** Nome exibido no cadastro de papéis. */
  label: string;
  description: string;
}

/** Usuário da requisição, como o core o resolve (sessão + equipe ativa). */
export interface PluginUser {
  id: string;
  email: string;
  name: string;
  isMaster: boolean;
  /**
   * Permissões efetivas do usuário na equipe ativa (as do core e as de plugins). Só aparecem as
   * ativas: plugin desabilitado não concede nada.
   */
  permissions: readonly string[];
}

export interface PluginEnv {
  Variables: { user: PluginUser | null; teamId: string | null };
}

export interface PluginLogger {
  info(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
  debug(obj: object, msg?: string): void;
}

export interface PluginEvent<P = unknown> {
  id: string;
  type: string;
  payload: P;
  createdAt: Date;
}

/** Roda na transação que marca a entrega como processada: erro = nova tentativa depois. */
export type PluginEventHandler<P = unknown> = (
  tx: PluginSql,
  event: PluginEvent<P>,
) => Promise<void>;

export interface PluginJob {
  name: string;
  intervalMs: number;
  run(): Promise<void>;
}

export interface PluginAuditEntry {
  actorId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
}

/** Ajuste de regra da escala: funções puras e síncronas (use dados carregados no `prepare`). */
export interface RotationAdjuster {
  /** `false` = membro não pode ser escalado na data (regra rígida). */
  eligible?(userId: string, date: string): boolean;
  /** Penalidade branda >= 0; 2 equivale a uma preferência violada. */
  penalty?(userId: string, date: string): number;
}

export type RotationPrepareHook = (
  tx: PluginSql,
  input: { teamId: string; from: string; to: string; memberIds: string[] },
) => Promise<RotationAdjuster | null | undefined>;

export interface PluginSwapShift {
  id: string;
  date: string;
}

/** Troca como a API a devolve (campos estáveis do contrato). */
export interface PluginSwap {
  id: string;
  kind: string;
  status: string;
  requesterId: string;
  counterpartId: string;
  requesterShift: PluginSwapShift;
  counterpartShift: PluginSwapShift | null;
}

/** Devolva uma mensagem (pt-BR) para bloquear a ação da troca; `null` deixa seguir. */
export type SwapGuardHook = (
  tx: PluginSql,
  input: { action: string; swap: PluginSwap; actorId: string },
) => Promise<string | null | undefined>;

/** Escala como a API a devolve (campos estáveis do contrato). */
export interface PluginSchedule {
  id: string;
  status: string;
  startDate: string;
  endDate: string;
}

/** Devolva uma mensagem (pt-BR) para bloquear a exclusão da escala; `null` deixa seguir. */
export type ScheduleGuardHook = (
  tx: PluginSql,
  input: { action: 'delete'; schedule: PluginSchedule; actorId: string },
) => Promise<string | null | undefined>;

/** Mutação do plugin que atinge plantões publicados nas datas informadas. */
export interface PluginImpactTrigger {
  actorId: string;
  /** Nulo: todas as equipes. */
  teamId: string | null;
  dates: string[];
  removed?: boolean;
}

export interface PluginScheduleImpact {
  shifts: number;
  dates: string[];
  message: string;
}

export type PluginEmailTone = 'info' | 'success' | 'warning' | 'danger';

/**
 * Conteúdo de e-mail do plugin. O kernel monta o HTML com o layout base do core (cabeçalho,
 * rodapé, tema e escape); o plugin não envia HTML próprio.
 */
export interface PluginEmail {
  to: string;
  subject: string;
  heading?: string;
  paragraphs: string[];
  /** Linhas de lista já formatadas, exibidas num painel após os parágrafos. */
  lines?: string[];
  action?: { label: string; url: string };
  badge?: { label: string; tone: PluginEmailTone };
  /** Evita enfileirar o mesmo e-mail duas vezes; o kernel prefixa com o id do plugin. */
  dedupeKey?: string;
}

export interface PluginContext {
  id: string;
  version: string;
  /** Configuração do plugin gravada pelo administrador; valide no `setup`. */
  settings: Record<string, unknown>;
  /** Rotas servidas em `/api/extensions/<id>/...`, depois de sessão, CSRF e equipe do core. */
  router: Hono<PluginEnv>;
  db: PluginSql;
  /** Schema exclusivo do plugin (`plugin_<id>`), onde as migrações do pacote criam as tabelas. */
  schema: string;
  /** Transação com `search_path` = schema do plugin, public. */
  withSchema<T>(fn: (tx: PluginSql) => Promise<T>): Promise<T>;
  logger: PluginLogger;
  /** Grava no audit_log do core; a ação recebe o prefixo `<id>.`. */
  audit(tx: PluginTx, entry: PluginAuditEntry): Promise<void>;
  /** Enfileira na outbox do core (`email_outbox`), na transação informada. */
  enqueueEmail(tx: PluginTx, email: PluginEmail): Promise<void>;
  events: {
    /** Publica `<id>.<name>` na transação informada (outbox `domain_events`). */
    publish(
      tx: PluginTx,
      name: string,
      payload: unknown,
      opts?: { dedupeKey?: string },
    ): Promise<void>;
    /** Assina um evento do core (ex.: `team.member_added`) ou de outro plugin. */
    subscribe<P = unknown>(type: string, handler: PluginEventHandler<P>): void;
  };
  jobs: { register(job: PluginJob): void };
  hooks: {
    /** Carrega dados na transação da geração e devolve ajustes de elegibilidade/pontuação. */
    rotation: { prepare(hook: RotationPrepareHook): void };
    /** Pode vetar accept/decline/cancel/approve/reject de trocas (422 `swap_blocked`). */
    swaps: { beforeAction(hook: SwapGuardHook): void };
    /** Pode vetar a exclusão de uma escala (422 `schedule_delete_blocked`). */
    schedules: { beforeDelete(hook: ScheduleGuardHook): void };
  };
  /**
   * Regra core do impacto em escala publicada: chame na transação da mutação que afeta a escala.
   * Com impacto e sem `confirmed`, lança e a API responde 409 pedindo confirmação ao usuário
   * (o front reenvia com `?confirmImpact=true`); devolva o retorno como `scheduleImpact`.
   */
  scheduleImpact: {
    run(
      tx: PluginSql,
      trigger: PluginImpactTrigger,
      opts?: { confirmed?: boolean },
    ): Promise<PluginScheduleImpact | null>;
  };
  /**
   * Recursos do core autorizados pelo administrador (`requires` no manifesto). Cada recurso só
   * existe quando o acesso foi concedido na instalação; confira `granted` antes de usar.
   */
  core: {
    readonly granted: readonly CoreScope[];
    /** `schedule:read`: plantões publicados de uma equipe (intervalo máximo de 366 dias). */
    schedule?: {
      listShifts(q: {
        teamId: string;
        from: string;
        to: string;
        userId?: string;
      }): Promise<CoreShift[]>;
    };
    /**
     * `schedule:import`: cria escalas a partir de linhas lidas pelo plugin (kernel 2.13.0).
     * `commit` roda na transação informada; com erros nada é gravado.
     */
    scheduleImport?: {
      analyze(input: CoreImportInput): Promise<CoreImportAnalysis>;
      commit(tx: PluginSql, input: CoreImportInput): Promise<CoreImportCommit>;
    };
    /**
     * `members:read`: membros da equipe (sem telefone; o e-mail só com `members:email`).
     * `listOnRotation` aplica a regra do core: ativo, convite aceito (ou pendente, se a equipe
     * considera pendentes), participa do rodízio e já ingressou em `date` (AAAA-MM-DD).
     */
    /**
     * `email:transport`: substitui o SMTP na entrega de todos os e-mails do app. Só um plugin por
     * vez; chame no `setup`. O plugin habilitado que falhar deixa os e-mails pendentes (kernel 2.10.0).
     */
    email?: {
      registerTransport(transport: CoreEmailTransport): void;
    };
    /** `teams:read`: dados básicos da equipe. */
    teams?: {
      /** A equipe, ou `null` se não existir. */
      get(teamId: string): Promise<CoreTeam | null>;
    };
    members?: {
      list(teamId: string): Promise<CoreMember[]>;
      listOnRotation(teamId: string, date: string): Promise<CoreMember[]>;
      /**
       * `members:identity` (com `members:read`): e-mail e matrícula só dos membros com convite
       * aceito (kernel 2.13.1), subconjunto de `list`: membro sem entrada aqui não tem identidade
       * a expor. Só existe com o escopo concedido.
       */
      listIdentities?(teamId: string): Promise<CoreMemberIdentity[]>;
    };
  };
  /**
   * Criptografia de segredos em repouso (AES-256-GCM, envelope DEK/KEK) com a chave do core
   * (`ENCRYPTION_KEY`); o plugin não guarda nem lê a chave. Guarde só o blob devolvido por
   * `encrypt`. Confira `available` no `setup`: sem a chave configurada, `encrypt`/`decrypt`
   * lançam `encryption_unavailable`.
   */
  crypto: {
    readonly available: boolean;
    /**
     * Exige o acesso `crypto:encrypt` (e `crypto:decrypt` para decifrar) autorizado pelo
     * administrador; sem ele lança `crypto_not_granted`.
     * `context` amarra o blob ao dono (ex.: `[teamId, 'api_key']`): decifrar com outro contexto
     * falha. Partes não vazias e sem `|`; inclua algo do seu plugin para não colidir com outros.
     */
    encrypt(plaintext: string, context: readonly [string, ...string[]]): string;
    decrypt(blob: string, context: readonly [string, ...string[]]): string;
    /** Versão da chave que cifrou o blob (`null` se não for um blob válido), para re-cifrar após rotação. */
    versionOf(blob: string): number | null;
    /** Versão da chave que cifra novos valores (0 se indisponível). */
    readonly currentVersion: number;
    /** Máscara para exibir na tela: só os 4 últimos caracteres. */
    mask(plaintext: string): string;
  };
  auth: {
    requireAuth(): MiddlewareHandler<PluginEnv>;
    /**
     * Exige sessão e ao menos uma das permissões (negado por padrão: 401 sem sessão, 403 sem a
     * permissão). Só vale permissão declarada em `permissions` no manifesto deste plugin
     * (`<id>.recurso:ação`); outra chave lança no `setup` e o plugin fica `failed`.
     */
    requirePermission(
      ...keys: [PluginPermission, ...PluginPermission[]]
    ): MiddlewareHandler<PluginEnv>;
  };
}

export interface PluginDefinition {
  setup(ctx: PluginContext): void | Promise<void>;
  /** Chamado ao desabilitar/atualizar; jobs e rotas já são removidos pelo kernel. */
  teardown?(): void | Promise<void>;
}

/** Identidade: só dá tipo ao `export default` do `server/index.js` do plugin. */
export const definePlugin = (definition: PluginDefinition): PluginDefinition => definition;
