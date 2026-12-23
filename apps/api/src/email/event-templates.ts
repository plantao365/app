import { formatDate, formatDateRange, formatHours } from './format.js';
import { renderEmail, type EmailContent, type RenderedEmail } from './templates.js';

export interface ScheduleGeneratedEmailInput {
  startDate: string;
  endDate: string;
  actorName: string;
  teamName: string;
  shifts: number;
  unassignedDates: number;
  appUrl?: string | undefined;
}

/** Aviso aos demais gestores: nova escala em rascunho, ainda não visível aos membros. */
export function renderScheduleGeneratedEmail(input: ScheduleGeneratedEmailInput): RenderedEmail {
  const period = formatDateRange(input.startDate, input.endDate);
  const lines = [`Equipe: ${input.teamName}`, `Plantões gerados: ${input.shifts}`];
  if (input.unassignedDates > 0) lines.push(`Dias sem responsável: ${input.unassignedDates}`);
  return renderEmail({
    subject: `Escala em rascunho: ${period}`,
    badge: { label: 'Rascunho', tone: 'info' },
    paragraphs: [
      `${input.actorName} gerou a escala de ${period}. Ela está em rascunho e só ficará visível aos membros após a publicação.`,
      ...(input.unassignedDates > 0
        ? ['Há dias sem responsável: revise a escala antes de publicá-la.']
        : []),
    ],
    lines,
    ...(input.appUrl ? { action: { label: 'Revisar a escala', url: input.appUrl } } : {}),
  });
}

export interface BalanceAdjustedEmailInput {
  /** Data local AAAA-MM-DD do ajuste. */
  date: string;
  /** Horas do ajuste; positivas creditam, negativas debitam. */
  hours: number;
  reason: string;
  appUrl?: string | undefined;
}

/** Aviso ao membro: o gestor lançou um ajuste manual no saldo de horas. */
export function renderBalanceAdjustedEmail(input: BalanceAdjustedEmailInput): RenderedEmail {
  const credit = input.hours >= 0;
  const amount = formatHours(Math.abs(input.hours));
  return renderEmail({
    subject: `Ajuste no seu saldo de horas: ${credit ? '+' : '-'}${amount}`,
    badge: { label: credit ? 'Crédito' : 'Débito', tone: credit ? 'success' : 'warning' },
    paragraphs: [
      credit
        ? `O gestor registrou um crédito de ${amount} no seu saldo de horas.`
        : `O gestor registrou um débito de ${amount} no seu saldo de horas.`,
      `Motivo: ${input.reason}`,
    ],
    lines: [`Data de referência: ${formatDate(input.date)}`],
    ...(input.appUrl ? { action: { label: 'Ver meu saldo', url: input.appUrl } } : {}),
  });
}

export type TeamMemberEmailKind = 'invited' | 'added' | 'updated' | 'removed';

export interface TeamMemberEmailInput {
  kind: TeamMemberEmailKind;
  teamName: string;
  role: 'manager' | 'member';
  participatesInRotation: boolean;
  appUrl?: string | undefined;
}

/** Aviso ao usuário: vínculo, mudança de perfil ou desligamento de uma equipe. */
export function renderTeamMemberEmail(input: TeamMemberEmailInput): RenderedEmail {
  const roleText = { manager: 'gestor', member: 'membro' }[input.role];
  const lines = [`Equipe: ${input.teamName}`];
  if (input.kind !== 'removed') {
    lines.push(
      `Perfil: ${roleText}`,
      input.participatesInRotation
        ? 'Você participa do rodízio de plantões.'
        : 'Você não participa do rodízio de plantões.',
    );
  }
  const copy: { subject: string; badge: EmailContent['badge']; text: string } = {
    invited: {
      subject: `Convite para a equipe ${input.teamName}`,
      badge: { label: 'Convite', tone: 'info' as const },
      text: `Você foi convidado para a equipe ${input.teamName}. Entre no Plantão365 para aceitar ou recusar o convite.`,
    },
    added: {
      subject: `Você foi adicionado à equipe ${input.teamName}`,
      badge: { label: 'Nova equipe', tone: 'info' as const },
      text: `Você foi adicionado à equipe ${input.teamName}.`,
    },
    updated: {
      subject: `Seu perfil na equipe ${input.teamName} foi atualizado`,
      badge: { label: 'Perfil atualizado', tone: 'info' as const },
      text: `Seu perfil na equipe ${input.teamName} foi atualizado.`,
    },
    removed: {
      subject: `Você foi removido da equipe ${input.teamName}`,
      badge: { label: 'Equipe removida', tone: 'warning' as const },
      text: `Você foi removido da equipe ${input.teamName} e não receberá mais plantões dela.`,
    },
  }[input.kind];
  return renderEmail({
    subject: copy.subject,
    badge: copy.badge,
    paragraphs: [copy.text],
    lines,
    ...(input.appUrl && input.kind !== 'removed'
      ? {
          action: {
            label: input.kind === 'invited' ? 'Responder ao convite' : 'Abrir o Plantão365',
            url: input.appUrl,
          },
        }
      : {}),
  });
}

export interface UserStatusEmailInput {
  name: string;
  active: boolean;
  appUrl?: string | undefined;
}

