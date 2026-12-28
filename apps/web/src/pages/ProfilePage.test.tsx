// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastViewport } from '../toast/ToastViewport';
import { toast } from '../toast/toast-store';
import { MemoryRouter } from 'react-router';
import { ProfilePage as Page } from './ProfilePage';
import type { Profile } from '../profile/types';

let permissions: string[] = [];
vi.mock('../auth/usePermissions', () => ({
  usePermissions: () => ({ can: (p: string) => permissions.includes(p) }),
}));
vi.mock('../api-tokens/ApiTokensList', () => ({
  ApiTokensList: () => <p>seção de tokens</p>,
}));
vi.mock('../exceptions/PreferencesSection', () => ({
  PreferencesSection: () => <p>seção de preferências</p>,
}));
vi.mock('../exceptions/ExceptionsSection', () => ({
  ExceptionsSection: () => <p>seção de exceções</p>,
}));

const profile: Profile = {
  id: '1',
  name: 'Ana Souza',
  email: 'ana@example.com',
  phone: '11 99999-0000',
  badgeNumber: null,
  role: 'member',
  active: true,
  participatesInRotation: true,
  remindersEnabled: true,
  isMaster: false,
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => {
  permissions = [];
  cleanup();
  toast.clear();
  vi.unstubAllGlobals();
});

const ProfilePage = () => (
  <MemoryRouter>
    <Page />
  </MemoryRouter>
);

describe('tela de perfil', () => {
  it('mostra dados protegidos somente leitura e campos editáveis', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json(profile))),
    );
    render(
      <>
        <ProfilePage />
        <ToastViewport />
      </>,
    );
    expect(await screen.findByText('Ana Souza')).toBeTruthy();
    expect(screen.getByText('ana@example.com')).toBeTruthy();
    expect(screen.getByText('Membro')).toBeTruthy();
    expect(screen.getByText('Ativo')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: /nome|e-mail/i })).toBeNull();
    expect((screen.getByLabelText(/Telefone/) as HTMLInputElement).value).toBe('(11) 99999-0000');
    expect((screen.getByLabelText(/lembretes/i) as HTMLInputElement).checked).toBe(true);
  });

  it('separa perfil, preferências e exceções em abas', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json(profile))),
    );
    const user = userEvent.setup();
    render(<ProfilePage />);
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Perfil', 'Preferências', 'Exceções']);
    expect(screen.queryByText('seção de exceções')).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'Preferências' }));
    expect(screen.getByText('seção de preferências')).toBeTruthy();
    expect(screen.queryByLabelText(/Telefone/)).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'Exceções' }));
    expect(screen.getByText('seção de exceções')).toBeTruthy();
  });

  it('mostra a aba Integrações só para quem pode ver tokens', async () => {
    permissions = ['api-token:view'];
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json(profile))),
    );
    const user = userEvent.setup();
    render(<ProfilePage />);
    await user.click(await screen.findByRole('tab', { name: 'Integrações' }));
    expect(screen.getByText('seção de tokens')).toBeTruthy();
  });

  it('mostra a foto do Entra ID e cai para as iniciais sem foto', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json(profile))),
    );
    const { container } = render(<ProfilePage />);
    await screen.findByText('Ana Souza');
    const img = container.querySelector('.profile-avatar img')!;
    expect(img.getAttribute('src')).toBe('/api/users/1/photo');
    fireEvent.error(img);
    expect(container.querySelector('.profile-avatar')!.textContent).toBe('AS');
    expect(container.querySelector('.profile-avatar img')).toBeNull();
  });

  it('salva telefone e preferência com PATCH /api/me', async () => {
    const saved = {
      ...profile,
      phone: '11 98888-7777',
      badgeNumber: 'C-123',
      remindersEnabled: false,
    };
    const fetchMock = vi.fn((url: string, init?: RequestInit) =>
      Promise.resolve(init?.method === 'PATCH' ? json(saved) : json(profile)),
    );
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(
      <>
        <ProfilePage />
        <ToastViewport />
      </>,
    );
    const phone = await screen.findByLabelText(/Telefone/);
    await user.clear(phone);
    await user.type(phone, '11 98888-7777');
    await user.type(screen.getByLabelText(/Crachá/), 'C-123');
    await user.click(screen.getByLabelText(/lembretes/i));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Perfil salvo.')).toBeTruthy();
    const call = fetchMock.mock.calls.find((c) => c[1]?.method === 'PATCH')!;
    expect(call[0]).toBe('/api/me');
    expect(JSON.parse(String(call[1]?.body))).toEqual({
      phone: '(11) 98888-7777',
      badgeNumber: 'C-123',
      remindersEnabled: false,
    });
    expect((screen.getByLabelText(/lembretes/i) as HTMLInputElement).checked).toBe(false);
  });

  it('aplica máscara de celular enquanto digita e ignora letras', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json(profile))),
    );
    const user = userEvent.setup();
    render(<ProfilePage />);
    const phone = (await screen.findByLabelText(/Telefone/)) as HTMLInputElement;
    expect(phone.value).toBe('(11) 99999-0000');
    await user.clear(phone);
    await user.type(phone, 'a47988864083299');
    expect(phone.value).toBe('(47) 98886-4083');
    await user.clear(phone);
    await user.type(phone, '+5547988864083');
    expect(phone.value).toBe('+55 (47) 98886-4083');
  });

  it('envia phone null quando o telefone é esvaziado', async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) =>
      Promise.resolve(json(init?.method === 'PATCH' ? { ...profile, phone: null } : profile)),
    );
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(
      <>
        <ProfilePage />
        <ToastViewport />
      </>,
    );
    await user.clear(await screen.findByLabelText(/Telefone/));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Perfil salvo.');
    const call = fetchMock.mock.calls.find((c) => c[1]?.method === 'PATCH')!;
    expect(JSON.parse(String(call[1]?.body)).phone).toBeNull();
  });

  it('valida telefone no cliente sem chamar a API', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(json(profile)));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(
      <>
        <ProfilePage />
        <ToastViewport />
      </>,
    );
    const phone = await screen.findByLabelText(/Telefone/);
    await user.clear(phone);
    await user.type(phone, '123');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(screen.getByText(/Telefone inválido/)).toBeTruthy();
    expect(
      fetchMock.mock.calls.filter(
        (c) =>
          (c as unknown[])[1] !== undefined && (c as [string, RequestInit])[1].method === 'PATCH',
      ),
    ).toHaveLength(0);
  });

  it('mostra o erro devolvido pela API ao salvar', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) =>
        Promise.resolve(
          init?.method === 'PATCH'
            ? json({ error: 'invalid_request', message: 'Telefone inválido' }, 400)
            : json(profile),
        ),
      ),
    );
    const user = userEvent.setup();
    render(
      <>
        <ProfilePage />
        <ToastViewport />
      </>,
    );
    await screen.findByLabelText(/Telefone/);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Telefone inválido'));
  });

  it('mostra erro de carregamento', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json({ message: 'falhou' }, 500))),
    );
    render(
      <>
        <ProfilePage />
        <ToastViewport />
      </>,
    );
    expect((await screen.findByRole('alert')).textContent).toBe('falhou');
  });
});

