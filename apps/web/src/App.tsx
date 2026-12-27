import { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { api } from './api/client';
import { ACCESS } from './auth/access';
import { RequireAuth, RequirePermission } from './auth/guards';
import { ConsentPage } from './oauth/ConsentPage';
import { pendingOAuthRequest } from './oauth/pending';
import { usePermissions } from './auth/usePermissions';
import { firstAllowedPath } from './layout/nav';
import { Layout } from './layout/Layout';
import { AuditPage } from './pages/AuditPage';
import { ApiTokenForm } from './api-tokens/ApiTokenForm';
import { AdjustmentForm } from './balance/AdjustmentForm';
import { BalancePage } from './pages/BalancePage';
import { MemberExceptionForm } from './exceptions/MemberExceptionForm';
import { VacationForm } from './exceptions/VacationForm';
import { VacationsPage } from './exceptions/VacationsPage';
import { LoginPage } from './pages/LoginPage';
import { HolidayForm } from './holidays/HolidayForm';
import { HolidaysPage } from './pages/HolidaysPage';
import { HomePage } from './pages/HomePage';
import { InvitationsPage } from './pages/InvitationsPage';
import { ScheduleAdminPage } from './pages/ScheduleAdminPage';
import { SettingsPage } from './pages/SettingsPage';
import { ParameterForm } from './settings/ParameterForm';
import { ScheduleCsvExport } from './schedule-admin/ScheduleCsvExport';
import { ScheduleEditorPage } from './schedule-admin/ScheduleEditorPage';
import { ScheduleGenerateForm } from './schedule-admin/ScheduleGenerateForm';
import { ShiftEditForm } from './schedule-admin/ShiftEditForm';
import { ShiftExceptionForm } from './schedule-admin/ShiftExceptionForm';
import { ShiftTimeForm } from './schedule-admin/ShiftTimeForm';
import { WorkHoursForm } from './schedule-admin/WorkHoursForm';
import { MemberForm } from './members/MemberForm';
import { MembersPage } from './pages/MembersPage';
import { MySchedulePage } from './pages/MySchedulePage';
import { NotFoundPage } from './pages/pages';
import { PluginRoutes } from './plugins/PluginRoutes';
import { PLUGIN_STORE_ENABLED } from './plugins-admin/paths';
import { PluginForm } from './plugins-admin/PluginForm';
import { PluginUploadForm } from './plugins-admin/PluginUploadForm';
import { StorePluginForm } from './plugins-admin/StorePluginForm';
import { PluginsPage } from './pages/PluginsPage';
import { PermissionsList } from './roles-admin/PermissionsList';
import { RoleForm } from './roles-admin/RoleForm';
import { RolesList } from './roles-admin/RolesList';
import { ProfilePage } from './pages/ProfilePage';
import { SwapsPage } from './pages/SwapsPage';
import { TeamSchedulePage } from './pages/TeamSchedulePage';
import { TeamsPage } from './pages/TeamsPage';
import { TeamForm } from './team/TeamForm';
import { TeamMemberForm } from './team/TeamMemberForm';
import { TeamMembersList } from './team/TeamMembersList';

/** Rotas antigas em português: mantêm vivos links de e-mails já enviados e favoritos. */
const LEGACY_PATHS: Record<string, string> = {
  'minha-escala': '/my-schedule',
  escala: '/schedule',
  trocas: '/swaps',
  saldo: '/balance',
  perfil: '/profile',
  equipe: '/members',
  ferias: '/vacations',
  'ferias-coletivas': '/vacations',
  'gerenciar-escala': '/schedule-admin',
  feriados: '/holidays',
  auditoria: '/audit',
};

/** Rota inicial: convite pendente primeiro; senão, a primeira tela do menu que se pode abrir. */
function InitialRoute() {
  const { can } = usePermissions();
  // Quem tem convite pendente responde a ele antes de seguir (link do convite ou login).
  const [pending, setPending] = useState<boolean | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    api
      .get<unknown[]>('/api/me/invitations', controller.signal)
      .then((list) => setPending(list.length > 0))
      .catch(() => {
        if (!controller.signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, []);
  // Login iniciado por uma autorização OAuth: volta para o consentimento.
  const oauthRequest = pendingOAuthRequest();
  if (oauthRequest) {
    return <Navigate to={`/oauth/consent?request=${encodeURIComponent(oauthRequest)}`} replace />;
  }
  if (pending === null) return null;
  if (pending) return <Navigate to="/invitations" replace />;
  return <Navigate to={firstAllowedPath(can)} replace />;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/oauth/consent" element={<ConsentPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<Layout />}>
          <Route index element={<InitialRoute />} />
          <Route path="home" element={<HomePage />} />
          <Route path="invitations" element={<InvitationsPage />} />
          {/* Telas dos plugins: o papel de cada rota é checado em PluginRoutes. */}
          <Route path="ext/:pluginId/*" element={<PluginRoutes />} />
          <Route element={<RequirePermission permission={ACCESS.calendar} />}>
            <Route path="schedule" element={<TeamSchedulePage />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.mySchedule} />}>
            <Route path="my-schedule" element={<MySchedulePage />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.swaps} />}>
            <Route path="swaps" element={<SwapsPage />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.balance} />}>
            <Route path="balance" element={<BalancePage />} />
          </Route>
          <Route element={<RequirePermission permission="balance-adjustment:create" />}>
            <Route path="balance/adjustments/new" element={<AdjustmentForm />} />
            <Route path="balance/adjustments/:id" element={<AdjustmentForm />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.profile} />}>
            <Route path="profile" element={<ProfilePage />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.ownUnavailabilityForm} />}>
            <Route path="profile/exceptions/new" element={<MemberExceptionForm />} />
            <Route path="profile/exceptions/:id" element={<MemberExceptionForm />} />
          </Route>
          <Route element={<RequirePermission permission="api-token:create" />}>
            <Route path="profile/api-tokens/new" element={<ApiTokenForm />} />
          </Route>
          <Route element={<RequirePermission permission="api-token:view" />}>
            <Route path="profile/api-tokens/:id" element={<ApiTokenForm />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.teams} />}>
            <Route path="teams" element={<TeamsPage />} />
          </Route>
          <Route element={<RequirePermission permission="team:create" />}>
            <Route path="teams/new" element={<TeamForm />} />
          </Route>
          <Route element={<RequirePermission permission="team:edit" />}>
            <Route path="teams/:id" element={<TeamForm />} />
          </Route>
          <Route element={<RequirePermission permission="team-member:view" />}>
            <Route path="teams/:id/members" element={<TeamMembersList />} />
            <Route path="teams/:id/members/:userId" element={<TeamMemberForm />} />
          </Route>
          <Route element={<RequirePermission permission="team-member:edit" />}>
            <Route path="teams/:id/members/new" element={<TeamMemberForm />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.members} />}>
            <Route path="members" element={<MembersPage />} />
          </Route>
          <Route element={<RequirePermission permission="member:create" />}>
            <Route path="members/new" element={<MemberForm />} />
          </Route>
          <Route element={<RequirePermission permission="member:edit" />}>
            <Route path="members/:id" element={<MemberForm />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.vacations} />}>
            <Route path="vacations" element={<VacationsPage />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.vacationForm} />}>
            <Route path="vacations/new" element={<VacationForm />} />
            <Route path="vacations/:id" element={<VacationForm />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.scheduleAdmin} />}>
            <Route path="schedule-admin" element={<ScheduleAdminPage />} />
          </Route>
          <Route element={<RequirePermission permission="schedule:create" />}>
            <Route path="schedule-admin/schedules/new" element={<ScheduleGenerateForm />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.scheduleEditor} />}>
            <Route path="schedule-admin/schedules/:id" element={<ScheduleEditorPage />} />
            <Route path="schedule-admin/schedules/:id/export" element={<ScheduleCsvExport />} />
          </Route>
          <Route element={<RequirePermission permission="schedule:edit" />}>
            <Route
              path="schedule-admin/schedules/:id/shifts/:shiftId"
              element={<ShiftEditForm />}
            />
          </Route>
          <Route element={<RequirePermission permission="work-hours:edit" />}>
            <Route path="schedule-admin/shift-times/new" element={<ShiftTimeForm />} />
            <Route path="schedule-admin/shift-times/:key" element={<ShiftTimeForm />} />
            <Route path="schedule-admin/work-hours/new" element={<WorkHoursForm />} />
            <Route path="schedule-admin/work-hours/:position" element={<WorkHoursForm />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.shiftExceptions} />}>
            <Route path="schedule-admin/exceptions/new" element={<ShiftExceptionForm />} />
            <Route path="schedule-admin/exceptions/:date" element={<ShiftExceptionForm />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.holidays} />}>
            <Route path="holidays" element={<HolidaysPage />} />
          </Route>
          <Route element={<RequirePermission permission="holiday:create" />}>
            <Route path="holidays/new" element={<HolidayForm />} />
          </Route>
          <Route element={<RequirePermission permission="holiday:edit" />}>
            <Route path="holidays/:id" element={<HolidayForm />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.audit} />}>
            <Route path="audit" element={<AuditPage />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.parameters} />}>
            <Route path="settings" element={<SettingsPage />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.parameterEdit} />}>
            <Route path="settings/parameters/:key" element={<ParameterForm />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.plugins} />}>
            <Route path="plugins" element={<PluginsPage />} />
            <Route path="plugins/:id" element={<PluginForm />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.pluginInstall} />}>
            <Route path="plugins/upload" element={<PluginUploadForm />} />
            <Route path="plugins/:id/update" element={<PluginUploadForm />} />
            {PLUGIN_STORE_ENABLED && (
              <Route path="plugins/store/:id" element={<StorePluginForm />} />
            )}
          </Route>
          <Route element={<RequirePermission permission={ACCESS.roles} />}>
            <Route path="roles" element={<RolesList />} />
            <Route path="permissions" element={<PermissionsList />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.roleCreate} />}>
            <Route path="roles/new" element={<RoleForm />} />
          </Route>
          <Route element={<RequirePermission permission={ACCESS.roles} />}>
            <Route path="roles/:id" element={<RoleForm />} />
          </Route>
          {Object.entries(LEGACY_PATHS).map(([from, to]) => (
            <Route key={from} path={from} element={<Navigate to={to} replace />} />
          ))}
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
