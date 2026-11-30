// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { AuthProvider } from '../auth/AuthContext';
import { permissionsFor, type TestRole } from '../test/permissions';
import { toast } from '../toast/toast-store';
import { TeamMembersPanel } from './TeamMembersPanel';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const MEMBER_ID = '10000000-0000-4000-8000-000000000004';
const COORD_ID = '20000000-0000-4000-8000-000000000001';
const ROLES = [
  { id: '10000000-0000-4000-8000-000000000003', name: 'Gestor', systemKey: null },
  { id: MEMBER_ID, name: 'Membro', systemKey: null },
  { id: COORD_ID, name: 'Coordenação', systemKey: null },
];
const ana = {
  id: '1',
  name: 'Ana',
  email: 'ana@x.com',
  active: true,
  role: 'member',
  roleId: MEMBER_ID,
  participatesInRotation: true,
};
const bia = { id: '2', name: 'Bia', email: 'bia@x.com', active: true };

function mockApi(as: TestRole) {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const get = !init?.method || init.method === 'GET';
    if (url === '/auth/me') {
      return Promise.resolve(
        json({
          id: 'u1',
          email: 'a@b.c',
          name: 'Ana',
          isMaster: false,
          activeRole: { id: 'r', name: 'Admin' },
          permissions: permissionsFor(as),
        }),
      );
    }
    if (url === '/api/roles' && get) return Promise.resolve(json(ROLES));
    if (url === '/api/teams/t1/members' && get) return Promise.resolve(json([ana]));
    if (url === '/api/users') return Promise.resolve(json([{ ...ana }, bia]));
    if (init?.method === 'PUT')
      return Promise.resolve(json({ ...ana, ...JSON.parse(init.body as string) }));
    return Promise.resolve(json({}));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const puts = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls
    .filter((c) => (c[1] as RequestInit | undefined)?.method === 'PUT')
    .map((c) => [c[0], JSON.parse((c[1] as RequestInit).body as string)] as const);

const renderPanel = () =>
  render(
    <MemoryRouter>
      <AuthProvider>
        <TeamMembersPanel teamId="t1" teamName="Infra" />
      </AuthProvider>
    </MemoryRouter>,
  );

afterEach(() => {
  cleanup();
  toast.clear();
  vi.unstubAllGlobals();
});

describe('papel do membro na equipe', () => {
  it('quem vê os papéis escolhe entre os cadastrados e envia o roleId', async () => {
    const fetchMock = mockApi('admin');
    const user = userEvent.setup();
    renderPanel();
    const select = await screen.findByLabelText('Papel de Ana em Infra');
    await waitFor(() =>
      expect(screen.getAllByRole('option', { name: 'Coordenação' }).length).toBeGreaterThan(0),
    );
    expect((select as HTMLSelectElement).value).toBe(MEMBER_ID);

    await user.selectOptions(select, COORD_ID);
    await waitFor(() => expect(puts(fetchMock)).toHaveLength(1));
    // O rodízio não é deduzido do nome do papel: só o roleId vai no corpo.
    expect(puts(fetchMock)[0]).toEqual(['/api/teams/t1/members/1', { roleId: COORD_ID }]);
  });

  it('vincula um novo membro com o papel cadastrado e o rodízio escolhido', async () => {
    const fetchMock = mockApi('admin');
    const user = userEvent.setup();
    renderPanel();
    await user.selectOptions(await screen.findByLabelText('Adicionar membro a Infra'), '2');
    await waitFor(() =>
      expect(screen.getAllByRole('option', { name: 'Coordenação' }).length).toBeGreaterThan(0),
    );
    await user.selectOptions(screen.getByLabelText('Papel do novo membro'), COORD_ID);
    await user.click(screen.getByLabelText('Novo membro participa do rodízio'));
    await user.click(screen.getByRole('button', { name: 'Vincular a Infra' }));
    await waitFor(() => expect(puts(fetchMock)).toHaveLength(1));
    expect(puts(fetchMock)[0]).toEqual([
      '/api/teams/t1/members/2',
      { roleId: COORD_ID, participatesInRotation: false },
    ]);
  });

  it('sem role:view mantém as opções fixas Gestor e Membro', async () => {
    const fetchMock = mockApi('manager');
    renderPanel();
    await screen.findByLabelText('Papel de Ana em Infra');
    expect(screen.queryByRole('option', { name: 'Coordenação' })).toBeNull();
    expect(screen.getAllByRole('option', { name: 'Gestor' }).length).toBeGreaterThan(0);
    expect(fetchMock.mock.calls.some((c) => c[0] === '/api/roles')).toBe(false);
  });
});
