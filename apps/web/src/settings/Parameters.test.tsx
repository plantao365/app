// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SettingsPage } from '../pages/SettingsPage';
import { ToastViewport } from '../toast/ToastViewport';
import { toast } from '../toast/toast-store';
import { ParameterForm } from './ParameterForm';

let permissions: string[] = [];
vi.mock('../auth/usePermissions', () => {
  const can = (p: string) => permissions.includes(p);
  return { usePermissions: () => ({ can }) };
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function mockApi(
  allowConsecutiveShifts: boolean,
  auditDays = 90,
  includePendingMembers = false,
  generationWindowDays = 45,
) {
  const fetchMock = vi.fn((url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    if (url === '/api/parameters' && method === 'GET') {
      return Promise.resolve(
        json({ allowConsecutiveShifts, includePendingMembers, generationWindowDays }),
      );
    }
    if (url === '/api/parameters/audit-retention' && method === 'GET') {
      return Promise.resolve(json({ days: auditDays }));
    }
    if (url === '/api/parameters/audit-retention' && method === 'PUT') {
      return Promise.resolve(new Response(init.body as string, { status: 200 }));
    }
    if (url === '/api/parameters' && method === 'PUT') {
      return Promise.resolve(new Response(init.body as string, { status: 200 }));
    }
    if (url === '/api/parameters/mcp') {
      return Promise.resolve(
        method === 'PUT'
          ? new Response(init.body as string, { status: 200 })
          : json({ enabled: false, writeEnabled: false }),
      );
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
  permissions = [];
});

describe('configurações > parâmetros: MCP', () => {
  it('não aparece nem é consultado sem mcp:edit', async () => {
    const fetchMock = mockApi(true);
    renderApp('/settings');
    expect(await screen.findByText('Janela de geração da escala')).toBeTruthy();
    expect(screen.queryByText('Servidor MCP')).toBeNull();
    expect(fetchMock.mock.calls.some((c) => c[0] === '/api/parameters/mcp')).toBe(false);
  });

  it('a rota de edição sem mcp:edit mostra parâmetro não encontrado', async () => {
    mockApi(true);
    renderApp('/settings/parameters/mcp-server');
    expect(await screen.findByText('Parâmetro não encontrado.')).toBeTruthy();
  });

  it('lista e liga o servidor', async () => {
    permissions = ['mcp:edit'];
    const fetchMock = mockApi(true);
    const user = userEvent.setup();
    renderApp('/settings');
    expect(await screen.findByText('Desligado')).toBeTruthy();

    await user.click(screen.getByRole('link', { name: 'Editar Servidor MCP' }));
    await user.click(await screen.findByRole('radio', { name: 'Ligado' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(putCall(fetchMock)).toBeTruthy());
    expect(putCall(fetchMock)![0]).toBe('/api/parameters/mcp');
    expect(JSON.parse((putCall(fetchMock)![1] as RequestInit).body as string)).toEqual({
      enabled: true,
    });
  });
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

  it('lista o parâmetro de convites pendentes com o valor atual', async () => {
    mockApi(true, 90, true);
    renderApp('/settings');
    expect(await screen.findByText('Sim')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Editar Considerar convites pendentes na escala' }),
    ).toBeTruthy();
  });

  it('lista a retenção da auditoria com o valor atual', async () => {
    permissions = ['audit:view', 'audit:manage'];
    mockApi(true, 30);
    renderApp('/settings');
    expect(await screen.findByText('30 dias')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Editar Retenção do histórico de auditoria' }),
    ).toBeTruthy();
  });
});

describe('configurações > parâmetros: janela de geração', () => {
  it('lista o valor atual', async () => {
    mockApi(true, 90, false, 45);
    renderApp('/settings');
    expect(await screen.findByText('45 dias')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Editar Janela de geração da escala' })).toBeTruthy();
  });

  it('salva o valor e bloqueia fora de 1 a 365', async () => {
    const fetchMock = mockApi(true, 90, false, 45);
    const user = userEvent.setup();
    renderApp('/settings/parameters/generation-window');
    const input = (await screen.findByLabelText(/Dias à frente/)) as HTMLInputElement;
    expect(input.value).toBe('45');

    await user.clear(input);
    await user.type(input, '400');
    expect(screen.getByRole('alert').textContent).toContain('entre 1 e 365');
    expect((screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement).disabled).toBe(
      true,
    );

    await user.clear(input);
    await user.type(input, '60');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Configurações' })).toBeTruthy(),
    );
    expect(JSON.parse((putCall(fetchMock)![1] as RequestInit).body as string)).toEqual({
      generationWindowDays: 60,
    });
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

  it('retenção da auditoria: salva os dias informados', async () => {
    permissions = ['audit:view', 'audit:manage'];
    const fetchMock = mockApi(true, 90);
    const user = userEvent.setup();
    renderApp('/settings/parameters/audit-retention');
    const input = (await screen.findByLabelText(/Dias de retenção/)) as HTMLInputElement;
    expect(input.value).toBe('90');

    await user.clear(input);
    await user.type(input, '30');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Configurações' })).toBeTruthy(),
    );
    const call = putCall(fetchMock)!;
    expect(call[0]).toBe('/api/parameters/audit-retention');
    expect(JSON.parse((call[1] as RequestInit).body as string)).toEqual({ days: 30 });
  });

  it('convites pendentes: carrega o valor e salva só o campo do parâmetro', async () => {
    const fetchMock = mockApi(true, 90, false);
    const user = userEvent.setup();
    renderApp('/settings/parameters/pending-members');
    const no = (await screen.findByRole('radio', { name: 'Não' })) as HTMLInputElement;
    expect(no.checked).toBe(true);

    await user.click(screen.getByRole('radio', { name: 'Sim' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Configurações' })).toBeTruthy(),
    );
    const call = putCall(fetchMock)!;
    expect(call[0]).toBe('/api/parameters');
    expect(JSON.parse((call[1] as RequestInit).body as string)).toEqual({
      includePendingMembers: true,
    });
  });

  it('retenção da auditoria: valor fora de 1 a 365 bloqueia o salvar', async () => {
    permissions = ['audit:view', 'audit:manage'];
    const fetchMock = mockApi(true, 90);
    const user = userEvent.setup();
    renderApp('/settings/parameters/audit-retention');
    const input = await screen.findByLabelText(/Dias de retenção/);
    for (const bad of ['0', '366']) {
      await user.clear(input);
      await user.type(input, bad);
      expect(screen.getByRole('alert').textContent).toContain('entre 1 e 365');
      expect((screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement).disabled).toBe(
        true,
      );
    }
    expect(putCall(fetchMock)).toBeUndefined();
  });
});
