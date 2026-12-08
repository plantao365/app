// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { HolidaysPage } from '../pages/HolidaysPage';
import { BalancePage } from '../pages/BalancePage';
import { ScheduleAdminPage } from '../pages/ScheduleAdminPage';
import { SwapsPage } from '../pages/SwapsPage';
import { Can } from './Can';
import { RequirePermission } from './guards';
import { usePermissions } from './usePermissions';

const auth = vi.hoisted(() => ({ permissions: [] as string[] }));

vi.mock('./AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', name: 'Ana', permissions: auth.permissions },
    status: 'authenticated',
  }),
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.permissions = [];
});

function Probe({ ask }: { ask: Parameters<ReturnType<typeof usePermissions>['can']>[0] }) {
  const { can } = usePermissions();
  return <p>{can(ask) ? 'sim' : 'não'}</p>;
}

describe('usePermissions', () => {
  it('uma permissão exige exatamente ela; uma lista exige ao menos uma', () => {
    auth.permissions = ['swap:view-own'];
    const { rerender } = render(<Probe ask="swap:view-own" />);
    expect(screen.getByText('sim')).toBeTruthy();
    rerender(<Probe ask="swap:view-team" />);
    expect(screen.getByText('não')).toBeTruthy();
    rerender(<Probe ask={['swap:view-team', 'swap:view-own']} />);
    expect(screen.getByText('sim')).toBeTruthy();
    rerender(<Probe ask={['swap:view-team', 'swap:approve']} />);
    expect(screen.getByText('não')).toBeTruthy();
  });

  it('permissão de plugin segue o formato <plugin>.recurso:ação', () => {
    auth.permissions = ['contacts.directory:view'];
    render(<Probe ask="contacts.directory:view" />);
    expect(screen.getByText('sim')).toBeTruthy();
  });

  it('é negado por padrão, sem nenhuma permissão', () => {
    render(<Probe ask="schedule:view" />);
    expect(screen.getByText('não')).toBeTruthy();
  });
});

describe('<Can>', () => {
  it('mostra os filhos com a permissão e o fallback sem ela', () => {
    auth.permissions = ['audit:view'];
    render(
      <>
        <Can permission="audit:view">
          <p>auditoria</p>
        </Can>
        <Can permission="member:create" fallback={<p>sem acesso</p>}>
          <p>cadastro</p>
        </Can>
      </>,
    );
    expect(screen.getByText('auditoria')).toBeTruthy();
    expect(screen.queryByText('cadastro')).toBeNull();
    expect(screen.getByText('sem acesso')).toBeTruthy();
  });
});

describe('RequirePermission', () => {
  const renderGuard = () =>
    render(
      <MemoryRouter initialEntries={['/x']}>
        <Routes>
          <Route element={<RequirePermission permission={['holiday:edit', 'holiday:create']} />}>
            <Route path="x" element={<p>conteúdo</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

  it('libera com qualquer uma das permissões', () => {
    auth.permissions = ['holiday:create'];
    renderGuard();
    expect(screen.getByText('conteúdo')).toBeTruthy();
  });

  it('bloqueia sem nenhuma delas', () => {
    auth.permissions = ['holiday:view'];
    renderGuard();
    expect(screen.getByRole('heading', { name: 'Acesso restrito' })).toBeTruthy();
    expect(screen.queryByText('conteúdo')).toBeNull();
  });
});

describe('botões e abas por permissão', () => {
  const holidays = [{ id: 'h1', date: '2026-12-25', name: 'Natal', scope: 'national' }];

  const renderHolidays = () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json({ items: holidays }))),
    );
    return render(
      <MemoryRouter>
        <HolidaysPage />
      </MemoryRouter>,
    );
  };

  it('feriados: só leitura sem criar nem editar', async () => {
    auth.permissions = ['holiday:view'];
    renderHolidays();
    await screen.findByText('Natal');
    expect(screen.queryByRole('link', { name: 'Novo feriado' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Editar Natal' })).toBeNull();
  });

  it('feriados: com criar e editar mostra o CTA e o Editar', async () => {
    auth.permissions = ['holiday:view', 'holiday:create', 'holiday:edit'];
    renderHolidays();
    await screen.findByText('Natal');
    expect(screen.getByRole('link', { name: 'Novo feriado' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Editar Natal' })).toBeTruthy();
  });

  it('trocas: abas e ações seguem as permissões', async () => {
    const awaiting = {
      id: 's1',
      kind: 'swap',
      status: 'awaiting_approval',
      requesterId: 'x',
      requesterName: 'Bruno',
      counterpartId: 'y',
      counterpartName: 'Caio',
      requesterShift: { id: 'a', date: '2026-03-20', hours: 12, startsAt: null, endsAt: null },
      counterpartShift: { id: 'b', date: '2026-03-25', hours: 12, startsAt: null, endsAt: null },
      note: null,
      decisionReason: null,
      createdAt: '2026-03-01T00:00:00Z',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json({ items: [awaiting] }))),
    );

    auth.permissions = ['swap:view-own'];
    const own = render(<SwapsPage />);
    await screen.findByText('Nenhuma solicitação recebida.');
    expect(screen.queryByRole('tab', { name: 'Aprovação' })).toBeNull();
    own.unmount();

    auth.permissions = ['swap:view-team'];
    const team = render(<SwapsPage />);
    expect(await screen.findByRole('tab', { name: 'Aprovação' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Recebidas' })).toBeNull();
    // Vê a fila da equipe, mas sem swap:approve não decide.
    expect(screen.queryByRole('button', { name: 'Aprovar' })).toBeNull();
    team.unmount();

    auth.permissions = ['swap:view-team', 'swap:approve'];
    render(<SwapsPage />);
    expect(await screen.findByRole('button', { name: 'Aprovar' })).toBeTruthy();
  });

  it('saldo: abas da equipe e dos ajustes só com balance:view-team', async () => {
    // O conteúdo das abas não importa aqui: a API falha e cada aba mostra só o erro.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json({ message: 'falhou' }, 500))),
    );
    auth.permissions = ['balance:view-own'];
    const own = render(
      <MemoryRouter>
        <BalancePage currentYear={2026} />
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { name: 'Saldo de horas' });
    expect(screen.queryByRole('tab')).toBeNull();
    own.unmount();

    auth.permissions = ['balance:view-own', 'balance:view-team'];
    render(
      <MemoryRouter>
        <BalancePage currentYear={2026} />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('tab', { name: 'Equipe' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Ajustes' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Meu saldo' })).toBeTruthy();
  });

  it('escala: cada aba exige a permissão da sua área', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json([]))),
    );
    auth.permissions = ['schedule:create'];
    const only = render(
      <MemoryRouter>
        <ScheduleAdminPage />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Escalas' })).toBeTruthy());
    expect(screen.queryByRole('tab', { name: 'Exceções' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Jornada de trabalho' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Horários dos plantões' })).toBeNull();
    only.unmount();

    auth.permissions = ['schedule:create', 'work-hours:edit', 'shift-exception:edit'];
    render(
      <MemoryRouter>
        <ScheduleAdminPage />
      </MemoryRouter>,
    );
    for (const name of ['Escalas', 'Horários dos plantões', 'Exceções', 'Jornada de trabalho']) {
      expect(await screen.findByRole('tab', { name })).toBeTruthy();
    }
    await userEvent.click(screen.getByRole('tab', { name: 'Exceções' }));
    expect(screen.getByRole('tab', { name: 'Exceções' }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });
});
