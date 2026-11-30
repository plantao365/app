import { PageTitle } from '../team/PageTitle';
import { usePermissions } from '../auth/usePermissions';
import { UnavailabilityList } from './UnavailabilityList';

export function VacationsPage() {
  const { can } = usePermissions();
  if (!can('unavailability:view-team')) {
    return (
      <p className="alert" role="alert">
        Você não tem permissão para gerenciar férias.
      </p>
    );
  }
  return (
    <>
      <PageTitle>Férias</PageTitle>
      <UnavailabilityList mode="vacations" />
    </>
  );
}
