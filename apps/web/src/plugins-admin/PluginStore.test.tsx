// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { PluginsPage } from '../pages/PluginsPage';
import { ToastViewport } from '../toast/ToastViewport';
import { toast } from '../toast/toast-store';
import { PLUGIN_STORE_ENABLED } from './paths';
import { PluginUploadForm } from './PluginUploadForm';
import { StorePluginForm } from './StorePluginForm';
import type { PluginReview, StoreItem } from './types';

vi.mock('../auth/AuthContext', () =>
  import('../test/mock-auth').then((m) => m.authModule('manager')),
);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const item = (over: Partial<StoreItem> = {}): StoreItem => ({
  id: 'contacts',
  name: 'Contatos de emergência',
  description: 'Quem acionar.',
  repository: null,
  versions: [
    { version: '2.0.0', compatible: false },
    { version: '1.1.0', compatible: true },
    { version: '1.0.0', compatible: true },
  ],
  latest: '1.1.0',
  installedVersion: '1.0.0',
  updateAvailable: true,
  ...over,
});

function mockApi(handler: (url: string) => Response | undefined) {
  const fetchMock = vi.fn((url: string, init?: RequestInit) =>
    Promise.resolve(handler(url) ?? json(init?.method === 'GET' ? { plugins: [] } : {})),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const writes = (fetchMock: ReturnType<typeof mockApi>) =>
  fetchMock.mock.calls
    .filter(([, init]) => (init?.method ?? 'GET') !== 'GET')
    .map(([url, init]) => [url, init?.method, init?.body]);

const renderApp = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/plugins" element={<PluginsPage />} />
        <Route path="/plugins/upload" element={<PluginUploadForm />} />
        <Route path="/plugins/:id/update" element={<PluginUploadForm />} />
        <Route path="/plugins/store/:id" element={<StorePluginForm />} />
        <Route path="/plugins/:id" element={<p>formulário do plugin</p>} />
      </Routes>
      <ToastViewport />
    </MemoryRouter>,
  );

afterEach(() => {
  cleanup();
  toast.clear();
  vi.unstubAllGlobals();
});

describe.skipIf(PLUGIN_STORE_ENABLED)('loja desligada (até a v3)', () => {
  it('não mostra a aba, nem consulta o catálogo pelo link antigo', async () => {
    const fetchMock = mockApi(() => undefined);
    renderApp('/plugins?tab=store');
    expect(await screen.findByText(/^Nenhum plugin instalado\./)).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Loja' })).toBeNull();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/plugins']);
  });
});

