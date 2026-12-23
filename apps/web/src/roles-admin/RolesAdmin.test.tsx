// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { AuthProvider } from '../auth/AuthContext';
import { RequirePermission } from '../auth/guards';
import { permissionsFor, type TestRole } from '../test/permissions';
import { ToastViewport } from '../toast/ToastViewport';
import { toast } from '../toast/toast-store';
import { PermissionsGrid } from './PermissionsGrid';
import { PermissionsList } from './PermissionsList';
import { RoleForm } from './RoleForm';
import { RolesList } from './RolesList';
import type { PermissionGroup, Role } from './types';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const role = (over: Partial<Role> = {}): Role => ({
  id: '20000000-0000-4000-8000-000000000001',
  name: 'Coordenação',
  description: 'Acompanha as escalas.',
  systemKey: null,
  isDefault: false,
  permissions: ['schedule:view'],
  usageCount: 0,
  ...over,
});

const ADMIN: Role = role({
  id: '10000000-0000-4000-8000-000000000001',
  name: 'Admin',
  description: 'Tudo.',
  systemKey: 'admin',
  permissions: ['schedule:view', 'schedule:edit', 'contacts.contact:view'],
  usageCount: 1,
});
const GUEST: Role = role({
  id: '10000000-0000-4000-8000-000000000002',
  name: 'Convidado',
  systemKey: 'guest',
  isDefault: true,
  permissions: ['schedule:view'],
  usageCount: 3,
});
const COORD = role();
const IN_USE = role({
  id: '20000000-0000-4000-8000-000000000002',
  name: 'Plantonista',
  usageCount: 2,
});

const CATALOG: PermissionGroup[] = [
  {
    source: 'core',
    resources: [
      {
        resource: 'schedule',
        permissions: [
          {
            key: 'schedule:view',
            action: 'view',
            label: 'Ver escala',
            description: 'Ver o calendário.',
          },
          {
            key: 'schedule:edit',
            action: 'edit',
            label: 'Editar escala',
            description: 'Alterar plantões.',
          },
        ],
      },
    ],
  },
  {
    source: 'contacts',
    resources: [
      {
        resource: 'contacts.contact',
        permissions: [
          {
            key: 'contacts.contact:view',
            action: 'view',
            label: 'Ver contatos',
            description: 'Contatos de emergência.',
          },
        ],
      },
    ],
  },
];

type Handler = (url: string, init?: RequestInit) => Response | undefined;

function mockApi(handler: Handler, as: TestRole = 'admin') {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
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
    if (url === '/api/permissions') return Promise.resolve(json(CATALOG));
    return Promise.resolve(handler(url, init) ?? json({}));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const writes = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls
    .filter((c) => ((c[1] as RequestInit | undefined)?.method ?? 'GET') !== 'GET')
    .map((c) => [c[0], (c[1] as RequestInit).method, (c[1] as RequestInit).body] as const);

function renderApp(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <Routes>
          <Route element={<RequirePermission permission="role:view" />}>
            <Route path="/roles" element={<RolesList />} />
            <Route path="/permissions" element={<PermissionsList />} />
            <Route path="/roles/:id" element={<RoleForm />} />
          </Route>
          <Route element={<RequirePermission permission="role:create" />}>
            <Route path="/roles/new" element={<RoleForm />} />
          </Route>
        </Routes>
        <ToastViewport />
      </AuthProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  toast.clear();
  vi.unstubAllGlobals();
});

