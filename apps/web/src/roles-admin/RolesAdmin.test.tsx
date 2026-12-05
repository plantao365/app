// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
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
    expect(screen.getByText(/1–3 de 3 permissões/)).toBeTruthy();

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

  it('lista recurso, ação, origem e os papéis que usam cada permissão', async () => {
    mockApi((url) => (url === '/api/roles' ? json(ROLES) : undefined));
    renderApp('/permissions');
    const table = await screen.findByRole('table', { name: 'Permissões' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]!.textContent).toContain('schedule');
    expect(rows[0]!.textContent).toContain('Core');
    expect(rows[0]!.textContent).toContain('Admin, Convidado, Coordenação');
    expect(rows[1]!.textContent).toContain('Admin');
    expect(rows[2]!.textContent).toContain('Plugin contacts');
    expect(screen.queryByRole('link', { name: /Editar/ })).toBeNull();
  });

  it('lista os plugins que usam cada acesso ao core', async () => {
    mockApi((url) => {
      if (url === '/api/roles') return json(ROLES);
      if (url === '/api/plugins/core-access') {
        return json({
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
        });
      }
      return undefined;
    });
    renderApp('/permissions');
    const table = await screen.findByRole('table', { name: 'Acesso de plugins ao core' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('Consultar a escala');
    expect(rows[0]!.textContent).toContain('Contatos · autorizado');
    expect(rows[0]!.textContent).toContain('Extra · negado');
    expect(rows[1]!.textContent).toContain('—');
  });

  it('sem a lista de acessos ao core, o catálogo de permissões continua', async () => {
    mockApi((url) => (url === '/api/roles' ? json(ROLES) : undefined));
    renderApp('/permissions');
    await screen.findByRole('table', { name: 'Permissões' });
    expect(screen.queryByRole('table', { name: 'Acesso de plugins ao core' })).toBeNull();
  });

  it('filtra por recurso, origem e busca', async () => {
    mockApi((url) => (url === '/api/roles' ? json(ROLES) : undefined));
    const user = userEvent.setup();
    renderApp('/permissions');
    const table = await screen.findByRole('table', { name: 'Permissões' });
    const count = () => within(table).queryAllByRole('row').length - 1;

    await user.selectOptions(screen.getByLabelText('Origem'), 'contacts');
    expect(count()).toBe(1);
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));

    await user.selectOptions(screen.getByLabelText('Recurso'), 'schedule');
    expect(count()).toBe(2);
    await user.type(screen.getByPlaceholderText('Buscar por permissão ou descrição'), 'alterar');
    expect(count()).toBe(1);
    await user.selectOptions(screen.getByLabelText('Origem'), 'contacts');
    expect(screen.getByText('Nenhum registro encontrado para os filtros aplicados.')).toBeTruthy();
  });
});
