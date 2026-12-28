// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { toast } from '../toast/toast-store';
import { ApiTokenForm } from './ApiTokenForm';
import { ApiTokensList } from './ApiTokensList';
import { statusOf, type ApiToken } from './types';

vi.mock('../auth/usePermissions', () => ({ usePermissions: () => ({ can: () => true }) }));

const token: ApiToken = {
  id: 't1',
  name: 'Terraform',
  roleId: 'r1',
  createdAt: '2026-01-10 12:00:00+00',
  expiresAt: null,
  revokedAt: null,
};

const stub = (tokens: ApiToken[]) => {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const body =
      init?.method === 'POST'
        ? { ...token, token: 'p365_segredo' }
        : url === '/api/api-tokens/roles'
          ? [{ id: 'r1', name: 'Admin' }]
          : tokens;
    if (init?.method === 'DELETE') return Promise.resolve(new Response(null, { status: 204 }));
    return Promise.resolve(
      new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const at = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/profile" element={<ApiTokensList />} />
        <Route path="/profile/api-tokens/new" element={<ApiTokenForm />} />
        <Route path="/profile/api-tokens/:id" element={<ApiTokenForm />} />
      </Routes>
    </MemoryRouter>,
  );

afterEach(() => {
  cleanup();
  toast.clear();
  vi.unstubAllGlobals();
});

describe('tokens de API no perfil', () => {
  it('lista com papel e situação, filtra por nome e mostra o vazio', async () => {
    stub([token]);
    const user = userEvent.setup();
    at('/profile');
    expect(await screen.findByText('Admin')).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Ativo' })).toBeTruthy();
    await user.type(screen.getByPlaceholderText('Buscar por nome'), 'xyz');
    expect(screen.getByText(/Nenhum registro encontrado/)).toBeTruthy();
    cleanup();
    stub([]);
    at('/profile');
    expect(await screen.findByText('Nenhum token cadastrado.')).toBeTruthy();
  });

  it('valida, cria e mostra o segredo uma vez', async () => {
    const fetchMock = stub([]);
    const user = userEvent.setup();
    at('/profile/api-tokens/new');
    await screen.findByRole('option', { name: 'Admin' });
    // Criar não depende de `role:view` nem de `api-token:view`.
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(['/api/api-tokens/roles']);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(screen.getByRole('alert').textContent).toMatch(/nome/);
    await user.type(screen.getByLabelText('Nome'), 'Terraform');
    await user.selectOptions(screen.getByLabelText('Papel'), 'r1');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('p365_segredo')).toBeTruthy();
    const post = fetchMock.mock.calls.find((c) => c[1]?.method === 'POST')!;
    expect(JSON.parse(String(post[1]?.body))).toEqual({
      name: 'Terraform',
      roleId: 'r1',
      expiresInDays: 90,
    });
  });

  it('edita com PATCH, mantendo o prazo, e não lista excluídos', async () => {
    const fetchMock = stub([token]);
    const user = userEvent.setup();
    at('/profile/api-tokens/t1');
    const name = await screen.findByLabelText('Nome');
    await waitFor(() => expect((name as HTMLInputElement).value).toBe('Terraform'));
    await user.clear(name);
    await user.type(name, 'CI');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some((c) => c[1]?.method === 'PATCH')).toBe(true),
    );
    const patch = fetchMock.mock.calls.find((c) => c[1]?.method === 'PATCH')!;
    expect(JSON.parse(String(patch[1]?.body))).toEqual({ name: 'CI', roleId: 'r1' });
    cleanup();
    stub([{ ...token, revokedAt: '2026-02-01 00:00:00+00' }]);
    at('/profile');
    expect(await screen.findByText('Nenhum token cadastrado.')).toBeTruthy();
  });

  it('exclui só após confirmação', async () => {
    const fetchMock = stub([token]);
    const user = userEvent.setup();
    at('/profile/api-tokens/t1');
    await user.click(await screen.findByRole('button', { name: 'Excluir' }));
    const deletes = () => fetchMock.mock.calls.filter((c) => c[1]?.method === 'DELETE');
    expect(deletes()).toHaveLength(0);
    const buttons = screen.getAllByRole('button', { name: 'Excluir' });
    await user.click(buttons[buttons.length - 1]!);
    await waitFor(() => expect(deletes()).toHaveLength(1));
  });

  it('avisa quando o token não existe', async () => {
    stub([]);
    at('/profile/api-tokens/nada');
    expect(await screen.findByText('Token não encontrado.')).toBeTruthy();
  });

  it('calcula a situação', () => {
    expect(statusOf({ ...token, expiresAt: '2020-01-01 00:00:00+00' })).toBe('expired');
  });
});