describe.skipIf(!PLUGIN_STORE_ENABLED)('loja de plugins', () => {
  const catalog = (url: string) =>
    url === '/api/plugins/catalog' ? json({ plugins: [item()] }) : undefined;

  it('lista com a situação, busca sem acento e atualiza para a versão compatível', async () => {
    const fetchMock = mockApi((url) =>
      url === '/api/plugins/catalog/contacts/inspect'
        ? json({ review: review({ requires: [] }) })
        : catalog(url),
    );
    const user = userEvent.setup();
    renderApp('/plugins?tab=store');
    const table = await screen.findByRole('table', { name: 'Loja de plugins' });
    expect(table.textContent).toContain('Atualização disponível');
    await user.type(screen.getByPlaceholderText('Buscar por nome ou descrição'), 'emergencia');
    expect(within(table).getAllByRole('row')).toHaveLength(2);

    await user.click(screen.getByRole('link', { name: 'Abrir Contatos de emergência' }));
    const select = (await screen.findByLabelText('Versão')) as HTMLSelectElement;
    expect(select.value).toBe('1.1.0');
    await user.selectOptions(select, '1.0.0');
    expect(
      (screen.getByRole('button', { name: 'Já instalada' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await user.selectOptions(select, '1.1.0');
    await user.click(screen.getByRole('button', { name: 'Atualizar' }));
    expect(await screen.findByText('formulário do plugin')).toBeTruthy();
    expect(writes(fetchMock)).toEqual([
      ['/api/plugins/catalog/contacts/inspect', 'POST', JSON.stringify({ version: '1.1.0' })],
      ['/api/plugins/catalog/contacts/install', 'POST', JSON.stringify({ version: '1.1.0' })],
    ]);
  });

  it('versão que pede acesso mostra a revisão e instala com o que foi marcado', async () => {
    const fetchMock = mockApi((url) =>
      url === '/api/plugins/catalog/contacts/inspect'
        ? json({ review: review({ installedVersion: '1.0.0' }) })
        : catalog(url),
    );
    const user = userEvent.setup();
    renderApp('/plugins/store/contacts');
    await user.click(await screen.findByRole('button', { name: 'Atualizar' }));
    await user.click(await screen.findByRole('checkbox', { name: /Consultar membros/ }));
    expect(writes(fetchMock)).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Atualizar' }));
    expect(await screen.findByText('formulário do plugin')).toBeTruthy();
    expect(writes(fetchMock).at(-1)).toEqual([
      '/api/plugins/catalog/contacts/install',
      'POST',
      JSON.stringify({ version: '1.1.0', grants: ['members:read'] }),
    ]);
  });

  it('loja fora do ar mostra o motivo; plugin inexistente volta para a loja', async () => {
    mockApi((url) =>
      url === '/api/plugins/catalog'
        ? json({ error: 'store_unavailable', message: 'Loja indisponível.' }, 502)
        : undefined,
    );
    renderApp('/plugins?tab=store');
    expect((await screen.findByRole('alert')).textContent).toBe('Loja indisponível.');
    cleanup();
    mockApi(catalog);
    renderApp('/plugins/store/nada');
    expect((await screen.findByRole('alert')).textContent).toBe('Plugin não encontrado na loja.');
  });
});

const review = (over: Partial<PluginReview> = {}): PluginReview => ({
  plugin: { id: 'contacts', name: 'Contatos', version: '1.1.0', description: null },
  installedVersion: null,
  kernel: { required: '^2.0.0', current: '2.0.0', compatible: true },
  app: { required: '>=1.33.0 <2.0.0', current: '1.33.0', compatible: true },
  compatible: true,
  requires: [
    {
      scope: 'schedule:read',
      label: 'Consultar a escala',
      description: 'Ler os plantões publicados.',
      reason: 'Mostrar quem está de plantão.',
      granted: false,
    },
    {
      scope: 'members:read',
      label: 'Consultar membros',
      description: 'Ler os membros.',
      reason: 'Listar a equipe.',
      granted: false,
    },
  ],
  permissions: [
    { key: 'contacts.contact:view', label: 'Ver contatos', description: 'Ver os contatos.' },
  ],
  ...over,
});

const reviewApi = (r: PluginReview = review()) =>
  mockApi((url) => (url === '/api/plugins/inspect' ? json({ review: r }) : undefined));

const pick = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.upload(screen.getByLabelText('Pacote (.p365)'), new File(['abc'], 'a.p365'));
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await screen.findByRole('heading', { name: 'Revisar “Contatos”' });
};

describe('instalar de arquivo', () => {
  it('exige o pacote e avisa do risco antes de revisar', async () => {
    const fetchMock = mockApi(() => undefined);
    const user = userEvent.setup();
    renderApp('/plugins/upload');
    await user.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(screen.getByRole('alert').textContent).toBe('Escolha o pacote.');
    expect(screen.getByText(/instalar um plugin executa código no servidor/)).toBeTruthy();
    expect(writes(fetchMock)).toEqual([]);
  });

  it('revisa antes de instalar: compatibilidade, acessos e permissões; nada é gravado ainda', async () => {
    const fetchMock = reviewApi();
    const user = userEvent.setup();
    renderApp('/plugins/upload');
    await pick(user);

    expect(screen.getByText(/exige >=1.33.0 <2.0.0; esta instalação é a 1.33.0/)).toBeTruthy();
    expect(screen.queryByText(/Mostrar quem está de plantão/)).toBeNull();
    const hint = screen.getByRole('button', { name: 'Sobre Consultar a escala' });
    await user.click(hint);
    expect(screen.getByText(/Mostrar quem está de plantão/)).toBeTruthy();
    await user.click(hint);
    expect(screen.queryByText(/Mostrar quem está de plantão/)).toBeNull();
    expect(screen.getByText(/contacts.contact:view/)).toBeTruthy();
    // #213: deixa claro que marcar/desmarcar escopo não isola o plugin.
    expect(screen.getByText(/não são uma barreira de segurança/)).toBeTruthy();
    // Autorização é explícita: nada vem marcado.
    expect(
      (screen.getByRole('checkbox', { name: /Consultar a escala/ }) as HTMLInputElement).checked,
    ).toBe(false);
    expect(writes(fetchMock)).toEqual([['/api/plugins/inspect', 'POST', '{"archive":"YWJj"}']]);
  });

  it('instala só com os acessos autorizados, após aceitar o risco', async () => {
    const fetchMock = reviewApi();
    const user = userEvent.setup();
    renderApp('/plugins/upload');
    await pick(user);

    await user.click(screen.getByRole('checkbox', { name: /Consultar a escala/ }));
    await user.click(screen.getByRole('button', { name: 'Instalar' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' }));
    expect(writes(fetchMock)).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Instalar' }));
    await user.click(screen.getByRole('button', { name: 'Aceito o risco, instalar' }));
    await waitFor(() =>
      expect(writes(fetchMock).at(-1)).toEqual([
        '/api/plugins',
        'POST',
        JSON.stringify({ archive: 'YWJj', acceptRisk: true, grants: ['schedule:read'] }),
      ]),
    );
  });

  it('pacote incompatível mostra o motivo e bloqueia a instalação', async () => {
    reviewApi(
      review({
        compatible: false,
        app: { required: '>=2.0.0', current: '1.33.0', compatible: false },
      }),
    );
    const user = userEvent.setup();
    renderApp('/plugins/upload');
    await pick(user);
    expect(screen.getByRole('alert').textContent).toMatch(/não é compatível/);
    expect((screen.getByRole('button', { name: 'Instalar' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('cancelar a revisão volta à escolha do pacote', async () => {
    reviewApi();
    const user = userEvent.setup();
    renderApp('/plugins/upload');
    await pick(user);
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByLabelText('Pacote (.p365)')).toBeTruthy();
  });

  it.each([
    ['habilita', json({ message: 'Plugin habilitado.' }), 'Plugin habilitado.'],
    ['falha ao habilitar', json({ message: 'O plugin não subiu.' }, 422), 'O plugin não subiu.'],
  ])('com a opção marcada, instala e %s, voltando à lista', async (_, response, message) => {
    const fetchMock = mockApi((url) => {
      if (url === '/api/plugins/inspect') return json({ review: review() });
      if (url === '/api/plugins/contacts/enable') return response.clone();
      return undefined;
    });
    const user = userEvent.setup();
    renderApp('/plugins/upload');
    await pick(user);
    await user.click(screen.getByRole('checkbox', { name: /Habilitar após instalar/ }));
    await user.click(screen.getByRole('button', { name: 'Instalar' }));
    await user.click(screen.getByRole('button', { name: 'Aceito o risco, instalar' }));
    expect(await screen.findByText(/^Nenhum plugin instalado\./)).toBeTruthy();
    expect(screen.getByText(message)).toBeTruthy();
    expect(writes(fetchMock).map(([url]) => url)).toEqual([
      '/api/plugins/inspect',
      '/api/plugins',
      '/api/plugins/contacts/enable',
    ]);
  });
});

describe('ferramentas MCP na revisão', () => {
  it('mostra a chave ligada e envia a escolha na instalação', async () => {
    const fetchMock = reviewApi(
      review({
        mcpTools: [{ name: 'contacts_list', description: 'Contatos.', sharesContactData: true }],
      }),
    );
    const user = userEvent.setup();
    renderApp('/plugins/upload');
    await pick(user);
    expect(screen.getByText('Envia e-mail e telefone ao provedor do assistente.')).toBeTruthy();
    const toggle = screen.getByRole('checkbox', { name: 'Disponibilizar via MCP' });
    expect((toggle as HTMLInputElement).checked).toBe(true);
    await user.click(toggle);
    await user.click(screen.getByRole('button', { name: 'Instalar' }));
    await user.click(screen.getByRole('button', { name: 'Aceito o risco, instalar' }));
    await screen.findByText(/^Nenhum plugin instalado\./);
    const [, , body] = writes(fetchMock).find(([url]) => url === '/api/plugins')!;
    expect(JSON.parse(body as string)).toMatchObject({
      mcpEnabled: false,
      mcpDisabledTools: [],
      mcpWriteTools: [],
    });
  });

  it('separa consultas de alterações e envia só as alterações marcadas', async () => {
    const tool = (name: string, enabled: boolean) => ({
      name,
      description: 'Ferramenta.',
      sharesContactData: false,
      enabled,
    });
    const fetchMock = reviewApi(
      review({
        mcpTools: [tool('list', true)],
        mcpWriteTools: [tool('create', false), tool('delete', false)],
      }),
    );
    const user = userEvent.setup();
    renderApp('/plugins/upload');
    await pick(user);
    expect(screen.getByText('Consultas · 1 de 1 habilitadas')).toBeTruthy();
    expect(screen.getByText('Alterações · 0 de 2 habilitadas')).toBeTruthy();
    // "Marcar todas" é da lista dela: não mexe na outra.
    await user.click(screen.getByRole('checkbox', { name: 'list' }));
    await user.click(screen.getByRole('button', { name: 'Marcar todas' }));
    await user.click(screen.getByRole('checkbox', { name: 'delete' }));
    await user.click(screen.getByRole('button', { name: 'Instalar' }));
    await user.click(screen.getByRole('button', { name: 'Aceito o risco, instalar' }));
    await screen.findByText(/^Nenhum plugin instalado\./);
    const [, , body] = writes(fetchMock).find(([url]) => url === '/api/plugins')!;
    expect(JSON.parse(body as string)).toMatchObject({
      mcpEnabled: true,
      mcpDisabledTools: ['list'],
      mcpWriteTools: ['create'],
    });
  });

  it('ferramenta nova vem desmarcada e lista longa sem novidade vem recolhida', async () => {
    const tool = (name: string, isNew = false) => ({
      name,
      description: 'Consulta.',
      sharesContactData: false,
      enabled: true,
      isNew,
    });
    reviewApi(review({ mcpTools: [tool('a'), tool('b', true)] }));
    const user = userEvent.setup();
    renderApp('/plugins/upload');
    await pick(user);
    const box = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
    expect(box('a').checked).toBe(true);
    expect(box('b').checked).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Desmarcar todas' }));
    expect(screen.getByText('Consultas · 0 de 2 habilitadas')).toBeTruthy();
    cleanup();

    reviewApi(review({ mcpTools: ['a', 'b', 'c', 'd', 'e', 'f'].map((n) => tool(n)) }));
    renderApp('/plugins/upload');
    await pick(user);
    expect(screen.getByText(/^Consultas ·/).closest('details')!.open).toBe(false);
  });
});

describe('atualizar plugin instalado', () => {
  const reviewOf = (over: Partial<PluginReview> = {}) =>
    review({ installedVersion: '1.0.0', requires: [], permissions: [], ...over });

  it('revisa o pacote, atualiza pela rota do plugin e volta ao formulário dele', async () => {
    const fetchMock = mockApi((url) =>
      url === '/api/plugins/inspect' ? json({ review: reviewOf() }) : undefined,
    );
    const user = userEvent.setup();
    renderApp('/plugins/contacts/update');
    expect(screen.getByRole('heading', { name: 'Atualizar contacts' })).toBeTruthy();
    await pick(user);
    expect(screen.queryByText('Depois de instalar')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Atualizar' }));
    await user.click(screen.getByRole('button', { name: 'Aceito o risco, atualizar' }));
    expect(await screen.findByText('formulário do plugin')).toBeTruthy();
    expect(writes(fetchMock).map(([url, method]) => [url, method])).toEqual([
      ['/api/plugins/inspect', 'POST'],
      ['/api/plugins/contacts/update', 'POST'],
    ]);
  });

  it.each([
    [
      'pacote de outro plugin',
      { plugin: { id: 'outro', name: 'Outro', version: '2.0.0', description: null } },
      /é do plugin outro, não de contacts/,
    ],
    [
      'versão igual à instalada',
      { plugin: { id: 'contacts', name: 'Contatos', version: '1.0.0', description: null } },
      /não é mais nova que a instalada \(1.0.0\)/,
    ],
    [
      'versão menor que a instalada',
      { plugin: { id: 'contacts', name: 'Contatos', version: '0.9.0', description: null } },
      /não é mais nova/,
    ],
  ] as const)('recusa %s sem passar para a revisão', async (_, over, message) => {
    const fetchMock = mockApi((url) =>
      url === '/api/plugins/inspect' ? json({ review: reviewOf(over) }) : undefined,
    );
    const user = userEvent.setup();
    renderApp('/plugins/contacts/update');
    await user.upload(screen.getByLabelText('Pacote (.p365)'), new File(['abc'], 'a.p365'));
    await user.click(screen.getByRole('button', { name: 'Revisar' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(message);
    expect(writes(fetchMock).map(([url]) => url)).toEqual(['/api/plugins/inspect']);
  });
});