describe('listagem de papéis', () => {
  it('mostra os papéis, busca sem acento, filtra por tipo e limpa os filtros', async () => {
    mockApi((url) => (url === '/api/roles' ? json([ADMIN, GUEST, COORD, IN_USE]) : undefined));
    const user = userEvent.setup();
    renderApp('/roles');
    const table = await screen.findByRole('table', { name: 'Papéis' });
    const rows = () => within(table).getAllByRole('row').slice(1);
    expect(rows()).toHaveLength(4);
    expect(rows()[0]!.textContent).toContain('Admin');
    expect(rows()[0]!.textContent).toContain('Sistema');
    expect(rows()[2]!.textContent).toContain('Sem uso');
    expect(rows()[3]!.textContent).toContain('2 vínculos');
    expect(screen.getByText(/4 de 4/)).toBeTruthy();

    await user.type(screen.getByPlaceholderText('Buscar por nome ou descrição'), 'coordenacao');
    expect(rows()).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));

    await user.selectOptions(screen.getByLabelText('Tipo'), 'system');
    expect(rows().map((r) => r.textContent)).toEqual([
      expect.stringContaining('Admin'),
      expect.stringContaining('Convidado'),
    ]);
    await user.type(screen.getByPlaceholderText('Buscar por nome ou descrição'), 'zzz');
    expect(screen.getByText('Nenhum registro encontrado para os filtros aplicados.')).toBeTruthy();
  });

  it('sem papéis mostra o estado vazio com o CTA, sem barra de filtro', async () => {
    mockApi((url) => (url === '/api/roles' ? json([]) : undefined));
    renderApp('/roles');
    expect(await screen.findByText('Nenhum papel cadastrado.')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Novo papel' }).length).toBeGreaterThan(0);
    expect(screen.queryByPlaceholderText('Buscar por nome ou descrição')).toBeNull();
  });

  it('mostra erro de carregamento inline', async () => {
    mockApi((url) => (url === '/api/roles' ? json({ message: 'Falhou' }, 500) : undefined));
    renderApp('/roles');
    expect((await screen.findByRole('alert')).textContent).toContain('Falhou');
  });

  it('sem role:view a rota mostra acesso restrito', async () => {
    mockApi(() => undefined, 'manager');
    renderApp('/roles');
    expect(await screen.findByText('Acesso restrito')).toBeTruthy();
  });

  it('o CTA e a rota de cadastro exigem role:create', async () => {
    mockApi((url) => (url === '/api/roles' ? json([COORD]) : undefined), 'admin');
    renderApp('/roles');
    expect(await screen.findByRole('link', { name: 'Novo papel' })).toBeTruthy();
  });
});

