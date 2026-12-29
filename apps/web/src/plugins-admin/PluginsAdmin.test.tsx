// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { permissionsFor } from '../test/permissions';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { AuthProvider } from '../auth/AuthContext';
import { ToastViewport } from '../toast/ToastViewport';
import { toast } from '../toast/toast-store';
import { PluginForm } from './PluginForm';
import { PluginsList } from './PluginsList';
import type { PluginSummary } from './types';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const plugin = (over: Partial<PluginSummary> = {}): PluginSummary => ({
  id: 'contacts',
  name: 'Contatos de emergência',
  version: '1.2.0',
  description: 'Quem acionar em incidente.',
  status: 'enabled',
  error: null,
  settings: { phone: '0800', retries: 2 },
  settingsSchema: {
    type: 'object',
    properties: {
      phone: { type: 'string', title: 'Telefone', maxLength: 20 },
      retries: { type: 'integer', title: 'Tentativas', minimum: 1, maximum: 5 },
      notify: { type: 'boolean', title: 'Avisar gestores' },
    },
    required: ['phone'],
  },
  plantao365: '>=1.33.0 <2.0.0',
  requires: [
    {
      scope: 'schedule:read',
      label: 'Consultar a escala',
      description: 'Ler os plantões publicados.',
      reason: 'Mostrar quem está de plantão.',
      granted: true,
    },
    {
      scope: 'members:read',
      label: 'Consultar membros',
      description: 'Ler os membros.',
      reason: 'Listar a equipe.',
      granted: false,
    },
  ],
  active: true,
  installedAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-01T10:00:00.000Z',
  ...over,
});

const BROKEN = plugin({
  id: 'broken',
  name: 'Relatórios',
  status: 'failed',
  error: 'quebrado',
  settingsSchema: null,
  settings: {},
  plantao365: null,
  requires: [],
});

type Handler = (url: string, init?: RequestInit) => Response | undefined;

