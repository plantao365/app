// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { meFor } from '../test/permissions';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Can, PageHeader, definePluginWeb } from '@plantao365/web-sdk';
import { App } from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { PluginProvider, usePlugins } from './PluginContext';
import { Slot } from './Slot';
import { registerPluginSdk } from './sdk-host';
import type { LoadedPlugin, PluginLoader } from './types';

const demo = definePluginWeb({
  routes: [
    {
      path: '',
      component: () => <PageHeader title="Contatos de emergência" description="Quem acionar" />,
    },
    {
      path: 'admin',
      permission: 'demo.contact:edit',
      component: () => (
        <>
          <p>Configuração dos contatos</p>
          <Can permission="demo.contact:delete" fallback={<p>Sem exclusão</p>}>
            <button type="button">Excluir contato</button>
          </Can>
        </>
      ),
    },
  ],
  nav: [
    { label: 'Contatos', group: 'schedule', icon: ['M3 12h18'] },
    { label: 'Config. contatos', group: 'admin', path: 'admin', permission: 'demo.contact:edit' },
  ],
  slots: {
    home: () => <p>Aviso do plugin na home</p>,
    'profile.sections': () => <p>Seção do plugin</p>,
  },
});

const integrationsPlugin = definePluginWeb({
  routes: [{ path: '', component: () => <PageHeader title="Splunk On-Call" /> }],
  nav: [{ label: 'Splunk', group: 'integrations' }],
});

const loaded = (over: Partial<LoadedPlugin> = {}): LoadedPlugin => ({
  id: 'demo',
  name: 'Demo',
  module: demo,
  error: null,
  ...over,
});

let plugins: LoadedPlugin[] = [];
vi.mock('./loader', () => ({ loadFederatedPlugins: () => Promise.resolve(plugins) }));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Permissões de plugin entram na lista efetiva; o papel de teste só dá as do core.
const user = (role: 'manager' | 'member', extra: string[] = []) => {
  const me = meFor(role);
  return { ...me, permissions: [...(me.permissions ?? []), ...extra] };
};

const manifest = {
  plugins: [
    {
      id: 'demo',
      name: 'Demo',
      version: '1.0.0',
      web: { entry: '/plugins-assets/demo/1.0.0/web/remoteEntry.js', remote: 'plugin_demo' },
    },
  ],
};

function stubApi(
  role: 'manager' | 'member',
  manifestStatus = 200,
  extra: string[] = [],
  manifestBody: unknown = manifest,
) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (url === '/auth/me') return Promise.resolve(json(user(role, extra)));
      if (url === '/api/teams') return Promise.resolve(json([{ id: 't1', name: 'Infra', role }]));
      if (url === '/api/plugins/manifest')
        return Promise.resolve(json(manifestBody, manifestStatus));
      return Promise.resolve(json({}));
    }),
  );
}

const renderApp = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );

beforeAll(() => registerPluginSdk());

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  plugins = [];
});

describe('kernel de plugins no front', () => {
  it('mostra o item de menu e a tela do plugin com os componentes nativos do web-sdk', async () => {
    plugins = [loaded()];
    stubApi('member');
    renderApp('/ext/demo');
    expect(await screen.findByRole('heading', { name: 'Contatos de emergência' })).toBeTruthy();
    expect(screen.getByText('Quem acionar').closest('.ui-header')).not.toBeNull();
    // escopo do CSS do plugin
    expect(screen.getByText('Quem acionar').closest('.plg-demo')).not.toBeNull();
    const link = screen.getByRole('link', { name: /Contatos/ });
    expect(link.getAttribute('href')).toBe('/ext/demo');
    expect(link.querySelector('svg path')?.getAttribute('d')).toBe('M3 12h18');
  });

  it('cria a seção Integrações declarada no manifesto e põe o item do plugin nela', async () => {
    plugins = [
      loaded({ id: 'splunk-on-call', name: 'Splunk On-Call', module: integrationsPlugin }),
    ];
    stubApi('member', 200, [], {
      plugins: [
        {
          id: 'splunk-on-call',
          name: 'Splunk On-Call',
          version: '1.0.0',
          navGroups: [{ id: 'integrations', label: 'Integrações' }],
          web: {
            entry: '/plugins-assets/splunk-on-call/1.0.0/web/remoteEntry.js',
            remote: 'plugin_splunk_on_call',
          },
        },
      ],
    });
    renderApp('/home');
    const toggle = await screen.findByRole('button', { name: 'Integrações' });
    const section = toggle.closest('.nav-group') as HTMLElement;
    expect(
      within(section)
        .getByRole('link', { name: /Splunk/ })
        .getAttribute('href'),
    ).toBe('/ext/splunk-on-call');
  });

  it('sem declaração no manifesto, o item da seção desconhecida aparece em Gestão', async () => {
    plugins = [
      loaded({ id: 'splunk-on-call', name: 'Splunk On-Call', module: integrationsPlugin }),
    ];
    stubApi('member');
    renderApp('/home');
    await screen.findByRole('link', { name: /Splunk/ });
    expect(screen.queryByRole('button', { name: 'Integrações' })).toBeNull();
  });

  it('mostra na home o conteúdo do plugin, junto da marca do app', async () => {
    plugins = [loaded()];
    stubApi('member');
    renderApp('/home');
    const content = await screen.findByText('Aviso do plugin na home');
    expect(content.closest('[data-slot="home"]')?.classList.contains('plg-demo')).toBe(true);
    expect(document.querySelector('.home-mark svg')).not.toBeNull();
  });

  it('respeita a permissão da rota do plugin', async () => {
    plugins = [loaded()];
    stubApi('member');
    renderApp('/ext/demo/admin');
    expect(await screen.findByText('Acesso restrito')).toBeTruthy();
    expect(screen.queryByText('Configuração dos contatos')).toBeNull();
  });

  it('papel com a permissão do plugin acessa a rota; o botão segue <Can>', async () => {
    plugins = [loaded()];
    stubApi('member', 200, ['demo.contact:edit']);
    renderApp('/ext/demo/admin');
    expect(await screen.findByText('Configuração dos contatos')).toBeTruthy();
    expect(screen.getByText('Sem exclusão')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Excluir contato' })).toBeNull();
    expect(screen.getByRole('link', { name: /Config. contatos/ })).toBeTruthy();
    cleanup();
    stubApi('member', 200, ['demo.contact:edit', 'demo.contact:delete']);
    renderApp('/ext/demo/admin');
    expect(await screen.findByRole('button', { name: 'Excluir contato' })).toBeTruthy();
  });

  it('item de menu e rota do plugin somem sem a permissão (gestor do core não basta)', async () => {
    plugins = [loaded()];
    stubApi('manager');
    renderApp('/ext/demo/admin');
    expect(await screen.findByText('Acesso restrito')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Config. contatos/ })).toBeNull();
    expect(screen.getByRole('link', { name: /^Contatos/ })).toBeTruthy();
  });

  it('plugin inexistente é página não encontrada; front que falhou mostra aviso', async () => {
    plugins = [loaded({ module: null, error: 'falhou' })];
    stubApi('member');
    renderApp('/ext/nope');
    expect(await screen.findByText('Página não encontrada')).toBeTruthy();
    cleanup();
    renderApp('/ext/demo');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Não foi possível carregar a extensão Demo.',
    );
  });

  it('sem manifesto (erro na API) o app segue sem itens de plugin', async () => {
    plugins = [loaded()];
    stubApi('member', 500);
    renderApp('/ext/demo');
    expect(await screen.findByText('Página não encontrada')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Contatos/ })).toBeNull();
  });
});

