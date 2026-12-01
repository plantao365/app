// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SettingsPage } from '../pages/SettingsPage';
import { ToastViewport } from '../toast/ToastViewport';
import { toast } from '../toast/toast-store';
import { ParameterForm } from './ParameterForm';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function mockApi(allowConsecutiveShifts: boolean) {
  const fetchMock = vi.fn((url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    if (url === '/api/parameters' && method === 'GET') {
      return Promise.resolve(json({ allowConsecutiveShifts }));
    }
    if (url === '/api/parameters' && method === 'PUT') {
      return Promise.resolve(new Response(init.body as string, { status: 200 }));
    }
    return Promise.resolve(json({}, 404));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderApp(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/settings/parameters/:key" element={<ParameterForm />} />
      </Routes>
      <ToastViewport />
    </MemoryRouter>,
  );
}

const putCall = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'PUT');

afterEach(() => {
  cleanup();
  toast.clear();
  vi.unstubAllGlobals();
});

describe('configurações > parâmetros: listagem', () => {
  it('mostra o valor atual e filtra por texto', async () => {
    mockApi(false);
    const user = userEvent.setup();
    renderApp('/settings');
    expect(await screen.findByText('Não permitido')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Editar Mesma pessoa em dias seguidos' })).toBeTruthy();

    await user.type(screen.getByRole('searchbox'), 'zzz');
    expect(screen.getByText('Nenhum registro encontrado para os filtros aplicados.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(screen.getByText('Não permitido')).toBeTruthy();
  });
});

describe('configurações > parâmetros: formulário', () => {
  it('carrega o valor, salva e volta à listagem', async () => {
    const fetchMock = mockApi(true);
    const user = userEvent.setup();
    renderApp('/settings/parameters/consecutive-shifts');
    const allowed = (await screen.findByRole('radio', { name: 'Permitido' })) as HTMLInputElement;
    expect(allowed.checked).toBe(true);

    await user.click(screen.getByRole('radio', { name: 'Não permitido' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Configurações' })).toBeTruthy(),
    );
    expect(JSON.parse((putCall(fetchMock)![1] as RequestInit).body as string)).toEqual({
      allowConsecutiveShifts: false,
    });
  });

  it('parâmetro inexistente mostra mensagem e link de volta', async () => {
    mockApi(true);
    renderApp('/settings/parameters/nope');
    expect(await screen.findByText('Parâmetro não encontrado.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Voltar para a listagem' })).toBeTruthy();
  });

  it('cancelar volta sem salvar', async () => {
    const fetchMock = mockApi(true);
    const user = userEvent.setup();
    renderApp('/settings/parameters/consecutive-shifts');
    await screen.findByRole('radio', { name: 'Permitido' });
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Configurações' })).toBeTruthy(),
    );
    expect(putCall(fetchMock)).toBeUndefined();
  });
});
