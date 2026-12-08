// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { VersionInfo } from './VersionInfo';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('VersionInfo', () => {
  it('mostra versão, commit curto e data da compilação', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          json({
            version: '1.33.0',
            build: { commit: 'abcdef1234567890', builtAt: '2026-12-07T13:00:00Z' },
          }),
        ),
      ),
    );
    render(<VersionInfo />);
    expect(await screen.findByText('Versão 1.33.0')).toBeTruthy();
    const build = screen.getByText(/Compilação abcdef1/);
    expect(build.getAttribute('title')).toBe('abcdef1234567890');
  });

  it('sem commit informa que a compilação não foi informada', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(json({ version: '1.0.0', build: { commit: null, builtAt: null } })),
      ),
    );
    render(<VersionInfo />);
    expect(await screen.findByText('Compilação não informada')).toBeTruthy();
  });

  it('não renderiza nada quando a API falha', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(json({ error: 'x' }, 500)));
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(<VersionInfo />);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });
});