describe('recarga sem atualizar a página', () => {
  it('remover um plugin tira o item do menu na hora', async () => {
    plugins = [loaded()];
    let removed = false;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (url === '/auth/me') return Promise.resolve(json(user('manager')));
        if (url === '/api/teams') {
          return Promise.resolve(json([{ id: 't1', name: 'Infra', role: 'manager' }]));
        }
        if (url === '/api/plugins/manifest') {
          return Promise.resolve(json(removed ? { plugins: [] } : manifest));
        }
        if (url === '/api/plugins/demo' && init?.method === 'DELETE') {
          removed = true;
          return Promise.resolve(json({}));
        }
        if (url === '/api/plugins/demo') {
          return Promise.resolve(
            json({
              plugin: {
                id: 'demo',
                name: 'Demo',
                version: '1.0.0',
                description: null,
                status: 'enabled',
                error: null,
                settings: {},
                settingsSchema: null,
                plantao365: null,
                requires: [],
              },
            }),
          );
        }
        return Promise.resolve(json({ plugins: [] }));
      }),
    );
    renderApp('/plugins/demo');
    expect(await screen.findByRole('link', { name: /Contatos/ })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Remover' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remover' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: /Contatos/ })).toBeNull());
  });
});

describe('reload de plugins', () => {
  it('relê as permissões efetivas, que incluem as do plugin recém-habilitado', async () => {
    stubApi('manager');
    const Trigger = () => {
      const { reload } = usePlugins();
      return (
        <button type="button" onClick={reload}>
          recarregar
        </button>
      );
    };
    render(
      <AuthProvider>
        <PluginProvider loader={() => Promise.resolve([])}>
          <Trigger />
        </PluginProvider>
      </AuthProvider>,
    );
    const meCalls = () =>
      (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(
        ([url]) => url === '/auth/me',
      ).length;
    fireEvent.click(await screen.findByRole('button', { name: 'recarregar' }));
    const before = meCalls();
    fireEvent.click(screen.getByRole('button', { name: 'recarregar' }));
    await waitFor(() => expect(meCalls()).toBeGreaterThan(before));
  });
});

describe('Slot', () => {
  it('renderiza o conteúdo dos plugins e isola o que quebra', async () => {
    stubApi('member');
    const Broken = () => {
      throw new Error('boom');
    };
    const loader: PluginLoader = () =>
      Promise.resolve([
        loaded({
          id: 'broken',
          name: 'Quebrado',
          module: { slots: { 'profile.sections': Broken } },
        }),
        loaded(),
      ]);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <AuthProvider>
        <PluginProvider loader={loader}>
          <Slot name="profile.sections" />
          <Slot name="schedule.toolbar" />
        </PluginProvider>
      </AuthProvider>,
    );
    expect((await screen.findByText('Seção do plugin')).closest('.plg-demo')).not.toBeNull();
    expect(screen.getByRole('alert').textContent).toContain(
      'A extensão Quebrado não pôde ser exibida.',
    );
    expect(document.querySelectorAll('[data-slot="schedule.toolbar"]')).toHaveLength(0);
  });
});