describe('aba de assistentes de IA', () => {
  const connection = {
    id: 'c1',
    clientName: 'Claude Code',
    createdAt: '2026-12-26T12:00:00Z',
    scopes: ['plantao:read', 'plantao:write'],
  };

  it('lista as conexões em aba própria e revoga', async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) =>
      Promise.resolve(
        url === '/api/me/connections'
          ? json([connection])
          : json(init?.method === 'DELETE' ? { ok: true } : profile),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<ProfilePage />);
    await user.click(await screen.findByRole('tab', { name: 'Assistentes de IA' }));
    expect(screen.queryByLabelText(/Telefone/)).toBeNull();
    expect(screen.getByRole('cell', { name: 'Consulta e alteração' })).toBeTruthy();
    await user.type(screen.getByPlaceholderText('Buscar por assistente'), 'outro');
    expect(screen.getByText('Nenhum registro encontrado para os filtros aplicados.')).toBeTruthy();
    await user.clear(screen.getByPlaceholderText('Buscar por assistente'));
    await user.click(screen.getByRole('button', { name: 'Revogar acesso de Claude Code' }));
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/me/connections/c1')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Revogar acesso' }));
    expect(await screen.findByText(/Nenhum assistente conectado/)).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/me/connections/c1')).toBe(true);
  });

  const openTab = async (connections: unknown[]) => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(json(url === '/api/me/connections' ? connections : profile)),
      ),
    );
    const user = userEvent.setup();
    render(<ProfilePage />);
    await user.click(await screen.findByRole('tab', { name: 'Assistentes de IA' }));
    return user;
  };

  it('sem conexão, mostra o endereço, os passos e a wiki', async () => {
    const user = await openTab([]);
    expect(await screen.findByText(`${window.location.origin}/mcp`)).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(
      screen.getByRole('link', { name: 'Ver passo a passo na wiki' }).getAttribute('href'),
    ).toBe('https://github.com/plantao365/app/wiki/MCP-Guia-de-Uso#conectar');
    await user.click(screen.getByRole('button', { name: 'Copiar endereço' }));
    expect(await screen.findByRole('button', { name: 'Copiado' })).toBeTruthy();
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/mcp`);
  });

  it('com conexão, recolhe o painel em uma faixa', async () => {
    await openTab([connection]);
    expect(await screen.findByRole('button', { name: 'Copiar endereço' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Guia na wiki' })).toBeTruthy();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('não mostra a aba com o MCP desligado', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(url === '/api/me/connections' ? json({}, 404) : json(profile)),
      ),
    );
    render(<ProfilePage />);
    await screen.findByText('Ana Souza');
    expect(screen.queryByRole('tab', { name: 'Assistentes de IA' })).toBeNull();
  });
});
