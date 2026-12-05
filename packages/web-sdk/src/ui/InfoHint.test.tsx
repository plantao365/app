// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InfoHint } from './InfoHint';

afterEach(cleanup);

describe('InfoHint', () => {
  it('abre o diálogo com o conteúdo ao clicar no botão', async () => {
    render(
      <InfoHint label="Sobre API ID" title="Onde achar o API ID">
        <p>Fica em Integrações.</p>
      </InfoHint>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Sobre API ID' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Onde achar o API ID')).toBeTruthy();
    expect(screen.getByText('Fica em Integrações.')).toBeTruthy();
  });

  it('usa o label como título quando não há title', async () => {
    render(
      <InfoHint label="Sobre API key">
        <p>Texto.</p>
      </InfoHint>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Sobre API key' }));
    expect(screen.getByRole('heading', { name: 'Sobre API key' })).toBeTruthy();
  });

  it('fecha com o botão Fechar e com Esc', async () => {
    render(
      <InfoHint label="Ajuda">
        <p>Texto.</p>
      </InfoHint>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Ajuda' }));
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Ajuda' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
