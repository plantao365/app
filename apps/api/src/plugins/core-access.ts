import { readFileSync } from 'node:fs';
import {
  CORE_SCOPES,
  satisfiesAppRange,
  type CoreEmailTransport,
  type CoreMember,
  type CoreMemberIdentity,
  type CoreScope,
  type CoreShift,
  type CoreTeam,
  type PluginContext,
} from '@plantao365/plugin-sdk';
import { z } from 'zod';
import type { Sql } from '../db.js';
import {
  analyzeImport,
  commitImport,
  listShiftsInRange,
  myShiftsQuerySchema,
} from '../schedules/index.js';
import type { PluginCoreAccessSummary, PluginManifest } from './types.js';

export { CORE_SCOPES, type CoreScope };

/** Acessos ao core que um plugin pode pedir (`requires`), com os textos da revisão. */
export const CORE_ACCESS: Record<CoreScope, { label: string; description: string }> = {
  'schedule:read': {
    label: 'Consultar a escala',
    description: 'Ler os plantões publicados (data, horário e responsável) das equipes.',
  },
  'schedule:import': {
    label: 'Importar escalas',
    description:
      'Criar escalas (rascunho ou publicada), inclusive em datas passadas e sem disparar e-mails nem eventos. Só grava em nome de quem pode criar e publicar escala.',
  },
  'members:read': {
    label: 'Consultar membros',
    description:
      'Ler nome e situação (ativo, convite, participa da escala) dos membros das equipes.',
  },
  'members:email': {
    label: 'Consultar e-mail dos membros',
    description: 'Ler o e-mail dos membros das equipes (exige também Consultar membros).',
  },
  'members:identity': {
    label: 'Consultar e-mail e matrícula dos membros',
    description:
      'Ler o e-mail e a matrícula dos membros das equipes (exige também Consultar membros). São dados pessoais: autorize só para integrações que precisem identificar o colaborador em outro sistema, como folha ou ponto.',
  },
  'teams:read': {
    label: 'Consultar equipes',
    description: 'Ler o nome das equipes.',
  },
  'crypto:encrypt': {
    label: 'Criptografar segredos',
    description:
      'Cifrar credenciais e tokens do plugin com a chave do servidor (ENCRYPTION_KEY) antes de gravá-los.',
  },
  'email:transport': {
    label: 'Entregar os e-mails do app',
    description:
      'Receber e entregar todos os e-mails do Plantão365, no lugar do SMTP. O plugin vê destinatários e conteúdo: autorize só se confiar nele e no provedor que ele usa.',
  },
  'crypto:decrypt': {
    label: 'Decifrar segredos',
    description:
      'Decifrar com a chave do servidor os segredos que o próprio plugin gravou, para usá-los nas integrações.',
  },
};

export const isCoreScope = (v: string): v is CoreScope =>
  (CORE_SCOPES as readonly string[]).includes(v);

