// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { permissionsFor } from '../test/permissions';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { App } from '../App';
import { AuthProvider } from '../auth/AuthContext';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const me = {
  id: '1',
  email: 'a@b.c',
  name: 'Ana Souza',
  activeRole: { id: 'r', name: 'Gestor' },
  permissions: permissionsFor('manager'),
  phone: null,
  participatesInRotation: true,
  remindersEnabled: true,
  isMaster: false,
};

interface TeamRow {
  id: string;
  name: string;
  dashboardUrl?: string | null;
  avatar?: string | null;
  managers?: string[];
  managerProfiles?: { id: string; name: string; pending: boolean }[];
}

const infra: TeamRow = {
  id: 't1',
  name: 'Infra',
  dashboardUrl: 'https://grafana.x/d/1',
  managerProfiles: [
    { id: '1', name: 'Ana Souza', pending: false },
    { id: '3', name: 'Caio Dias', pending: false },
  ],
};
const dados: TeamRow = { id: 't2', name: 'Dados' };
const ana = {
  id: '1',
  name: 'Ana Souza',
  email: 'a@b.c',
  active: true,
  role: 'manager',
  participatesInRotation: false,
  status: 'accepted',
  joinedAt: null,
};
const bia = {
  id: '2',
  name: 'Bia Lima',
  email: 'b@b.c',
  active: true,
  role: 'member',
  participatesInRotation: true,
  status: 'accepted',
  joinedAt: null,
};

type Handler = (url: string, init?: RequestInit) => Response | undefined;

function renderAt(path: string, teams: TeamRow[], extra: Handler = () => undefined) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      if (url === '/auth/me') return Promise.resolve(json(me));
      const custom = extra(url, init);
      if (custom) return Promise.resolve(custom);
      if (url === '/api/teams' && (!init?.method || init.method === 'GET'))
        return Promise.resolve(json(teams));
      return Promise.resolve(json([]));
    }),
  );
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

