// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { App } from './App';
import { AuthProvider } from './auth/AuthContext';
import type { AuthUser } from './auth/AuthContext';
import { meFor, type TestRole } from './test/permissions';

const user = (role: TestRole): AuthUser => meFor(role);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function mockApi(me: AuthUser | null, masterLogin = false) {
  const fetchMock = vi.fn((url: string) => {
    if (url === '/auth/me') return Promise.resolve(me ? json(me) : json({}, 401));
    if (url === '/auth/config') return Promise.resolve(json({ masterLogin, sso: true }));
    if (url.startsWith('/api/audit')) {
      return Promise.resolve(json({ items: [], total: 0, limit: 25, offset: 0 }));
    }
    return Promise.resolve(json({ ok: true }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('guarda de rota', () => {
  it('redireciona anônimo para o login', async () => {
    mockApi(null);
    renderAt('/schedule');
    expect(await screen.findByRole('button', { name: 'Entrar com Microsoft' })).toBeTruthy();
  });

  it('mostra o conteúdo para autenticado', async () => {
    mockApi(user('member'));
    renderAt('/schedule');
    expect(await screen.findByRole('heading', { name: 'Calendário' })).toBeTruthy();
  });

  it('mostra página 404', async () => {
    mockApi(user('member'));
    renderAt('/nada');
    expect(await screen.findByRole('heading', { name: 'Página não encontrada' })).toBeTruthy();
  });

  it('redireciona rota antiga em português para a nova', async () => {
    mockApi(user('member'));
    renderAt('/escala');
    expect(await screen.findByRole('heading', { name: 'Calendário' })).toBeTruthy();
  });

  it('mantém o guarda de papel após redirecionar rota antiga', async () => {
    mockApi(user('member'));
    renderAt('/equipe');
    expect(await screen.findByRole('heading', { name: 'Acesso restrito' })).toBeTruthy();
  });
});

describe('RequirePermission', () => {
  it('bloqueia membro em /members', async () => {
    mockApi(user('member'));
    renderAt('/members');
    expect(await screen.findByRole('heading', { name: 'Acesso restrito' })).toBeTruthy();
  });

  it('permite gestor em /members', async () => {
    mockApi(user('manager'));
    renderAt('/members');
    expect(await screen.findByRole('heading', { name: 'Membros' })).toBeTruthy();
  });
});

describe('menu por permissão', () => {
  it('membro não vê itens de gestor', async () => {
    mockApi(user('member'));
    renderAt('/profile');
    const nav = await screen.findByRole('navigation', { name: 'Principal' });
    expect(nav.textContent).toContain('Plantão');
    expect(nav.textContent).not.toContain('Membros');
    expect(nav.textContent).not.toContain('Auditoria');
  });

  it('gestor vê itens de gestor', async () => {
    mockApi(user('manager'));
    renderAt('/profile');
    const nav = await screen.findByRole('navigation', { name: 'Principal' });
    for (const label of ['Equipes', 'Membros', 'Feriados', 'Férias'])
      expect(nav.textContent).toContain(label);
    // Auditoria é Admin-only (log global com dados de todas as equipes).
    expect(nav.textContent).not.toContain('Auditoria');
    expect(nav.textContent).not.toContain('Férias coletivas');
  });

  it('nome do app no menu leva para a home', async () => {
    mockApi(user('member'));
    renderAt('/profile');
    const brand = await screen.findByRole('link', { name: 'Plantão365' });
    expect(brand.getAttribute('href')).toBe('/home');
    await userEvent.setup().click(brand);
    expect(await screen.findByRole('heading', { name: 'Início' })).toBeTruthy();
  });

  it('a raiz, destino do login, abre a primeira tela permitida com o menu lateral', async () => {
    const first = { manager: 'Plantão', member: 'Plantão', guest: 'Calendário' } as const;
    for (const role of ['manager', 'member', 'guest'] as const) {
      mockApi(user(role));
      const { unmount } = renderAt('/');
      expect(await screen.findByRole('heading', { name: first[role] })).toBeTruthy();
      expect(screen.getByRole('navigation', { name: 'Principal' })).toBeTruthy();
      unmount();
    }
  });

  it('a raiz abre a home quando o papel não dá acesso a nenhuma tela do menu', async () => {
    mockApi({ ...user('guest'), permissions: [] });
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Início' })).toBeTruthy();
  });

  it('a home exige autenticação', async () => {
    mockApi(null);
    renderAt('/home');
    expect(await screen.findByRole('button', { name: 'Entrar com Microsoft' })).toBeTruthy();
  });

  it('recolhe a seção, lembra a escolha e expande de novo', async () => {
    const events = userEvent.setup();
    const section = () => screen.findByRole('button', { name: 'Gestão' });
    mockApi(user('manager'));
    const { unmount } = renderAt('/profile');
    await events.click(await section());
    expect((await section()).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('link', { name: 'Membros' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Saldo' })).toBeTruthy();

    unmount();
    renderAt('/profile');
    expect((await section()).getAttribute('aria-expanded')).toBe('false');
    await events.click(await section());
    expect(screen.getByRole('link', { name: 'Membros' })).toBeTruthy();
    localStorage.clear();
  });

  it('perfil abre pela foto do usuário, não por item do menu', async () => {
    mockApi(user('member'));
    renderAt('/my-schedule');
    const nav = await screen.findByRole('navigation', { name: 'Principal' });
    expect(nav.textContent).not.toContain('Perfil');
    const link = screen.getByRole('link', { name: /Meu perfil|Membro/ });
    expect(link.getAttribute('href')).toBe('/profile');
  });
});

describe('convidado', () => {
  it('só vê Calendário e Feriados no menu', async () => {
    mockApi(user('guest'));
    renderAt('/schedule');
    expect(await screen.findByRole('heading', { name: 'Calendário' })).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Principal' });
    expect(nav.textContent).toContain('Calendário');
    expect(nav.textContent).toContain('Feriados');
    for (const label of ['Plantão', 'Trocas', 'Saldo', 'Membros'])
      expect(within(nav).queryByRole('link', { name: label })).toBeNull();
    expect(screen.getByText('Convidado')).toBeTruthy();
  });

  it('é bloqueado nas páginas de membro e de gestor', async () => {
    for (const path of ['/my-schedule', '/swaps', '/balance', '/profile', '/members']) {
      mockApi(user('guest'));
      const { unmount } = renderAt(path);
      expect(await screen.findByRole('heading', { name: 'Acesso restrito' })).toBeTruthy();
      unmount();
    }
  });
});

describe('login sem SSO', () => {
  it('esconde o botão Microsoft e abre o acesso master', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          url === '/auth/config' ? json({ masterLogin: true, sso: false }) : json({}, 401),
        ),
      ),
    );
    renderAt('/login');
    expect(await screen.findByText(/SSO\) não configurado/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Entrar com Microsoft' })).toBeNull();
    expect(screen.getByLabelText('Usuário')).toBeTruthy();
  });
});

describe('login master', () => {
  it('só mostra o formulário quando a master key está habilitada', async () => {
    mockApi(null, false);
    renderAt('/login');
    await screen.findByRole('button', { name: 'Entrar com Microsoft' });
    expect(screen.queryByText('Acesso master')).toBeNull();
  });

  it('mostra o acesso master quando /auth/config falha', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url === '/auth/config'
          ? Promise.reject(new TypeError('Failed to fetch'))
          : Promise.resolve(json({}, 401)),
      ),
    );
    renderAt('/login');
    expect(await screen.findByText('Acesso master')).toBeTruthy();
  });

  it('envia usuário e senha para /auth/master-login', async () => {
    const fetchMock = mockApi(null, true);
    renderAt('/login');
    await userEvent.click(await screen.findByText('Acesso master'));
    await userEvent.type(screen.getByLabelText('Usuário'), 'root');
    await userEvent.type(screen.getByLabelText('Senha'), 'correct-horse-battery');
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    await userEvent.click(screen.getByRole('button', { name: 'Entrar como master' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
    const call = fetchMock.mock.calls.find(([url]) => url === '/auth/master-login');
    const init = call?.[1] as unknown as RequestInit;
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      username: 'root',
      password: 'correct-horse-battery',
    });
  });

  it('mostra erro para credenciais inválidas', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          url === '/auth/me'
            ? json({}, 401)
            : url === '/auth/config'
              ? json({ masterLogin: true })
              : json({ error: 'invalid_credentials' }, 401),
        ),
      ),
    );
    renderAt('/login');
    await userEvent.click(await screen.findByText('Acesso master'));
    await userEvent.type(screen.getByLabelText('Usuário'), 'root');
    await userEvent.type(screen.getByLabelText('Senha'), 'errada-errada');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar como master' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Usuário ou senha inválidos');
  });
});