/** Versão do build: `APP_VERSION` da imagem (a RC não commita versão) ou a do `package.json`. */
export function readAppVersion(env: { APP_VERSION?: string | undefined } = process.env): string {
  const fromImage = env.APP_VERSION?.trim().replace(/^v/, '');
  if (fromImage) return fromImage;
  const file = new URL('../../package.json', import.meta.url);
  return (JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version;
}

/** O plugin aceita esta versão do app? Sem `plantao365` no manifesto, aceita qualquer uma. */
export const isAppCompatible = (manifest: Pick<PluginManifest, 'plantao365'>, appVersion: string) =>
  !manifest.plantao365 || satisfiesAppRange(manifest.plantao365, appVersion);

/** `requires` do manifesto com os textos do core e a decisão do administrador. */
export function describeRequires(
  manifest: Pick<PluginManifest, 'requires'>,
  granted: ReadonlySet<string>,
): PluginCoreAccessSummary[] {
  return (manifest.requires ?? []).map((r) => ({
    scope: r.scope,
    label: CORE_ACCESS[r.scope].label,
    description: CORE_ACCESS[r.scope].description,
    reason: r.reason,
    granted: granted.has(r.scope),
  }));
}

// `z.guid()`: a equipe principal tem id fixo (0000...0001), que `z.uuid()` (RFC 4122 estrito) recusa.
const shiftQuery = z.object({ teamId: z.guid(), userId: z.guid().optional() });
const teamId = z.guid();
const localDate = z.iso.date();

/**
 * `ctx.core` do plugin: só ganha o recurso cujo acesso o administrador autorizou. Leituras
 * limitadas ao que a revisão mostrou (plantões publicados; membros sem e-mail e telefone).
 */
export function createCoreContext(
  sql: Sql,
  granted: readonly CoreScope[],
  registerEmailTransport?: (transport: CoreEmailTransport) => void,
): PluginContext['core'] {
  const has = new Set<string>(granted);
  const core: PluginContext['core'] = { granted };
  if (has.has('schedule:read')) {
    core.schedule = {
      async listShifts(q): Promise<CoreShift[]> {
        const range = myShiftsQuerySchema.parse({ from: q.from, to: q.to });
        const rest = shiftQuery.parse({ teamId: q.teamId, userId: q.userId });
        const shifts = await listShiftsInRange(sql, {
          ...range,
          status: 'published',
          teamId: rest.teamId,
          ...(rest.userId && { userId: rest.userId }),
        });
        return shifts.map((s) => ({
          id: s.id,
          scheduleId: s.scheduleId,
          date: s.date,
          dayType: s.dayType,
          hours: s.hours,
          startsAt: s.startsAt,
          endsAt: s.endsAt,
          userId: s.userId,
          userName: s.userName,
        }));
      },
    };
  }
  if (has.has('schedule:import')) {
    core.scheduleImport = {
      analyze: (input) => analyzeImport(sql, input),
      commit: (tx, input) => commitImport(tx as unknown as Sql, input),
    };
  }
  if (has.has('email:transport') && registerEmailTransport) {
    core.email = { registerTransport: registerEmailTransport };
  }
  if (has.has('teams:read')) {
    core.teams = {
      async get(id): Promise<CoreTeam | null> {
        const team = teamId.parse(id);
        const [row] = await sql<CoreTeam[]>`select id, name from teams where id = ${team}`;
        return row ?? null;
      },
    };
  }
  if (has.has('members:read')) {
    const withEmail = has.has('members:email');
    const columns = () => sql`u.id, u.name, u.active,
      m.participates_in_rotation as "participatesInRotation", m.status, m.joined_at::text as "joinedAt"
      ${withEmail ? sql`, u.email` : sql``}`;
    core.members = {
      ...(has.has('members:identity') && {
        async listIdentities(id): Promise<CoreMemberIdentity[]> {
          const team = teamId.parse(id);
          return sql<CoreMemberIdentity[]>`
            select u.id, u.email, u.badge_number as "badgeNumber"
            from users u
            join team_members m on m.user_id = u.id and m.team_id = ${team}
            where not u.is_master and m.status = 'accepted'
            order by lower(u.name), u.id`;
        },
      }),
      async list(id): Promise<CoreMember[]> {
        const team = teamId.parse(id);
        return sql<CoreMember[]>`
          select ${columns()}
          from users u
          join team_members m on m.user_id = u.id and m.team_id = ${team}
          where not u.is_master
          order by lower(u.name), u.id`;
      },
      async listOnRotation(id, date): Promise<CoreMember[]> {
        const team = teamId.parse(id);
        const day = localDate.parse(date);
        return sql<CoreMember[]>`
          select ${columns()}
          from users u
          join team_members m on m.user_id = u.id and m.team_id = ${team}
          where not u.is_master and u.active and m.participates_in_rotation
            and (m.status = 'accepted' or (m.status = 'pending' and coalesce(
              (select include_pending_members from team_parameters where team_id = ${team}), false)))
            and (m.joined_at is null or m.joined_at <= ${day}::date)
          order by lower(u.name), u.id`;
      },
    };
  }
  return core;
}