const calls = (method: string) =>
  (fetch as unknown as { mock: { calls: [string, RequestInit | undefined][] } }).mock.calls.filter(
    ([, init]) => init?.method === method,
  );

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('listagem de equipes', () => {
  it('mostra as equipes com Editar por linha e contagem', async () => {
    renderAt('/teams', [infra, dados]);
    const table = await screen.findByRole('table', { name: 'Equipes' });
    expect(within(table).getByText('Infra')).toBeTruthy();
    expect(within(table).getByRole('link', { name: 'Editar Dados' }).getAttribute('href')).toBe(
      '/teams/t2',
    );
    expect(within(table).getByRole('link', { name: 'Membros de Infra' }).getAttribute('href')).toBe(
      '/teams/t1/members',
    );
    expect(screen.getByRole('link', { name: 'Nova equipe' }).getAttribute('href')).toBe(
      '/teams/new',
    );
    expect(screen.getByText('2 de 2 registros')).toBeTruthy();
    expect(within(table).getByText('Ana Souza')).toBeTruthy();
    expect(within(table).getByText('Caio Dias')).toBeTruthy();
    expect(table.querySelector('img[src="/api/users/3/photo"]')).toBeTruthy();
    expect(within(table).getByText('Sem gestor')).toBeTruthy();
  });

  it('mostra o gestor com convite pendente e o encontra na busca', async () => {
    const rita = { id: '9', name: 'Rita Melo', pending: true };
    renderAt('/teams', [infra, { ...dados, managerProfiles: [rita] }]);
    const table = await screen.findByRole('table', { name: 'Equipes' });
    expect(within(table).getByText('Rita Melo')).toBeTruthy();
    expect(within(table).getByRole('img', { name: 'Convite pendente' })).toBeTruthy();
    expect(within(table).queryByText('Sem gestor')).toBeNull();

    await userEvent.type(screen.getByRole('searchbox'), 'rita');
    expect(screen.getByText('1 de 1 registro (2 sem filtro)')).toBeTruthy();
  });

  it('busca também pelo nome do gestor', async () => {
    renderAt('/teams', [infra, dados]);
    await screen.findByRole('table', { name: 'Equipes' });
    await userEvent.type(screen.getByRole('searchbox'), 'caio');
    expect(screen.getByText('1 de 1 registro (2 sem filtro)')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Editar Infra' })).toBeTruthy();
  });

  it('busca sem acento e caixa, filtra por dashboard e limpa os filtros', async () => {
    renderAt('/teams', [infra, dados, { id: 't3', name: 'Operações' }]);
    await screen.findByRole('table', { name: 'Equipes' });

    await userEvent.type(screen.getByRole('searchbox'), 'OPERACOES');
    expect(screen.getByText('1 de 1 registro (3 sem filtro)')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Editar Infra' })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    await userEvent.selectOptions(screen.getByLabelText('Dashboard'), 'with');
    expect(screen.getByText('1 de 1 registro (3 sem filtro)')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Editar Infra' })).toBeTruthy();

    await userEvent.type(screen.getByRole('searchbox'), 'zzz');
    expect(screen.getByText('Nenhum registro encontrado para os filtros aplicados.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(screen.getByText('3 de 3 registros')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).toBeNull();
  });

  it('sem equipes mostra o estado vazio com o CTA e sem filtros', async () => {
    renderAt('/teams', []);
    await screen.findByText('Nenhuma equipe cadastrada. Crie a primeira equipe.');
    expect(screen.getAllByRole('link', { name: 'Nova equipe' })).toHaveLength(1);
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});

describe('formulário de equipe', () => {
  it('cria equipe e volta à listagem', async () => {
    const teams = [infra];
    renderAt('/teams/new', teams, (url, init) => {
      if (url === '/api/teams' && init?.method === 'POST') {
        const created = { ...dados, ...JSON.parse(String(init.body)) } as TeamRow;
        teams.push(created);
        return json(created, 201);
      }
      return undefined;
    });
    await userEvent.type(await screen.findByLabelText('Nome da equipe'), 'Dados');
    await userEvent.type(screen.getByLabelText('URL do dashboard'), 'https://grafana.x/d/2');
    await userEvent.click(screen.getByRole('button', { name: 'Ícone 🚀' }));
    expect(screen.queryByRole('button', { name: 'Excluir' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByRole('table', { name: 'Equipes' })).toBeTruthy();
    expect(JSON.parse(String(calls('POST')[0]?.[1]?.body))).toEqual({
      name: 'Dados',
      dashboardUrl: 'https://grafana.x/d/2',
      avatar: '🚀',
    });
    expect(screen.getByRole('link', { name: 'Editar Dados' })).toBeTruthy();
  });

  it('valida nome obrigatório e URL do dashboard sem enviar', async () => {
    renderAt('/teams/new', [infra]);
    await userEvent.click(await screen.findByRole('button', { name: 'Salvar' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Informe o nome da equipe.');

    await userEvent.type(screen.getByLabelText('Nome da equipe'), 'Dados');
    await userEvent.type(screen.getByLabelText('URL do dashboard'), 'grafana');
    expect(screen.getByRole('alert').textContent).toContain('URL válida');
    expect((screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(calls('POST')).toHaveLength(0);
  });

  it('edita equipe existente e volta à listagem', async () => {
    renderAt('/teams/t1', [infra], (url, init) => {
      if (url === '/api/teams/t1' && init?.method === 'PATCH') {
        return json({ ...infra, ...JSON.parse(String(init.body)) });
      }
      return undefined;
    });
    const name = await screen.findByLabelText('Nome da equipe');
    expect((name as HTMLInputElement).value).toBe('Infra');
    await userEvent.clear(name);
    await userEvent.type(name, 'Infra Cloud');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByRole('table', { name: 'Equipes' })).toBeTruthy();
    expect(JSON.parse(String(calls('PATCH')[0]?.[1]?.body))).toEqual({
      name: 'Infra Cloud',
      dashboardUrl: 'https://grafana.x/d/1',
      avatar: null,
    });
    expect(screen.getByRole('link', { name: 'Editar Infra Cloud' })).toBeTruthy();
  });

  it('exclui só após confirmar e o cancelamento não exclui', async () => {
    renderAt('/teams/t1', [infra, dados], (url, init) =>
      url === '/api/teams/t1' && init?.method === 'DELETE'
        ? new Response(null, { status: 204 })
        : undefined,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir' }));
    const dialog = screen.getByRole('dialog');
    expect(calls('DELETE')).toHaveLength(0);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls('DELETE')).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Excluir' }),
    );
    expect(await screen.findByRole('table', { name: 'Equipes' })).toBeTruthy();
    expect(calls('DELETE')).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Editar Infra' })).toBeNull();
  }, 15000);

  it('equipe inexistente mostra mensagem com volta à listagem', async () => {
    renderAt('/teams/nope', [infra]);
    expect((await screen.findByRole('alert')).textContent).toBe('Equipe não encontrada.');
    expect(screen.getByRole('link', { name: 'Voltar para a listagem' })).toBeTruthy();
  });

  it('Cancelar volta à listagem sem salvar', async () => {
    renderAt('/teams/t1', [infra]);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(await screen.findByRole('table', { name: 'Equipes' })).toBeTruthy();
    expect(calls('PATCH')).toHaveLength(0);
  });
});

const profileOf = (m: typeof ana) => ({
  ...m,
  phone: null,
  badgeNumber: null,
  preferences: { avoidWeekdays: [], maxConsecutiveShifts: null },
  unavailabilities: [],
});

/** Backend em memória dos membros da equipe t1 (listagem, perfil, vínculo e desvínculo). */
function membersBackend(initial: (typeof ana)[], extra: Handler = () => undefined): Handler {
  let members = initial;
  return (url, init) => {
    const custom = extra(url, init);
    if (custom) return custom;
    const one = /^\/api\/teams\/t1\/members\/(\d+)$/.exec(url);
    if (one && init?.method === 'PUT') {
      const body = JSON.parse(String(init.body)) as Partial<typeof ana>;
      const base = [ana, bia].find((u) => u.id === one[1])!;
      const saved = { ...(members.find((m) => m.id === one[1]) ?? base), ...body };
      members = [...members.filter((m) => m.id !== one[1]), saved];
      return json(saved);
    }
    if (one && init?.method === 'DELETE') {
      members = members.filter((m) => m.id !== one[1]);
      return new Response(null, { status: 204 });
    }
    if (one) {
      const found = members.find((m) => m.id === one[1]);
      return found ? json(profileOf(found)) : json({ error: 'not_found' }, 404);
    }
    if (url === '/api/teams/t1/members') return json(members);
    if (url === '/api/users') return json([ana, bia]);
    return undefined;
  };
}

describe('listagem de membros da equipe', () => {
  it('abre a partir do formulário da equipe', async () => {
    renderAt('/teams/t1', [infra], membersBackend([ana]));
    await userEvent.click(await screen.findByRole('link', { name: 'Gerenciar membros' }));
    expect(await screen.findByRole('heading', { name: 'Membros de Infra' })).toBeTruthy();
    expect(await screen.findByRole('table', { name: 'Membros de Infra' })).toBeTruthy();
  });

  it('mostra avatar, papel e rodízio, com Editar por linha e contagem', async () => {
    renderAt('/teams/t1/members', [infra], membersBackend([ana, bia]));
    const table = await screen.findByRole('table', { name: 'Membros de Infra' });
    expect(within(table).getByText('Ana Souza')).toBeTruthy();
    expect(within(table).getByText('Gestor')).toBeTruthy();
    expect(within(table).getByText('Fora do rodízio')).toBeTruthy();
    expect(within(table).getByText('Participa')).toBeTruthy();
    expect(table.querySelector('img[src="/api/users/1/photo"]')).not.toBeNull();
    expect(table.querySelector('img[src="/api/users/2/photo"]')).not.toBeNull();
    expect(within(table).getByRole('link', { name: 'Editar Bia Lima' }).getAttribute('href')).toBe(
      '/teams/t1/members/2',
    );
    expect(screen.getByRole('link', { name: 'Vincular membro' }).getAttribute('href')).toBe(
      '/teams/t1/members/new',
    );
    expect(screen.getByText('2 de 2 registros')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Desvincular/ })).toBeNull();
  });

  it('mostra o status do convite e a data de ingresso; reenvia a quem não aceitou', async () => {
    const pendente = { ...bia, status: 'pending', joinedAt: '2027-07-01' };
    const recusou = { ...ana, status: 'declined' };
    renderAt('/teams/t1/members', [infra], membersBackend([recusou, pendente]));
    const table = await screen.findByRole('table', { name: 'Membros de Infra' });
    expect(within(table).getByText('Pendente')).toBeTruthy();
    expect(within(table).getByText('Recusado')).toBeTruthy();
    expect(within(table).getByText('01/07/2027')).toBeTruthy();
    expect(within(table).getByText('Desde o início')).toBeTruthy();

    await userEvent.selectOptions(screen.getByLabelText('Convite'), 'declined');
    expect(within(table).queryByText('Bia Lima')).toBeNull();

    await userEvent.click(
      within(table).getByRole('button', { name: 'Reenviar convite para Ana Souza' }),
    );
    await vi.waitFor(() =>
      expect(calls('POST').map(([url]) => url)).toEqual([
        '/api/teams/t1/members/1/resend-invitation',
      ]),
    );
  });

  it('busca sem acento, filtra por papel e rodízio e limpa os filtros', async () => {
    renderAt('/teams/t1/members', [infra], membersBackend([ana, bia]));
    await screen.findByRole('table', { name: 'Membros de Infra' });

    await userEvent.type(screen.getByRole('searchbox'), 'BIA');
    expect(screen.getByText('1 de 1 registro (2 sem filtro)')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Editar Ana Souza' })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    await userEvent.selectOptions(screen.getByLabelText('Papel'), 'manager');
    expect(screen.getByText('1 de 1 registro (2 sem filtro)')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Editar Ana Souza' })).toBeTruthy();

    await userEvent.selectOptions(screen.getByLabelText('Rodízio'), 'in');
    expect(screen.getByText('Nenhum registro encontrado para os filtros aplicados.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(screen.getByText('2 de 2 registros')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).toBeNull();
  });

  it('sem membros mostra o estado vazio com o CTA e sem filtros', async () => {
    renderAt('/teams/t1/members', [infra], membersBackend([]));
    await screen.findByText(/Nenhum membro vinculado/);
    expect(screen.getAllByRole('link', { name: 'Vincular membro' })).toHaveLength(1);
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('equipe inexistente mostra mensagem com volta à listagem', async () => {
    renderAt('/teams/nope/members', [infra]);
    expect((await screen.findByRole('alert')).textContent).toBe('Equipe não encontrada.');
    expect(screen.getByRole('link', { name: 'Voltar para a listagem' })).toBeTruthy();
  });
});

describe('formulário de membro da equipe', () => {
  it('vincula um membro e volta à listagem', async () => {
    renderAt('/teams/t1/members/new', [infra], membersBackend([ana]));
    const select = await screen.findByLabelText('Membro');
    const options = within(select)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(options).toEqual(['Selecione um membro…', 'Bia Lima (b@b.c)']);
    expect(screen.queryByRole('button', { name: 'Desvincular' })).toBeNull();

    await userEvent.selectOptions(select, '2');
    await userEvent.selectOptions(screen.getByLabelText('Papel'), 'manager');
    expect((screen.getByLabelText('Participa do rodízio') as HTMLInputElement).checked).toBe(false);
    await userEvent.selectOptions(screen.getByLabelText('Papel'), 'member');
    expect((screen.getByLabelText('Participa do rodízio') as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Vincular' }));

    expect(await screen.findByRole('table', { name: 'Membros de Infra' })).toBeTruthy();
    expect(JSON.parse(String(calls('PUT')[0]?.[1]?.body))).toEqual({
      role: 'member',
      participatesInRotation: true,
      joinedAt: expect.any(String),
    });
    expect(screen.getByRole('link', { name: 'Editar Bia Lima' })).toBeTruthy();
  });

  it('exige selecionar o membro antes de vincular', async () => {
    renderAt('/teams/t1/members/new', [infra], membersBackend([ana]));
    await userEvent.click(await screen.findByRole('button', { name: 'Vincular' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Selecione o membro a vincular.');
    expect(calls('PUT')).toHaveLength(0);
  });

  it('edita papel e rodízio e volta à listagem', async () => {
    renderAt('/teams/t1/members/2', [infra], membersBackend([ana, bia]));
    expect(await screen.findByRole('heading', { name: 'Editar membro da equipe' })).toBeTruthy();
    expect((screen.getByLabelText('Papel') as HTMLSelectElement).value).toBe('member');
    await userEvent.selectOptions(screen.getByLabelText('Papel'), 'manager');
    await userEvent.click(screen.getByLabelText('Participa do rodízio'));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByRole('table', { name: 'Membros de Infra' })).toBeTruthy();
    expect(JSON.parse(String(calls('PUT')[0]?.[1]?.body))).toEqual({
      role: 'manager',
      participatesInRotation: false,
      joinedAt: null,
    });
  });

  it('mostra avatar e o perfil com contatos, preferências e exceções', async () => {
    renderAt(
      '/teams/t1/members/2',
      [infra],
      membersBackend([bia], (url) =>
        url === '/api/teams/t1/members/2'
          ? json({
              ...profileOf(bia),
              phone: '+55 11 99999-0000',
              preferences: { avoidWeekdays: [0, 6], maxConsecutiveShifts: 2 },
              unavailabilities: [
                {
                  id: 'u1',
                  kind: 'vacation',
                  startDate: '2099-01-10',
                  endDate: '2099-01-20',
                  note: 'Viagem',
                },
              ],
            })
          : undefined,
      ),
    );
    const card = await screen.findByRole('article', { name: 'Perfil de Bia Lima' });
    expect(card.textContent).toContain('Domingo, Sábado');
    expect(card.textContent).toContain('Férias: 10/01/2099 a 20/01/2099');
    expect(screen.getByRole('link', { name: '+55 11 99999-0000' }).getAttribute('href')).toBe(
      'tel:+5511999990000',
    );
    expect(document.querySelectorAll('img[src="/api/users/2/photo"]').length).toBeGreaterThan(0);
  });

  it('desvincula só após confirmar e o cancelamento não desvincula', async () => {
    renderAt('/teams/t1/members/2', [infra], membersBackend([ana, bia]));
    await userEvent.click(await screen.findByRole('button', { name: 'Desvincular' }));
    const dialog = screen.getByRole('dialog');
    expect(calls('DELETE')).toHaveLength(0);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls('DELETE')).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Desvincular' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Desvincular' }),
    );
    expect(await screen.findByRole('table', { name: 'Membros de Infra' })).toBeTruthy();
    expect(calls('DELETE')).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Editar Bia Lima' })).toBeNull();
  }, 15000);

  it('membro inexistente mostra mensagem com volta à listagem', async () => {
    renderAt('/teams/t1/members/99', [infra], membersBackend([ana]));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Membro não encontrado nesta equipe.',
    );
    expect(screen.getByRole('link', { name: 'Voltar para a listagem' })).toBeTruthy();
  });

  it('Cancelar volta à listagem sem salvar', async () => {
    renderAt('/teams/t1/members/2', [infra], membersBackend([ana, bia]));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(await screen.findByRole('table', { name: 'Membros de Infra' })).toBeTruthy();
    expect(calls('PUT')).toHaveLength(0);
  });
});
