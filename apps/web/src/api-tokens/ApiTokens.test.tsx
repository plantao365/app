// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { toast } from '../toast/toast-store';
import { ApiTokenForm } from './ApiTokenForm';
import { ApiTokensList } from './ApiTokensList';
import { statusOf, type ApiToken, type ApiTokenOptions } from './types';

vi.mock('../auth/usePermissions', () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

const token: ApiToken = {
  id: 't1',
  name: 'Terraform',
  ownerId: 'u1',
  ownerName: 'Ana',
  permissions: ['swap:view-own'],
  roleName: null,
  teamIds: ['e1'],
  teamNames: ['SRE'],
  hint: 'a91f',
  createdAt: '2026-01-10 12:00:00+00',
  expiresAt: null,
  revokedAt: null,
  lastUsedAt: null,
};

const options: ApiTokenOptions = {
  teams: [
    {
      id: 'e1',
      name: 'SRE',
      roleName: 'Membro',
      permissions: ['swap:view-own', 'swap:create'],
    },
  ],
  permissions: [
    { key: 'swap:create', resource: 'swap', action: 'create', label: 'Solicitar troca' },
    { key: 'swap:view-own', resource: 'swap', action: 'view-own', label: 'Ver minhas trocas' },
  ],
};

const stub = (tokens: ApiToken[]) => {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') return Promise.resolve(new Response(null, { status: 204 }));
    const body =
      init?.method === 'POST'
        ? { ...token, token: 'p365_segredo' }
        : url === '/api/api-tokens/options'
          ? options
          : tokens;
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

const bodyOf = (fetchMock: ReturnType<typeof stub>, method: string) =>
  JSON.parse(String(fetchMock.mock.calls.find((c) => c[1]?.method === method)![1]?.body));

afterEach(() => {
  cleanup();
  toast.clear();
  vi.unstubAllGlobals();
});

describe('tokens de API no perfil', () => {
  it('lista com dono e alcance, filtra por nome e mostra o vazio', async () => {
    stub([token]);
    const user = userEvent.setup();
    at('/profile');
    expect(await screen.findByRole('cell', { name: 'SRE: 1 permissão' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Ana' })).toBeTruthy();
    await user.type(screen.getByPlaceholderText('Buscar por nome ou dono'), 'xyz');
    expect(screen.getByText(/Nenhum registro encontrado/)).toBeTruthy();
    cleanup();
    stub([]);
    at('/profile');
    expect(await screen.findByText('Nenhum token cadastrado.')).toBeTruthy();
  });

  it('valida, cria com as permissões marcadas e mostra o segredo uma vez', async () => {
    const fetchMock = stub([]);
    const user = userEvent.setup();
    at('/profile/api-tokens/new');
    await user.click(await screen.findByRole('button', { name: 'Salvar' }));
    expect(screen.getByRole('alert').textContent).toMatch(/nome/);
    await user.type(screen.getByLabelText('Nome'), 'Terraform');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(screen.getByRole('alert').textContent).toMatch(/permissão/);
    await user.selectOptions(screen.getByLabelText('Acesso a Trocas'), 'read');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('p365_segredo')).toBeTruthy();
    expect(bodyOf(fetchMock, 'POST')).toEqual({
      name: 'Terraform',
      teamIds: ['e1'],
      permissions: ['swap:view-own'],
      expiresInDays: 90,
    });
  });

  it('edita com PATCH, mantendo o prazo, e permite detalhar', async () => {
    const fetchMock = stub([token]);
    const user = userEvent.setup();
    at('/profile/api-tokens/t1');
    await user.click(await screen.findByRole('button', { name: 'Detalhar Trocas' }));
    await user.click(screen.getByLabelText('Solicitar troca'));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some((c) => c[1]?.method === 'PATCH')).toBe(true),
    );
    const body = bodyOf(fetchMock, 'PATCH') as { permissions: string[] };
    expect(body).not.toHaveProperty('expiresInDays');
    expect([...body.permissions].sort()).toEqual(['swap:create', 'swap:view-own']);
  });

  it('não edita token antigo nem de outra pessoa', async () => {
    stub([{ ...token, permissions: null, ownerId: null, roleName: 'Admin' }]);
    at('/profile/api-tokens/t1');
    expect(await screen.findByText(/Token antigo/)).toBeTruthy();
    cleanup();
    stub([{ ...token, ownerId: 'u2', ownerName: 'Bia' }]);
    at('/profile/api-tokens/t1');
    expect(await screen.findByText(/Só o dono pode editar/)).toBeTruthy();
    expect(screen.queryByLabelText('Nome')).toBeNull();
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
    expect(statusOf({ expiresAt: '2020-01-01 00:00:00+00' })).toBe('expired');
  });
});
