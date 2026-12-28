// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConsentPage } from './ConsentPage';

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ status: 'authenticated', user: { name: 'Ana Souza' } }),
}));

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

/** Abre a tela para um pedido com `scopes` e devolve a decisão enviada à API. */
function open(scopes: string[]) {
  const assign = vi.fn();
  vi.stubGlobal('location', { ...window.location, assign });
  const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
    Promise.resolve(
      init?.method === 'POST'
        ? json({ redirectTo: 'https://claude.ai/cb' })
        : json({ clientName: 'Claude', redirectHost: 'claude.ai', scopes }),
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  render(
    <MemoryRouter initialEntries={['/oauth/consent?request=r1']}>
      <ConsentPage />
    </MemoryRouter>,
  );
  return () => {
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    return JSON.parse(String(post?.[1]?.body)) as unknown;
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('consentimento do MCP', () => {
  it('pedido só de leitura não oferece alteração', async () => {
    const decision = open(['plantao:read']);
    await userEvent.click(await screen.findByRole('button', { name: 'Autorizar' }));
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(decision()).toEqual({ approve: true, allowWrite: false });
  });

  it('alteração vem desmarcada e só vale se a pessoa marcar', async () => {
    const decision = open(['plantao:read', 'plantao:write']);
    const box = await screen.findByRole('checkbox', {
      name: 'Permitir que faça alterações em meu nome',
    });
    expect((box as HTMLInputElement).checked).toBe(false);
    await userEvent.click(box);
    await userEvent.click(screen.getByRole('button', { name: 'Autorizar' }));
    expect(decision()).toEqual({ approve: true, allowWrite: true });
  });
});