function mockApi(handler: Handler) {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (url === '/auth/me') {
      return Promise.resolve(
        json({
          id: 'u1',
          email: 'a@b.c',
          name: 'Ana',
          isMaster: false,
          activeRole: { id: 'r', name: 'Gestor' },
          permissions: permissionsFor('manager'),
        }),
      );
    }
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
          <Route path="/plugins" element={<PluginsList />} />
          <Route path="/plugins/:id" element={<PluginForm />} />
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

describe('listagem de plugins', () => {
  it('mostra versão e situação; busca sem acento e filtra por situação', async () => {
    mockApi(() => json({ plugins: [plugin(), BROKEN] }));
    const user = userEvent.setup();
    renderApp('/plugins');
    const table = await screen.findByRole('table', { name: 'Plugins' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]!.textContent).toContain('Contatos de emergência');
    expect(rows[0]!.textContent).toContain('1.2.0');
    expect(rows[0]!.textContent).toContain('Habilitado');
    expect(rows[0]!.textContent).toContain('1 de 2 autorizados');
    expect(rows[0]!.textContent).not.toContain('Consultar a escala');
    expect(rows[1]!.textContent).toContain('Com falha');
    expect(rows[1]!.textContent).toContain('quebrado');

    await user.type(screen.getByPlaceholderText('Buscar por nome ou id'), 'relatorios');
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));

    await user.selectOptions(screen.getByLabelText('Situação'), 'disabled');
    expect(screen.getByText('Nenhum registro encontrado para os filtros aplicados.')).toBeTruthy();
  });

  it('Detalhes abre o diálogo com os acessos por categoria e Fechar recolhe', async () => {
    mockApi(() => json({ plugins: [plugin(), BROKEN] }));
    const user = userEvent.setup();
    renderApp('/plugins');
    const trigger = await screen.findByRole('button', {
      name: 'Detalhes de acesso de Contatos de emergência',
    });
    expect(screen.queryByRole('button', { name: 'Detalhes de acesso de Relatórios' })).toBeNull();

    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Acessos de Contatos de emergência' });
    const members = within(dialog).getByRole('list', { name: 'Membros' });
    expect(members.textContent).toContain('Consultar membros · Não autorizado');
    const schedule = within(dialog).getByRole('list', { name: 'Escala e equipes' });
    expect(schedule.textContent).toContain('Consultar a escala · Autorizado');

    await user.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('marca o plugin e o acesso que expõem dado pessoal autorizado', async () => {
    const identity = {
      scope: 'members:identity',
      label: 'Consultar e-mail e matrícula dos membros',
      description: 'Ler o e-mail e a matrícula.',
      reason: 'Folha.',
      granted: true,
    };
    mockApi(() => json({ plugins: [plugin({ requires: [identity] })] }));
    const user = userEvent.setup();
    renderApp('/plugins');
    const table = await screen.findByRole('table', { name: 'Plugins' });
    expect(table.textContent).toContain('Dados pessoais');

    await user.click(screen.getByRole('button', { name: /^Detalhes de acesso/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Dado pessoal')).toBeTruthy();
    expect(within(dialog).getByText('Ler o e-mail e a matrícula.')).toBeTruthy();
  });

  it('resume quando tudo foi autorizado e filtra os com acesso negado', async () => {
    const full = plugin({
      id: 'full',
      name: 'Completo',
      requires: plugin().requires.map((r) => ({ ...r, granted: true })),
    });
    mockApi(() => json({ plugins: [plugin(), full] }));
    const user = userEvent.setup();
    renderApp('/plugins');
    const table = await screen.findByRole('table', { name: 'Plugins' });
    expect(table.textContent).toContain('2 autorizados');

    await user.selectOptions(screen.getByLabelText('Acesso ao core'), 'denied');
    expect(table.textContent).toContain('Contatos de emergência');
    expect(table.textContent).not.toContain('Completo');
  });

  it('Atualizar em cada linha leva à tela de atualização do plugin', async () => {
    mockApi(() => json({ plugins: [plugin()] }));
    renderApp('/plugins');
    const link = await screen.findByRole('link', { name: 'Atualizar Contatos de emergência' });
    expect(link.getAttribute('href')).toBe('/plugins/contacts/update');
  });

  it('sem plugins mostra o estado vazio, sem barra de filtro', async () => {
    mockApi(() => json({ plugins: [] }));
    renderApp('/plugins');
    expect(await screen.findByText(/Nenhum plugin instalado/)).toBeTruthy();
    expect(screen.queryByPlaceholderText('Buscar por nome ou id')).toBeNull();
  });
});

describe('formulário de plugin', () => {
  it('gera os campos do schema, salva configuração e desabilita', async () => {
    const fetchMock = mockApi((url) =>
      url === '/api/plugins/contacts' ? json({ plugin: plugin() }) : undefined,
    );
    const user = userEvent.setup();
    renderApp('/plugins/contacts');
    const phone = await screen.findByLabelText('Telefone');
    expect((phone as HTMLInputElement).value).toBe('0800');
    expect((screen.getByLabelText('Tentativas') as HTMLInputElement).value).toBe('2');

    await user.clear(phone);
    await user.type(phone, '190');
    await user.click(screen.getByLabelText('Avisar gestores'));
    await user.click(screen.getByLabelText('Habilitado'));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(screen.queryByLabelText('Telefone')).toBeNull());
    expect(writes(fetchMock)).toEqual([
      [
        '/api/plugins/contacts/settings',
        'PUT',
        JSON.stringify({ settings: { phone: '190', retries: 2, notify: true } }),
      ],
      ['/api/plugins/contacts/disable', 'POST', undefined],
    ]);
  });

  it('Atualizar leva à tela de atualização do plugin', async () => {
    mockApi(() => json({ plugin: plugin() }));
    renderApp('/plugins/contacts');
    const link = await screen.findByRole('link', { name: 'Atualizar' });
    expect(link.getAttribute('href')).toBe('/plugins/contacts/update');
  });

  it('mostra os acessos ao core pedidos e a decisão tomada na instalação', async () => {
    mockApi((url) => (url === '/api/plugins/contacts' ? json({ plugin: plugin() }) : undefined));
    renderApp('/plugins/contacts');
    const list = await screen.findByRole('list', { name: 'Acesso ao core' });
    const items = within(list).getAllByRole('listitem');
    expect(items[0]!.textContent).toContain('Consultar a escala');
    expect(items[0]!.textContent).toContain('✓');
    expect(items[0]!.textContent).toContain('Autorizado');
    expect(items[0]!.textContent).not.toContain('Mostrar quem está de plantão.');
    await userEvent.click(
      within(items[0]!).getByRole('button', { name: 'Sobre Consultar a escala' }),
    );
    expect(items[0]!.textContent).toContain('Mostrar quem está de plantão.');
    expect(items[1]!.textContent).toContain('Não autorizado');
    expect(screen.getByText(/Compatível com o Plantão365 >=1.33.0 <2.0.0/)).toBeTruthy();
  });

  it('valida no formulário antes de enviar', async () => {
    const fetchMock = mockApi((url) =>
      url === '/api/plugins/contacts' ? json({ plugin: plugin() }) : undefined,
    );
    const user = userEvent.setup();
    renderApp('/plugins/contacts');
    await user.clear(await screen.findByLabelText('Telefone'));
    await user.clear(screen.getByLabelText('Tentativas'));
    await user.type(screen.getByLabelText('Tentativas'), '9');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    const alerts = screen.getAllByRole('alert').map((a) => a.textContent);
    expect(alerts).toEqual(['Obrigatório.', 'Máximo 5.']);
    expect(writes(fetchMock)).toEqual([]);
  });

  it('remove só após confirmar, com opção de apagar os dados', async () => {
    const fetchMock = mockApi((url) =>
      url === '/api/plugins/broken' ? json({ plugin: BROKEN }) : undefined,
    );
    const user = userEvent.setup();
    renderApp('/plugins/broken');
    expect(await screen.findByText('Este plugin não tem configuração.')).toBeTruthy();
    expect(screen.getByText('quebrado')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Remover' }));
    const dialog = screen.getByRole('dialog');
    expect(writes(fetchMock)).toEqual([]);
    await user.click(within(dialog).getByLabelText(/Apagar também os dados/));
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));
    await waitFor(() =>
      expect(writes(fetchMock)).toEqual([['/api/plugins/broken?purge=true', 'DELETE', undefined]]),
    );
  });

  it('plugin inexistente mostra mensagem e volta para a listagem', async () => {
    mockApi((url) =>
      url === '/api/plugins/nope'
        ? json({ error: 'plugin_not_found', message: 'Plugin não encontrado.' }, 404)
        : json({ plugins: [] }),
    );
    const user = userEvent.setup();
    renderApp('/plugins/nope');
    expect((await screen.findByRole('alert')).textContent).toBe('Plugin não encontrado.');
    await user.click(screen.getByRole('button', { name: 'Voltar para a listagem' }));
    expect(await screen.findByText(/Nenhum plugin instalado/)).toBeTruthy();
  });
});

describe('autorizar acesso ao core', () => {
  it('autoriza só o pendente, após confirmação, e recarrega a situação', async () => {
    let granted = false;
    const current = () =>
      plugin({
        status: granted ? 'enabled' : 'failed',
        requires: [{ ...plugin().requires[1]!, granted }],
      });
    const fetchMock = mockApi((url) => {
      if (url === '/api/plugins/contacts/grants') {
        granted = true;
        return json({ message: 'Acesso autorizado.' });
      }
      return url === '/api/plugins/contacts' ? json({ plugin: current() }) : undefined;
    });
    const user = userEvent.setup();
    renderApp('/plugins/contacts');

    await user.click(await screen.findByRole('button', { name: 'Autorizar Consultar membros' }));
    expect(writes(fetchMock)).toEqual([]);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Autorizar' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: /^Autorizar/ })).toBeNull());
    expect(writes(fetchMock)).toEqual([
      ['/api/plugins/contacts/grants', 'POST', JSON.stringify({ scopes: ['members:read'] })],
    ]);
    expect((screen.getByRole('checkbox', { name: 'Habilitado' }) as HTMLInputElement).checked).toBe(
      true,
    );
  });
});

describe('MCP do plugin', () => {
  const tools = [
    { name: 'contacts_list', description: 'Lista contatos.', sharesContactData: true },
  ];
  const open = () =>
    render(
      <MemoryRouter initialEntries={['/plugins/contacts']}>
        <AuthProvider>
          <Routes>
            <Route path="/plugins/:id" element={<PluginForm />} />
            <Route path="/plugins" element={<p>lista</p>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

  it('desliga o MCP sem desabilitar o plugin', async () => {
    const fetchMock = mockApi((url) =>
      url === '/api/plugins/contacts'
        ? json({ plugin: plugin({ mcpTools: tools, mcpEnabled: true }), mcpServer: true })
        : undefined,
    );
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('checkbox', { name: 'Disponibilizar via MCP' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('lista');
    expect(writes(fetchMock)).toEqual([
      [
        '/api/plugins/contacts/mcp',
        'PUT',
        JSON.stringify({ enabled: false, disabledTools: [], writeTools: [] }),
      ],
    ]);
  });

  it('liga uma alteração de plugin sem consultas', async () => {
    const mcpWriteTools = [
      { name: 'contacts_add', description: 'Cria.', sharesContactData: false, enabled: false },
    ];
    const fetchMock = mockApi((url) =>
      url === '/api/plugins/contacts'
        ? json({
            plugin: plugin({ mcpTools: [], mcpWriteTools, mcpEnabled: true }),
            mcpServer: true,
            mcpWrite: true,
          })
        : undefined,
    );
    const user = userEvent.setup();
    open();
    const box = await screen.findByRole('checkbox', { name: 'contacts_add' });
    expect((box as HTMLInputElement).checked).toBe(false);
    await user.click(box);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('lista');
    expect(writes(fetchMock)).toEqual([
      [
        '/api/plugins/contacts/mcp',
        'PUT',
        JSON.stringify({ enabled: true, disabledTools: [], writeTools: ['contacts_add'] }),
      ],
    ]);
  });

  const writeTool = { name: 'contacts_create', description: 'Cria.', sharesContactData: false };
  const readTool = { name: 'contacts_list', description: 'Lista.', sharesContactData: false };
  const withFlags = (mcpServer: boolean, mcpWrite: boolean) =>
    mockApi((url) =>
      url === '/api/plugins/contacts'
        ? json({
            plugin: plugin({
              mcpTools: [readTool],
              mcpWriteTools: [writeTool],
              mcpEnabled: true,
            }),
            mcpServer,
            mcpWrite,
          })
        : undefined,
    );

  it('com o Servidor MCP desativado, avisa e não oferece escolhas', async () => {
    withFlags(false, true);
    open();

    await screen.findByText(/porque o Servidor MCP está desativado/);
    expect(screen.queryByRole('checkbox', { name: 'Disponibilizar via MCP' })).toBeNull();
    expect(screen.queryByText('contacts_list')).toBeNull();
    expect(screen.queryByText('contacts_create')).toBeNull();
  });

  it('com as alterações desativadas, só oferece as consultas', async () => {
    withFlags(true, false);
    open();

    await screen.findByText(/porque Alterações\s+via MCP está desativado/);
    expect(screen.getByText('contacts_list')).toBeTruthy();
    expect(screen.queryByText('contacts_create')).toBeNull();
  });

  it('plugin sem ferramentas não mostra a chave', async () => {
    mockApi((url) =>
      url === '/api/plugins/contacts' ? json({ plugin: plugin({ mcpTools: [] }) }) : undefined,
    );
    open();
    await screen.findByText('Este plugin não oferece ferramentas MCP.');
    expect(screen.queryByRole('checkbox', { name: 'Disponibilizar via MCP' })).toBeNull();
  });
});
