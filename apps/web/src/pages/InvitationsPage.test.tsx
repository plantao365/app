// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ToastViewport } from '../toast/ToastViewport';
import { toast } from '../toast/toast-store';
import { inviteLink } from '../members/types';
import { InvitationsPage } from './InvitationsPage';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const invitation = {
  teamId: 't1',
  teamName: 'Infra',
  role: 'member',
  participatesInRotation: true,
  joinedAt: '2027-07-01',
  managers: ['Ana Souza'],
};

function mockApi(list: unknown[]) {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (method === 'GET' && url === '/api/me/invitations') return Promise.resolve(json(list));
    return Promise.resolve(json({ teamId: 't1', status: 'accepted' }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const posts = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls
    .filter((c) => ((c as [string, RequestInit?])[1]?.method ?? 'GET') === 'POST')
    .map((c) => (c as [string, RequestInit])[0]);

function renderPage(path = '/invitations?team=t1') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/invitations" element={<InvitationsPage />} />
        <Route path="/" element={<p>Início</p>} />
      </Routes>
      <ToastViewport />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  toast.clear();
  vi.unstubAllGlobals();
});

describe('convites de equipe', () => {
  it('pergunta se aceita o convite da equipe, com papel, ingresso e gestão', async () => {
    mockApi([invitation]);
    renderPage();
    expect(
      await screen.findByRole('heading', {
        name: 'Você foi convidado para a equipe Infra. Deseja aceitar?',
      }),
    ).toBeTruthy();
    expect(screen.getByText(/ingresso: 01\/07\/2027/)).toBeTruthy();
    expect(screen.getByText(/gestão: Ana Souza/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sim, aceitar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Não' })).toBeTruthy();
  });

  it('recusar pede confirmação e só então chama a API', async () => {
    const fetchMock = mockApi([invitation]);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Não' }));
    expect(posts(fetchMock)).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(posts(fetchMock)).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Não' }));
    await userEvent.click(screen.getByRole('button', { name: 'Recusar convite' }));
    expect(await screen.findByText('Você não tem convites pendentes.')).toBeTruthy();
    expect(posts(fetchMock)).toEqual(['/api/me/invitations/t1/decline']);
  });

  it('aceitar chama a API sem confirmação extra', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const fetchMock = mockApi([invitation]);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Sim, aceitar' }));
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
    expect(posts(fetchMock)).toEqual(['/api/me/invitations/t1/accept']);
  });

  it('sem convites pendentes avisa e oferece voltar ao início', async () => {
    mockApi([]);
    renderPage('/invitations');
    expect(await screen.findByText('Você não tem convites pendentes.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o início' }));
    expect(await screen.findByText('Início')).toBeTruthy();
  });

  it('o link do convite é personalizado por equipe', () => {
    expect(inviteLink('t1')).toBe(`${window.location.origin}/invitations?team=t1`);
    expect(inviteLink()).toBe(`${window.location.origin}/login`);
  });
});
