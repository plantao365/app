// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { App } from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { permissionsFor } from '../test/permissions';
import { toast } from '../toast/toast-store';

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
  roleId: COORD_ID,
  participatesInRotation: true,
  status: 'accepted',
  joinedAt: null,
};
const bia = { id: '2', name: 'Bia', email: 'bia@x.com', active: true };
const profile = {
  ...ana,
  phone: null,
  badgeNumber: null,
  preferences: { avoidWeekdays: [], maxConsecutiveShifts: null },
  unavailabilities: [],
};

function mockApi(permissions: readonly string[], status = 'accepted') {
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
          permissions,
        }),
      );
    }
    if (url === '/api/teams') return Promise.resolve(json([{ id: 't1', name: 'Infra' }]));
    if (url === '/api/roles' && get) return Promise.resolve(json(ROLES));
    if (url === '/api/teams/t1/members' && get) return Promise.resolve(json([{ ...ana, status }]));
    if (url === '/api/teams/t1/members/1' && get) return Promise.resolve(json(profile));
    if (url === '/api/users') return Promise.resolve(json([{ ...ana }, bia]));
    if (init?.method === 'PUT')
      return Promise.resolve(json({ ...ana, ...JSON.parse(init.body as string) }));
    return Promise.resolve(json([]));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const puts = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls
    .filter((c) => (c[1] as RequestInit | undefined)?.method === 'PUT')
    .map((c) => [c[0], JSON.parse((c[1] as RequestInit).body as string)] as const);

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );

const roleValue = () => (screen.getByLabelText('Papel') as HTMLSelectElement).value;

afterEach(() => {
  cleanup();
  toast.clear();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('papel do membro na equipe', () => {
  it('a listagem mostra e filtra pelo papel cadastrado', async () => {
    mockApi(permissionsFor('admin'));
    renderAt('/teams/t1/members');
    const table = await screen.findByRole('table', { name: 'Membros de Infra' });
    expect(await within(table).findByText('Coordenação')).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText('Papel'), MEMBER_ID);
    expect(screen.getByText('Nenhum registro encontrado para os filtros aplicados.')).toBeTruthy();
  });

  it('quem vê os papéis escolhe entre os cadastrados e envia o roleId', async () => {
    const fetchMock = mockApi(permissionsFor('admin'));
    renderAt('/teams/t1/members/1');
    await screen.findByRole('option', { name: 'Coordenação' });
    expect(roleValue()).toBe(COORD_ID);

    await userEvent.selectOptions(screen.getByLabelText('Papel'), MEMBER_ID);
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(puts(fetchMock)).toHaveLength(1));
    // O rodízio não é deduzido do nome do papel.
    expect(puts(fetchMock)[0]).toEqual([
      '/api/teams/t1/members/1',
      { roleId: MEMBER_ID, participatesInRotation: true, joinedAt: null },
    ]);
    expect(await screen.findByRole('table', { name: 'Membros de Infra' })).toBeTruthy();
  });

  it('vincula um novo membro com o papel cadastrado e o rodízio escolhido', async () => {
    const fetchMock = mockApi(permissionsFor('admin'));
    renderAt('/teams/t1/members/new');
    await userEvent.selectOptions(await screen.findByLabelText('Membro'), '2');
    await screen.findByRole('option', { name: 'Coordenação' });
    await userEvent.selectOptions(screen.getByLabelText('Papel'), COORD_ID);
    await userEvent.click(screen.getByLabelText('Participa do rodízio'));
    await userEvent.click(screen.getByRole('button', { name: 'Vincular' }));
    await waitFor(() => expect(puts(fetchMock)).toHaveLength(1));
    expect(puts(fetchMock)[0]).toEqual([
      '/api/teams/t1/members/2',
      {
        roleId: COORD_ID,
        participatesInRotation: false,
        joinedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      },
    ]);
    expect(await screen.findByRole('table', { name: 'Membros de Infra' })).toBeTruthy();
  });

  it('sem role:view mantém as opções fixas Gestor e Membro', async () => {
    const fetchMock = mockApi(permissionsFor('manager'));
    renderAt('/teams/t1/members/1');
    await screen.findByLabelText('Papel');
    expect(screen.queryByRole('option', { name: 'Coordenação' })).toBeNull();
    expect(screen.getByRole('option', { name: 'Gestor' })).toBeTruthy();
    expect(fetchMock.mock.calls.some((c) => c[0] === '/api/roles')).toBe(false);
  });
});

describe('somente leitura dos membros da equipe', () => {
  const VIEW_ONLY = ['team-member:view'];

  it('a listagem não oferece vínculo nem edição', async () => {
    mockApi(VIEW_ONLY);
    renderAt('/teams/t1/members');
    expect(await screen.findByRole('link', { name: 'Ver Ana' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Vincular membro' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Editar Ana' })).toBeNull();
  });

  it('não oferece reenviar convite', async () => {
    mockApi(VIEW_ONLY, 'pending');
    renderAt('/teams/t1/members');
    expect(await screen.findByRole('link', { name: 'Ver Ana' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Reenviar convite/ })).toBeNull();
  });

  it('o membro abre com campos bloqueados, sem salvar nem desvincular', async () => {
    mockApi(VIEW_ONLY);
    renderAt('/teams/t1/members/1');
    expect(await screen.findByRole('heading', { name: 'Membro da equipe' })).toBeTruthy();
    expect(screen.getByLabelText('Papel').matches(':disabled')).toBe(true);
    expect(screen.getByLabelText('Participa do rodízio').matches(':disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Desvincular' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Voltar' })).toBeTruthy();
  });

  it('a rota de vínculo exige team-member:edit', async () => {
    mockApi(VIEW_ONLY);
    renderAt('/teams/t1/members/new');
    expect(await screen.findByRole('heading', { name: 'Acesso restrito' })).toBeTruthy();
  });
});
