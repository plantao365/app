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
import type { StoreItem } from './types';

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
    const fetchMock = mockApi(catalog);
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
      ['/api/plugins/catalog/contacts/install', 'POST', JSON.stringify({ version: '1.1.0' })],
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

describe('instalar de arquivo', () => {
  it('exige o pacote, avisa do risco e só envia em base64 após confirmar', async () => {
    const fetchMock = mockApi(() => undefined);
    const user = userEvent.setup();
    renderApp('/plugins/upload');
    await user.click(screen.getByRole('button', { name: 'Instalar' }));
    expect(screen.getByRole('alert').textContent).toBe('Escolha o pacote.');
    await user.upload(screen.getByLabelText('Pacote (.p365)'), new File(['abc'], 'a.p365'));
    expect(screen.getByText(/instalar um plugin executa código no servidor/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Instalar' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes(fetchMock)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Instalar' }));
    await user.click(screen.getByRole('button', { name: 'Aceito o risco, instalar' }));
    await waitFor(() =>
      expect(writes(fetchMock)).toEqual([
        ['/api/plugins', 'POST', JSON.stringify({ archive: 'YWJj', acceptRisk: true })],
      ]),
    );
  });

  it.each([
    ['habilita', json({ message: 'Plugin habilitado.' }), 'Plugin habilitado.'],
    ['falha ao habilitar', json({ message: 'O plugin não subiu.' }, 422), 'O plugin não subiu.'],
  ])('com a opção marcada, instala e %s, voltando à lista', async (_, response, message) => {
    const fetchMock = mockApi((url) => {
      if (url === '/api/plugins/contacts/enable') return response.clone();
      return undefined;
    });
    // O GET da lista e o POST de instalação usam a mesma URL.
    fetchMock.mockImplementationOnce(() => Promise.resolve(json({ plugin: { id: 'contacts' } })));
    const user = userEvent.setup();
    renderApp('/plugins/upload');
    await user.upload(screen.getByLabelText('Pacote (.p365)'), new File(['abc'], 'a.p365'));
    await user.click(screen.getByRole('checkbox', { name: /Habilitar após instalar/ }));
    await user.click(screen.getByRole('button', { name: 'Instalar' }));
    await user.click(screen.getByRole('button', { name: 'Aceito o risco, instalar' }));
    expect(await screen.findByText(/^Nenhum plugin instalado\./)).toBeTruthy();
    expect(screen.getByText(message)).toBeTruthy();
    expect(writes(fetchMock).map(([url]) => url)).toEqual([
      '/api/plugins',
      '/api/plugins/contacts/enable',
    ]);
  });
});
