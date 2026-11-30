import { STATUS_OPTIONS } from './team-member-types';
import type { InvitationStatus } from './team-member-types';
import './teams.css';

/** ✓ aceito, ✗ recusado, … pendente: situação do convite de um membro na equipe. */
export function InvitationStatusBadge({ status }: { status: InvitationStatus }) {
  const option = STATUS_OPTIONS.find((o) => o.value === status)!;
  return (
    <span className={`invite-status invite-status--${status}`}>
      <span aria-hidden="true">{option.icon}</span> {option.label}
    </span>
  );
}