describe('login', () => {
  it('mostra mensagem quando o acesso foi negado', async () => {
    mockApi(null);
    renderAt('/login?error=denied');
    expect((await screen.findByRole('alert')).textContent).toContain('Acesso negado');
  });

  it.each([
    ['inactive', 'está inativo'],
    ['identity_mismatch', 'não corresponde ao cadastro'],
    ['invalid_state', 'expirou ou é inválida'],
    ['idp_error', 'não foi concluído'],
    ['invalid_token', 'validar sua identidade'],
    ['qualquer_coisa', 'Não foi possível entrar'],
  ])('mostra mensagem específica para error=%s', async (reason, text) => {
    mockApi(null);
    renderAt(`/login?error=${reason}`);
    expect((await screen.findByRole('alert')).textContent).toContain(text);
  });

  it('não mostra alerta sem error', async () => {
    mockApi(null);
    renderAt('/login');
    await screen.findByRole('button', { name: 'Entrar com Microsoft' });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('logout', () => {
  it('chama POST /auth/logout com X-Requested-With e volta ao login', async () => {
    const fetchMock = mockApi(user('member'));
    renderAt('/profile');
    await userEvent.click(await screen.findByRole('button', { name: 'Sair' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Entrar com Microsoft' })).toBeTruthy(),
    );
    const call = fetchMock.mock.calls.find(([url]) => url === '/auth/logout');
    const init = call?.[1] as unknown as RequestInit;
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['X-Requested-With']).toBe('plantao360');
  });
});

const customRole = (name: string, permissions: string[]): AuthUser =>
  meFor('guest', { activeRole: { id: 'custom', name }, permissions });

describe('papéis cadastrados', () => {
  it('o rodapé mostra o nome do papel da equipe ativa', async () => {
    mockApi(customRole('Plantonista noturno', ['schedule:view']));
    renderAt('/schedule');
    await screen.findByRole('navigation', { name: 'Principal' });
    expect(screen.getByText('Plantonista noturno')).toBeTruthy();
  });

  it('o rodapé mostra Master para o usuário master', async () => {
    mockApi({ ...user('admin'), isMaster: true });
    renderAt('/schedule');
    expect(await screen.findByText('Master')).toBeTruthy();
  });

  it('o menu traz só o que as permissões do papel liberam', async () => {
    mockApi(customRole('Auditor', ['schedule:view', 'audit:view']));
    renderAt('/schedule');
    const nav = await screen.findByRole('navigation', { name: 'Principal' });
    expect(within(nav).getByRole('link', { name: 'Auditoria' })).toBeTruthy();
    expect(within(nav).getByRole('link', { name: 'Calendário' })).toBeTruthy();
    for (const label of ['Plantão', 'Trocas', 'Saldo', 'Equipes', 'Membros', 'Plugins']) {
      expect(within(nav).queryByRole('link', { name: label })).toBeNull();
    }
    // Seção sem nenhum item visível some.
    expect(within(nav).queryByRole('button', { name: 'Configuração' })).toBeNull();
  });

  it('a URL direta respeita a permissão de cada rota', async () => {
    const auditor = customRole('Auditor', ['audit:view']);
    mockApi(auditor);
    const { unmount } = renderAt('/members');
    expect(await screen.findByRole('heading', { name: 'Acesso restrito' })).toBeTruthy();
    unmount();

    mockApi(auditor);
    renderAt('/audit');
    expect(await screen.findByRole('heading', { name: 'Auditoria' })).toBeTruthy();
    expect(await screen.findByText('Nenhum registro encontrado.')).toBeTruthy();
  });

  it('o formulário exige a permissão de criar, não só a de ver a listagem', async () => {
    mockApi(customRole('Leitor de membros', ['member:view']));
    const { unmount } = renderAt('/members');
    expect(await screen.findByRole('heading', { name: 'Membros' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Novo membro' })).toBeNull();
    unmount();

    mockApi(customRole('Leitor de membros', ['member:view']));
    renderAt('/members/new');
    expect(await screen.findByRole('heading', { name: 'Acesso restrito' })).toBeTruthy();
  });

  it('um 403 durante o uso recarrega as permissões e some o que foi revogado', async () => {
    let revoked = false;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url === '/auth/me') {
          return Promise.resolve(
            json(revoked ? customRole('Convidado', ['schedule:view']) : user('member')),
          );
        }
        if (url.startsWith('/api/shifts')) {
          revoked = true;
          return Promise.resolve(json({ error: 'forbidden' }, 403));
        }
        return Promise.resolve(json([]));
      }),
    );
    renderAt('/schedule');
    const nav = await screen.findByRole('navigation', { name: 'Principal' });
    await waitFor(() => expect(within(nav).queryByRole('link', { name: 'Trocas' })).toBeNull());
    expect(within(nav).getByRole('link', { name: 'Calendário' })).toBeTruthy();
    expect(screen.getByText('Convidado')).toBeTruthy();
  });

  it('trocar de equipe recarrega as permissões e não exibe o menu antes de chegarem', async () => {
    const asked: Array<string | undefined> = [];
    let release: (() => void) | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        const team = (init?.headers as Record<string, string> | undefined)?.['X-Team-Id'];
        if (url === '/auth/me') {
          asked.push(team);
          if (team === 't2') {
            return new Promise<Response>((resolve) => {
              release = () => resolve(json(customRole('Leitor', ['schedule:view'])));
            });
          }
          return Promise.resolve(json(user('manager')));
        }
        if (url === '/api/teams') {
          return Promise.resolve(
            json([
              { id: 't1', name: 'Infra' },
              { id: 't2', name: 'Dados' },
            ]),
          );
        }
        return Promise.resolve(json([]));
      }),
    );
    renderAt('/schedule');
    const nav = await screen.findByRole('navigation', { name: 'Principal' });
    expect(await within(nav).findByRole('link', { name: 'Membros' })).toBeTruthy();

    await userEvent.selectOptions(await screen.findByLabelText('Equipe'), 't2');
    // Permissões da equipe nova ainda a caminho: nenhum item do menu aparece.
    await waitFor(() => expect(release).not.toBeNull());
    expect(screen.queryByRole('navigation', { name: 'Principal' })).toBeNull();

    release!();
    const next = await screen.findByRole('navigation', { name: 'Principal' });
    expect(within(next).queryByRole('link', { name: 'Membros' })).toBeNull();
    expect(within(next).getByRole('link', { name: 'Calendário' })).toBeTruthy();
    expect(asked).toContain('t2');
  });
});