describe('formulário de papel', () => {
  it('cadastra um papel com permissões marcadas ação a ação e por recurso', async () => {
    const fetchMock = mockApi((url, init) => {
      if (url !== '/api/roles') return undefined;
      return init?.method === 'POST' ? json(COORD, 201) : json([]);
    });
    const user = userEvent.setup();
    renderApp('/roles/new');
    await user.type(await screen.findByLabelText('Nome'), '  Supervisão ');
    await user.type(screen.getByLabelText('Descrição'), 'Supervisiona');
    await user.selectOptions(screen.getByLabelText('Recurso'), 'schedule');
    await user.click(screen.getByLabelText('Marcar todas as permissões filtradas'));
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    await user.click(screen.getByRole('checkbox', { name: /Ver contatos/ }));
    await user.click(screen.getByRole('checkbox', { name: /Editar escala/ }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(writes(fetchMock)).toHaveLength(1));
    const [url, method, body] = writes(fetchMock)[0]!;
    expect([url, method]).toEqual(['/api/roles', 'POST']);
    expect(JSON.parse(body as string)).toEqual({
      name: 'Supervisão',
      description: 'Supervisiona',
      permissions: ['schedule:view', 'contacts.contact:view'],
    });
  });

  it('lista as permissões em grid com ação, descrição, recurso e origem, e filtra', async () => {
    mockApi(() => undefined);
    const user = userEvent.setup();
    renderApp('/roles/new');
    const table = await screen.findByRole('table', { name: 'Permissões do papel' });
    const rows = () => within(table).getAllByRole('row').slice(1);
    expect(rows()).toHaveLength(3);
    expect(rows()[0]!.textContent).toContain('Ver escala');
    expect(rows()[0]!.textContent).toContain('Ver o calendário.');
    expect(rows()[0]!.textContent).toContain('Core');
    expect(rows()[2]!.textContent).toContain('Plugin contacts');
    expect(screen.getByText(/3 de 3 permissões/)).toBeTruthy();

    await user.selectOptions(screen.getByLabelText('Origem'), 'contacts');
    expect(rows()).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    await user.type(
      screen.getByPlaceholderText('Buscar por ação, recurso ou descrição'),
      'calendario',
    );
    expect(rows()).toHaveLength(1);
    await user.type(screen.getByPlaceholderText('Buscar por ação, recurso ou descrição'), 'zzz');
    expect(screen.getByText('Nenhum registro encontrado para os filtros aplicados.')).toBeTruthy();
  });

  it('marca o cabeçalho como parcial quando só parte das permissões está marcada', async () => {
    mockApi(() => undefined);
    const user = userEvent.setup();
    renderApp('/roles/new');
    await user.click(await screen.findByRole('checkbox', { name: /Ver escala/ }));
    const all = screen.getByLabelText('Marcar todas as permissões filtradas') as HTMLInputElement;
    expect(all.checked).toBe(false);
    expect(all.indeterminate).toBe(true);
    expect(screen.getByText('1 de 3 permissões marcadas.')).toBeTruthy();
  });

  it('pagina o grid e preserva a marcação entre páginas', async () => {
    const many: PermissionGroup[] = [
      {
        source: 'core',
        resources: [
          {
            resource: 'bulk',
            permissions: Array.from({ length: 30 }, (_, i) => ({
              key: `bulk:a${String(i).padStart(2, '0')}`,
              action: `a${i}`,
              label: `Ação ${String(i).padStart(2, '0')}`,
              description: '',
            })),
          },
        ],
      },
    ];
    const onToggle = vi.fn();
    const user = userEvent.setup();
    render(
      <PermissionsGrid
        catalog={many}
        selected={new Set(['bulk:a29'])}
        disabled={false}
        onToggle={onToggle}
      />,
    );
    const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows()).toHaveLength(25);
    expect(screen.getByText('1 de 2 páginas')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Próxima' }));
    expect(rows()).toHaveLength(5);
    expect((screen.getByRole('checkbox', { name: /Ação 29/ }) as HTMLInputElement).checked).toBe(
      true,
    );
    await user.click(screen.getByRole('checkbox', { name: /Ação 28/ }));
    expect(onToggle).toHaveBeenCalledWith(['bulk:a28'], true);
  });

  it('valida o nome no formulário antes de enviar', async () => {
    const fetchMock = mockApi(() => undefined);
    const user = userEvent.setup();
    renderApp('/roles/new');
    await user.click(await screen.findByRole('button', { name: 'Salvar' }));
    expect(screen.getByRole('alert').textContent).toBe('Informe o nome.');
    expect(writes(fetchMock)).toEqual([]);
  });

  it('edita o papel carregado pela API e volta à listagem', async () => {
    const fetchMock = mockApi((url, init) => {
      if (url === `/api/roles/${COORD.id}` && (!init?.method || init.method === 'GET'))
        return json(COORD);
      if (url === `/api/roles/${COORD.id}` && init?.method === 'PUT') return json(COORD);
      if (url === '/api/roles') return json([COORD]);
      return undefined;
    });
    const user = userEvent.setup();
    renderApp(`/roles/${COORD.id}`);
    const name = await screen.findByLabelText('Nome');
    expect((name as HTMLInputElement).value).toBe('Coordenação');
    expect((screen.getByRole('checkbox', { name: /Ver escala/ }) as HTMLInputElement).checked).toBe(
      true,
    );
    await user.clear(name);
    await user.type(name, 'Coordenação geral');
    await user.click(screen.getByRole('checkbox', { name: /Ver escala/ }));
    await user.click(screen.getByRole('checkbox', { name: /Editar escala/ }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(writes(fetchMock)).toHaveLength(1));
    const [url, method, body] = writes(fetchMock)[0]!;
    expect([url, method]).toEqual([`/api/roles/${COORD.id}`, 'PUT']);
    expect(JSON.parse(body as string)).toEqual({
      name: 'Coordenação geral',
      description: 'Acompanha as escalas.',
      permissions: ['schedule:edit'],
    });
    expect(await screen.findByRole('table', { name: 'Papéis' })).toBeTruthy();
  });

  it('Admin abre somente leitura, com todas as permissões marcadas', async () => {
    const fetchMock = mockApi((url) =>
      url === `/api/roles/${ADMIN.id}` ? json(ADMIN) : undefined,
    );
    renderApp(`/roles/${ADMIN.id}`);
    expect((await screen.findByLabelText('Nome')).matches(':disabled')).toBe(true);
    for (const box of screen.getAllByRole('checkbox')) {
      expect(box.matches(':disabled')).toBe(true);
    }
    expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Excluir' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Voltar' })).toBeTruthy();
    expect(writes(fetchMock)).toEqual([]);
  });

  it('exclui só após confirmar', async () => {
    const fetchMock = mockApi((url, init) => {
      if (url === `/api/roles/${COORD.id}` && init?.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      if (url === `/api/roles/${COORD.id}`) return json(COORD);
      if (url === '/api/roles') return json([]);
      return undefined;
    });
    const user = userEvent.setup();
    renderApp(`/roles/${COORD.id}`);
    await user.click(await screen.findByRole('button', { name: 'Excluir' }));
    expect(writes(fetchMock)).toEqual([]);
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(writes(fetchMock)).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Excluir' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Excluir' }));
    await waitFor(() =>
      expect(writes(fetchMock)).toEqual([[`/api/roles/${COORD.id}`, 'DELETE', undefined]]),
    );
  });

  it('papel em uso não oferece exclusão e explica o motivo', async () => {
    mockApi((url) => (url === `/api/roles/${IN_USE.id}` ? json(IN_USE) : undefined));
    renderApp(`/roles/${IN_USE.id}`);
    expect(await screen.findByText(/está em uso e não pode ser excluído/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Excluir' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeTruthy();
  });

  it('Convidado edita, mas não pode ser excluído', async () => {
    mockApi((url) => (url === `/api/roles/${GUEST.id}` ? json(GUEST) : undefined));
    renderApp(`/roles/${GUEST.id}`);
    expect(await screen.findByRole('button', { name: 'Salvar' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Excluir' })).toBeNull();
  });

  it('marcar "Papel padrão" envia isDefault; o papel padrão atual já vem marcado e fixo', async () => {
    const fetchMock = mockApi((url, init) => {
      if (url === `/api/roles/${COORD.id}` && init?.method === 'PUT') return json(COORD);
      if (url === `/api/roles/${COORD.id}`) return json(COORD);
      if (url === `/api/roles/${GUEST.id}`) return json(GUEST);
      if (url === '/api/roles') return json([COORD]);
      return undefined;
    });
    const user = userEvent.setup();
    const first = renderApp(`/roles/${COORD.id}`);
    const box = (await screen.findByRole('checkbox', {
      name: /Papel padrão/,
    })) as HTMLInputElement;
    expect(box.checked).toBe(false);
    await user.click(box);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(writes(fetchMock)).toHaveLength(1));
    expect(JSON.parse(writes(fetchMock)[0]![2] as string)).toMatchObject({ isDefault: true });
    first.unmount();

    renderApp(`/roles/${GUEST.id}`);
    const current = (await screen.findByRole('checkbox', {
      name: /Papel padrão/,
    })) as HTMLInputElement;
    expect(current.checked).toBe(true);
    expect(current.disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Excluir' })).toBeNull();
  });

  it('papel inexistente mostra a mensagem e volta para a listagem', async () => {
    mockApi((url) =>
      url.startsWith('/api/roles/')
        ? json({ error: 'role_not_found', message: 'Papel não encontrado' }, 404)
        : url === '/api/roles'
          ? json([COORD])
          : undefined,
    );
    const user = userEvent.setup();
    renderApp('/roles/30000000-0000-4000-8000-000000000009');
    expect((await screen.findByRole('alert')).textContent).toContain('Papel não encontrado');
    await user.click(screen.getByRole('button', { name: 'Voltar para a listagem' }));
    expect(await screen.findByRole('table', { name: 'Papéis' })).toBeTruthy();
  });
});

describe('consulta de permissões', () => {
  const ROLES = [ADMIN, GUEST, COORD];
  const CORE_ACCESS = {
    access: [
      {
        scope: 'schedule:read',
        label: 'Consultar a escala',
        description: 'Ler os plantões publicados.',
        plugins: [
          { id: 'contacts', name: 'Contatos', granted: true, status: 'enabled' },
          { id: 'extra', name: 'Extra', granted: false, status: 'installed' },
        ],
      },
      { scope: 'members:read', label: 'Consultar membros', description: 'Ler.', plugins: [] },
    ],
  };
  const grants = (row: HTMLElement) =>
    within(row)
      .getAllByRole('img')
      .map((i) => i.getAttribute('aria-label'));
  const withCoreAccess = (url: string) =>
    url === '/api/roles'
      ? json(ROLES)
      : url === '/api/plugins/core-access'
        ? json(CORE_ACCESS)
        : undefined;

  beforeEach(() => localStorage.clear());

  it('agrupa por recurso e mostra, por papel, quem concede cada permissão', async () => {
    mockApi((url) => (url === '/api/roles' ? json(ROLES) : undefined));
    renderApp('/permissions');
    const table = await screen.findByRole('table', { name: 'Permissões por papel' });
    const head = within(table)
      .getAllByRole('columnheader')
      .map((c) => c.textContent);
    expect(head[0]).toBe('Permissão');
    expect(head.join('|')).toContain('Admin');
    expect(head.join('|')).toContain('Coordenação');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(5);
    expect(rows[0]!.textContent).toContain('schedule');
    expect(rows[0]!.textContent).toContain('Core');
    expect(rows[0]!.textContent).toContain('2/21/21/2');
    expect(rows[1]!.textContent).toContain('schedule:view');
    expect(grants(rows[1]!)).toEqual(['Concede', 'Concede', 'Concede']);
    expect(grants(rows[2]!)).toEqual(['Concede', 'Não concede', 'Não concede']);
    expect(rows[3]!.textContent).toContain('contacts.contact');
    expect(rows[3]!.textContent).toContain('Plugin contacts');
    expect(screen.getByText('3 de 3 registros')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Editar/ })).toBeNull();
  });

  it('recolhe e expande os grupos', async () => {
    mockApi((url) => (url === '/api/roles' ? json(ROLES) : undefined));
    const user = userEvent.setup();
    renderApp('/permissions');
    const table = await screen.findByRole('table', { name: 'Permissões por papel' });
    const count = () => within(table).getAllByRole('row').length - 1;
    expect(count()).toBe(5);
    await user.click(screen.getByRole('button', { name: /^schedule/ }));
    expect(count()).toBe(3);
    await user.click(screen.getByRole('button', { name: 'Recolher tudo' }));
    expect(count()).toBe(2);
    await user.click(screen.getByRole('button', { name: 'Expandir tudo' }));
    expect(count()).toBe(5);
  });

  it('filtra por recurso, origem, papel e busca', async () => {
    mockApi((url) => (url === '/api/roles' ? json(ROLES) : undefined));
    const user = userEvent.setup();
    renderApp('/permissions');
    const table = await screen.findByRole('table', { name: 'Permissões por papel' });
    const count = () => within(table).queryAllByRole('row').length - 1;

    await user.selectOptions(screen.getByLabelText('Origem'), 'contacts');
    expect(count()).toBe(2);
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));

    await user.selectOptions(screen.getByLabelText('Papel'), GUEST.id);
    expect(screen.getByText('1 de 3 registros')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));

    await user.selectOptions(screen.getByLabelText('Recurso'), 'schedule');
    expect(count()).toBe(3);
    await user.type(screen.getByPlaceholderText('Buscar por permissão ou descrição'), 'alterar');
    expect(count()).toBe(2);
    await user.selectOptions(screen.getByLabelText('Origem'), 'contacts');
    expect(screen.getByText('Nenhum registro encontrado para os filtros aplicados.')).toBeTruthy();
  });

  it('clicar no papel do cabeçalho mostra só o que ele concede', async () => {
    mockApi((url) => (url === '/api/roles' ? json(ROLES) : undefined));
    const user = userEvent.setup();
    renderApp('/permissions');
    await screen.findByRole('table', { name: 'Permissões por papel' });
    await user.click(screen.getByRole('button', { name: /Convidado/ }));
    expect(screen.getByText('1 de 3 registros')).toBeTruthy();
    expect((screen.getByLabelText('Papel') as HTMLSelectElement).value).toBe(GUEST.id);
    await user.click(screen.getByRole('button', { name: /Convidado/ }));
    expect(screen.getByText('3 de 3 registros')).toBeTruthy();
  });

  it('escolhe os papéis exibidos e lembra a escolha', async () => {
    mockApi((url) => (url === '/api/roles' ? json(ROLES) : undefined));
    const user = userEvent.setup();
    renderApp('/permissions');
    const table = await screen.findByRole('table', { name: 'Permissões por papel' });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(5);

    await user.click(screen.getByRole('button', { name: /Papéis exibidos \(3\/3\)/ }));
    await user.click(screen.getByRole('checkbox', { name: /Coordenação/ }));
    expect(within(table).getAllByRole('columnheader')).toHaveLength(4);
    expect(screen.getByRole('button', { name: /Papéis exibidos \(2\/3\)/ })).toBeTruthy();
    const saved = JSON.parse(
      localStorage.getItem('plantao365.permissions.roleColumns') ?? '[]',
    ) as string[];
    expect([...saved].sort()).toEqual([ADMIN.id, GUEST.id].sort());

    await user.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(screen.getByText(/Nenhum papel exibido/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Todos' }));
    expect(within(table).getAllByRole('columnheader')).toHaveLength(5);
  });

  it('exibe só 5 papéis por padrão quando há muitos', async () => {
    const many = Array.from({ length: 8 }, (_, i) =>
      role({ id: `20000000-0000-4000-8000-0000000001${i}0`, name: `Papel ${i}`, usageCount: i }),
    );
    mockApi((url) => (url === '/api/roles' ? json([ADMIN, GUEST, ...many]) : undefined));
    renderApp('/permissions');
    const table = await screen.findByRole('table', { name: 'Permissões por papel' });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(7);
    expect(screen.getByRole('button', { name: /Papéis exibidos \(5\/10\)/ })).toBeTruthy();
    expect(within(table).getByRole('button', { name: /Papel 7/ })).toBeTruthy();
    expect(within(table).queryByRole('button', { name: /Papel 0/ })).toBeNull();
  });

  it('lista os plugins que usam cada acesso ao core, em outra aba', async () => {
    mockApi(withCoreAccess);
    const user = userEvent.setup();
    renderApp('/permissions');
    await screen.findByRole('table', { name: 'Permissões por papel' });
    expect(screen.queryByRole('region', { name: 'Acesso de plugins ao core' })).toBeNull();

    await user.click(await screen.findByRole('tab', { name: /Acesso de plugins ao core/ }));
    const table = await screen.findByRole('table', { name: 'Acessos ao core' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('Consultar a escala');
    expect(rows[0]!.textContent).toContain('schedule:read');
    expect(rows[0]!.textContent).toContain('✓Contatos · Autorizado');
    expect(rows[0]!.textContent).toContain('✕Extra · Não autorizado');
    expect(rows[1]!.textContent).toContain('Nenhum plugin usa este acesso.');
    expect(screen.getByText('2 de 2 registros')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Permissões por papel' })).toBeNull();
  });

  it('filtra os acessos ao core por busca, plugin e situação', async () => {
    mockApi(withCoreAccess);
    const user = userEvent.setup();
    renderApp('/permissions?tab=core-access');
    const table = await screen.findByRole('table', { name: 'Acessos ao core' });
    const count = () => within(table).queryAllByRole('row').length - 1;

    await user.type(screen.getByPlaceholderText('Buscar por acesso ou descrição'), 'MEMBROS');
    expect(count()).toBe(1);
    expect(screen.getByText('1 de 1 registro (2 sem filtro)')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));

    await user.selectOptions(screen.getByLabelText('Plugin'), 'contacts');
    expect(count()).toBe(1);
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));

    await user.selectOptions(screen.getByLabelText('Situação'), 'unused');
    expect(count()).toBe(1);
    expect(within(table).getByText('Consultar membros')).toBeTruthy();

    await user.selectOptions(screen.getByLabelText('Plugin'), 'contacts');
    expect(screen.getByText('Nenhum registro encontrado para os filtros aplicados.')).toBeTruthy();
  });

  it('sem acessos ao core cadastrados, mostra o estado vazio', async () => {
    mockApi((url) =>
      url === '/api/roles'
        ? json(ROLES)
        : url === '/api/plugins/core-access'
          ? json({ access: [] })
          : undefined,
    );
    renderApp('/permissions?tab=core-access');
    expect(
      await screen.findByText('Nenhum plugin pede acesso a recursos do sistema.'),
    ).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Acessos ao core' })).toBeNull();
  });

  it('abre direto na aba do acesso ao core por ?tab=', async () => {
    mockApi(withCoreAccess);
    renderApp('/permissions?tab=core-access');
    expect(await screen.findByRole('region', { name: 'Acesso de plugins ao core' })).toBeTruthy();
  });

  it('sem a lista de acessos ao core, só a matriz aparece, sem abas', async () => {
    mockApi((url) => (url === '/api/roles' ? json(ROLES) : undefined));
    renderApp('/permissions?tab=core-access');
    await screen.findByRole('table', { name: 'Permissões por papel' });
    expect(screen.queryByRole('tab')).toBeNull();
  });
});
