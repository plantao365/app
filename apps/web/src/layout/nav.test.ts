import { describe, expect, it } from 'vitest';
import {
  NAV_GROUP_LABELS,
  firstAllowedPath,
  mergeNavGroups,
  navGroupsFor,
  navItemsFor,
  pluginNavItems,
} from './nav';
import type { PermissionRequirement } from '../auth/permissions';
import { permissionsFor } from '../test/permissions';

const canOf = (permissions: readonly string[]) => (requirement: PermissionRequirement) =>
  typeof requirement === 'string'
    ? permissions.includes(requirement)
    : requirement.some((key) => permissions.includes(key));

const paths = (permissions: readonly string[]) =>
  navItemsFor(canOf(permissions)).map((item) => item.to);

describe('menu por permissão', () => {
  it('Plugins fica na seção Configuração, só com plugin:view', () => {
    const plugins = navItemsFor(canOf(['plugin:view'])).find((i) => i.to === '/plugins');
    expect(NAV_GROUP_LABELS[plugins!.group]).toBe('Configuração');
    expect(paths(permissionsFor('member'))).not.toContain('/plugins');
    expect(paths(permissionsFor('manager'))).toContain('/plugins');
  });

  it('Papéis e Permissões ficam em Configuração, só com role:view', () => {
    const items = navItemsFor(canOf(['role:view'])).filter((i) => i.group === 'settings');
    expect(items.map((i) => i.to)).toEqual(['/roles', '/permissions']);
    expect(paths(permissionsFor('manager'))).not.toContain('/roles');
    expect(paths(permissionsFor('manager'))).not.toContain('/permissions');
    expect(paths(permissionsFor('admin'))).toEqual(
      expect.arrayContaining(['/roles', '/permissions']),
    );
  });

  it('gestor vê as seções de gestão; membro e convidado não', () => {
    expect(paths(permissionsFor('manager'))).toEqual(
      expect.arrayContaining(['/schedule-admin', '/teams', '/members', '/vacations']),
    );
    // Auditoria é Admin-only (log global): o gestor não a vê.
    expect(paths(permissionsFor('manager'))).not.toContain('/audit');
    expect(paths(permissionsFor('member'))).toEqual([
      '/my-schedule',
      '/schedule',
      '/swaps',
      '/balance',
      '/holidays',
    ]);
    expect(paths(permissionsFor('guest'))).toEqual(['/schedule', '/holidays']);
  });

  it('item aparece por qualquer uma das permissões da lista', () => {
    expect(paths(['swap:view-team'])).toEqual(['/swaps']);
    expect(paths(['balance:view-team'])).toEqual(['/balance']);
    expect(paths(['team-member:view'])).toEqual(['/teams']);
  });

  it('sem nenhuma permissão não há item', () => {
    expect(paths([])).toEqual([]);
  });

  it('rota inicial é a primeira tela permitida', () => {
    expect(firstAllowedPath(canOf(permissionsFor('member')))).toBe('/my-schedule');
    expect(firstAllowedPath(canOf(permissionsFor('guest')))).toBe('/schedule');
    expect(firstAllowedPath(canOf(['audit:view']))).toBe('/audit');
    expect(firstAllowedPath(canOf([]))).toBe('/home');
  });

  it('item de plugin exige a permissão declarada (padrão plugin:use)', () => {
    const items = pluginNavItems([
      {
        id: 'x',
        module: {
          nav: [
            { path: '', label: 'Aberto', group: 'schedule' },
            { path: 'admin', label: 'Admin', group: 'admin', permission: 'demo.thing:edit' },
          ],
        },
      },
    ]);
    const visible = (permissions: readonly string[]) =>
      navItemsFor(canOf(permissions), items)
        .filter((i) => i.to.startsWith('/ext/'))
        .map((i) => i.label);
    expect(visible(permissionsFor('member'))).toEqual(['Aberto']);
    expect(visible([...permissionsFor('member'), 'demo.thing:edit'])).toEqual(['Aberto', 'Admin']);
    expect(visible(permissionsFor('manager'))).toEqual(['Aberto']);
    expect(visible(permissionsFor('guest'))).toEqual([]);
  });
});

describe('seções de menu declaradas por plugins', () => {
  const integrations = { id: 'integrations', label: 'Integrações' };

  it('as seções do app vêm primeiro; as dos plugins entram antes de Configuração', () => {
    expect(navGroupsFor([integrations]).map((g) => g.id)).toEqual([
      'schedule',
      'admin',
      'integrations',
      'settings',
    ]);
    expect(navGroupsFor([]).map((g) => g.label)).toEqual(['Plantão', 'Gestão', 'Configuração']);
  });

  it('repetido de outro plugin entra na mesma seção (vale o rótulo da primeira)', () => {
    expect(mergeNavGroups([integrations, { id: 'integrations', label: 'Outro' }])).toEqual([
      integrations,
    ]);
  });

  it('plugin não redeclara seção do app', () => {
    expect(mergeNavGroups([{ id: 'admin', label: 'Mudei' }, integrations])).toEqual([integrations]);
    expect(navGroupsFor([{ id: 'settings', label: 'X' }]).map((g) => g.label)).toEqual([
      'Plantão',
      'Gestão',
      'Configuração',
    ]);
  });

  it('item aponta para a seção declarada; seção que ninguém declarou cai em Gestão', () => {
    const plugins = [
      {
        id: 'splunk-on-call',
        module: {
          nav: [
            { label: 'Splunk', group: 'integrations' },
            { label: 'Perdido', group: 'nao-declarada', path: 'x' },
            { label: 'Do app', group: 'schedule', path: 'y' },
          ],
        },
      },
    ];
    const groups = (declared: { id: string; label: string }[]) =>
      Object.fromEntries(pluginNavItems(plugins, declared).map((i) => [i.label, i.group]));
    expect(groups([integrations])).toEqual({
      Splunk: 'integrations',
      Perdido: 'admin',
      'Do app': 'schedule',
    });
    // sem declaração (ex.: API de kernel antigo) o item não some
    expect(groups([])).toEqual({ Splunk: 'admin', Perdido: 'admin', 'Do app': 'schedule' });
  });
});