/** Aviso ao usuário: acesso desativado ou reativado pelo gestor. */
export function renderUserStatusEmail(input: UserStatusEmailInput): RenderedEmail {
  if (input.active) {
    return renderEmail({
      subject: 'Seu acesso ao Plantão365 foi reativado',
      badge: { label: 'Acesso reativado', tone: 'success' },
      paragraphs: [
        `Olá, ${input.name}. Seu acesso ao Plantão365 foi reativado.`,
        'Entre com sua conta corporativa para consultar a escala.',
      ],
      ...(input.appUrl ? { action: { label: 'Entrar no Plantão365', url: input.appUrl } } : {}),
    });
  }
  return renderEmail({
    subject: 'Seu acesso ao Plantão365 foi desativado',
    badge: { label: 'Acesso desativado', tone: 'danger' },
    paragraphs: [
      `Olá, ${input.name}. Seu acesso ao Plantão365 foi desativado e você não receberá novas notificações.`,
      'Em caso de dúvida, procure o gestor da sua equipe.',
    ],
  });
}

export interface ScheduleImpactEmailInput {
  source:
    | 'member_exception'
    | 'collective_vacation'
    | 'member_rotation'
    | 'holiday'
    | 'shift_times'
    | 'shift_exception'
    | 'plugin';
  teamName: string;
  /** Quem fez a alteração. */
  actorName: string;
  /** Membro da exceção (só `member_exception`). */
  memberName?: string | undefined;
  start?: string | undefined;
  end?: string | undefined;
  /** A alteração foi uma exclusão. */
  removed?: boolean | undefined;
  /** Datas (AAAA-MM-DD) com plantão publicado afetado. */
  dates: string[];
  shifts: number;
  appUrl?: string | undefined;
}

const MAX_IMPACT_DATES = 15;

/** Datas em dd/MM/yyyy, sem repetição, limitadas a `MAX_IMPACT_DATES` linhas. */
function dateLines(dates: string[]): string[] {
  const unique = [...new Set(dates)].sort();
  const shown = unique.slice(0, MAX_IMPACT_DATES).map(formatDate);
  if (unique.length > shown.length) shown.push(`e mais ${unique.length - shown.length} data(s)`);
  return shown;
}

function impactCause(i: ScheduleImpactEmailInput): string {
  const period = i.start && i.end ? ` (${formatDateRange(i.start, i.end)})` : '';
  switch (i.source) {
    case 'member_exception':
      return i.removed
        ? `${i.actorName} removeu uma exceção de disponibilidade de ${i.memberName ?? 'um membro'}${period}.`
        : `${i.memberName ?? 'Um membro'} teve uma exceção de disponibilidade registrada${period} por ${i.actorName}.`;
    case 'collective_vacation':
      return i.removed
        ? `${i.actorName} removeu férias coletivas${period}.`
        : `${i.actorName} cadastrou ou alterou férias coletivas${period}.`;
    case 'member_rotation':
      return `${i.actorName} tirou ${i.memberName ?? 'um membro'} do rodízio da equipe, mas ${i.memberName ?? 'o membro'} ainda tem plantões publicados.`;
    case 'holiday':
      return `${i.actorName} cadastrou, alterou ou removeu um feriado.`;
    case 'shift_times':
      return `${i.actorName} alterou os horários dos plantões da equipe.`;
    case 'shift_exception':
      return `${i.actorName} alterou ou removeu uma exceção de horário de plantão.`;
    case 'plugin':
      return `${i.actorName} fez uma alteração em uma extensão que atinge datas da escala.`;
  }
}

/**
 * Aviso ao gestor: uma alteração de cadastro (férias, exceção, feriado, horário) atinge plantões
 * de escala já publicada e a escala precisa ser recalculada ou ajustada.
 */
export function renderScheduleImpactEmail(input: ScheduleImpactEmailInput): RenderedEmail {
  const count = input.shifts === 1 ? '1 plantão publicado' : `${input.shifts} plantões publicados`;
  return renderEmail({
    subject: `Escala publicada precisa de revisão: ${input.teamName}`,
    badge: { label: 'Atenção', tone: 'warning' },
    paragraphs: [
      impactCause(input),
      `A alteração atinge ${count} da equipe ${input.teamName}. Recalcule ou ajuste a escala.`,
      'Datas afetadas:',
    ],
    lines: dateLines(input.dates),
    ...(input.appUrl ? { action: { label: 'Revisar a escala', url: input.appUrl } } : {}),
  });
}

export interface PendingConflictsEmailInput {
  teamName: string;
  /** Datas (AAAA-MM-DD) com plantão publicado em conflito. */
  dates: string[];
  shifts: number;
  appUrl?: string | undefined;
}

/** Aviso a quem acabou de aceitar o convite: conflitos que surgiram antes do aceite. */
export function renderPendingConflictsEmail(input: PendingConflictsEmailInput): RenderedEmail {
  const count =
    input.shifts === 1
      ? '1 plantão publicado em conflito'
      : `${input.shifts} plantões publicados em conflito`;
  return renderEmail({
    subject: `Escala publicada tem conflitos pendentes: ${input.teamName}`,
    badge: { label: 'Atenção', tone: 'warning' },
    paragraphs: [
      `A equipe ${input.teamName} tem ${count}. Recalcule ou ajuste a escala.`,
      'Datas afetadas:',
    ],
    lines: dateLines(input.dates),
    ...(input.appUrl ? { action: { label: 'Revisar a escala', url: input.appUrl } } : {}),
  });
}
