/*
 * Papéis e permissões de ponta a ponta: o Admin (master) cadastra um papel, atribui a um usuário e
 * este vê só o permitido; quem não tem vínculo entra como Convidado; a permissão declarada por um
 * plugin aparece no catálogo, é concedida e revogada. Os testes são sequenciais e compartilham o
 * banco do E2E (recriado a cada execução).
 */
import { createHash, randomBytes } from 'node:crypto';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import * as env from './env.js';

const ROLE_NAME = 'Plantonista E2E';
const PLUGIN_VIEW = `${env.PLUGIN_ID}.contact:view`;
const CONTACTS_PATH = `/ext/${env.PLUGIN_ID}`;
const CONTACTS_API = `/api/extensions/${env.PLUGIN_ID}/contacts`;

const sql = postgres(env.DATABASE_URL, { max: 1, onnotice: () => undefined });
let roleId = '';
let member: BrowserContext;

test.describe.configure({ mode: 'serial' });
test.afterAll(async () => {
  await member?.close();
  await sql.end();
});

/** Usuário ativo com sessão própria (o login real é por IdP externo, fora do alcance do E2E). */
async function userWithSession(
  email: string,
  name: string,
): Promise<{ id: string; token: string }> {
  const [user] = await sql<{ id: string }[]>`
    insert into users (email, name) values (${email}, ${name}) returning id`;
  const token = randomBytes(32).toString('base64url');
  await sql`
    insert into sessions (id, user_id, expires_at)
    values (${createHash('sha256').update(token).digest('hex')}, ${user!.id},
      now() + interval '1 hour')`;
  return { id: user!.id, token };
}

async function contextOf(browser: Browser, token: string): Promise<BrowserContext> {
  const context = await browser.newContext({
    baseURL: env.BASE_URL,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
  });
  await context.addCookies([{ name: env.SESSION_COOKIE, value: token, url: env.BASE_URL }]);
  return context;
}

const menu = (page: Page) => page.getByRole('navigation', { name: 'Principal' });
const menuLink = (page: Page, name: string) => menu(page).getByRole('link', { name, exact: true });

/**
 * Marca ou desmarca uma permissão na grade do formulário de papel. A grade é paginada: busca pela
 * chave (`recurso:ação`) e acha o checkbox pelo rótulo acessível, que termina com `(chave)`.
 */
async function setPermission(page: Page, key: string, checked: boolean) {
  await page.getByPlaceholder('Buscar por ação, recurso ou descrição').fill(key);
  const box = page.getByRole('checkbox', { name: new RegExp(`[(]${key}[)]$`) });
  await (checked ? box.check() : box.uncheck());
}

async function openApp(page: Page, path = '/') {
  await page.goto(path);
  await expect(menu(page)).toBeVisible();
}

test.describe('papéis e permissões', () => {
  test('Admin cadastra um papel e o atribui a um usuário, que vê só o permitido', async ({
    page,
    browser,
  }) => {
    await page.goto('/roles/new');
    await page.getByLabel('Nome', { exact: true }).fill(ROLE_NAME);
    await page.getByLabel('Descrição', { exact: true }).fill('Só consulta calendário e feriados.');
    await setPermission(page, 'schedule:view', true);
    await setPermission(page, 'holiday:view', true);
    await setPermission(page, 'plugin:use', true);
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page).toHaveURL(/\/roles$/);
    await expect(page.getByRole('table', { name: 'Papéis' }).getByText(ROLE_NAME)).toBeVisible();

    const created = await page.request.get('/api/roles');
    const roles = (await created.json()) as { id: string; name: string }[];
    roleId = roles.find((r) => r.name === ROLE_NAME)!.id;

    const carla = await userWithSession('carla@e2e.test', 'Carla');
    const [team] = await sql<{ name: string }[]>`
      select name from teams where id = ${env.DEFAULT_TEAM_ID}`;
    await page.goto(`/teams/${env.DEFAULT_TEAM_ID}/members/new`);
    await page
      .getByRole('combobox', { name: 'Membro', exact: true })
      .selectOption({ label: 'Carla (carla@e2e.test)' });
    await page
      .getByRole('combobox', { name: 'Papel', exact: true })
      .selectOption({ label: ROLE_NAME });
    await page.getByRole('button', { name: 'Vincular', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/teams/${env.DEFAULT_TEAM_ID}/members$`));
    const row = page
      .getByRole('table', { name: `Membros de ${team!.name}` })
      .getByRole('row', { name: /Carla/ });
    await expect(row).toContainText(ROLE_NAME);

    await expect(row).toContainText('Pendente');

    // O vínculo nasce como convite: sem aceitar, Carla segue sem as permissões do papel.
    member = await contextOf(browser, carla.token);
    const mine = await member.newPage();
    await openApp(mine);
    await expect(mine).toHaveURL(/\/invitations$/);
    await expect(mine.getByText(ROLE_NAME)).toBeVisible();
    await expect(menuLink(mine, 'Feriados')).toBeVisible();
    await expect(menuLink(mine, 'Plantão')).toHaveCount(0);
    expect((await member.request.get(CONTACTS_API)).status()).toBe(403);
    await mine.getByRole('button', { name: 'Sim, aceitar' }).click();
    await expect(mine).not.toHaveURL(/\/invitations$/);
    await openApp(mine);
    await expect(menuLink(mine, 'Calendário')).toBeVisible();
    await expect(menuLink(mine, 'Feriados')).toBeVisible();
    for (const hidden of ['Plantão', 'Membros', 'Auditoria', 'Papéis', 'Plugins', 'Escala']) {
      await expect(menuLink(mine, hidden)).toHaveCount(0);
    }

    await mine.goto('/roles');
    await expect(mine.getByRole('heading', { name: 'Acesso restrito' })).toBeVisible();
    expect((await member.request.get('/api/roles')).status()).toBe(403);
    expect((await member.request.get('/api/holidays')).status()).toBe(200);
    await mine.close();
  });

  test('usuário novo, sem vínculo nem papel, entra como Convidado', async ({ browser }) => {
    const visitor = await userWithSession('visita@e2e.test', 'Visita');
    const context = await contextOf(browser, visitor.token);
    const page = await context.newPage();
    await openApp(page);

    await expect(page.getByText('Convidado', { exact: true }).first()).toBeVisible();
    await expect(menuLink(page, 'Calendário')).toBeVisible();
    for (const hidden of ['Plantão', 'Trocas', 'Membros', 'Auditoria', 'Papéis', 'Plugins']) {
      await expect(menuLink(page, hidden)).toHaveCount(0);
    }

    const me = await context.request.get('/auth/me');
    const body = (await me.json()) as { activeRole: { name: string }; permissions: string[] };
    expect(body.activeRole.name).toBe('Convidado');
    expect(body.permissions).toContain('schedule:view');
    expect(body.permissions).not.toContain('schedule:view-own');
    expect(body.permissions).not.toContain('role:view');
    expect((await context.request.get('/api/roles')).status()).toBe(403);
    await context.close();
  });

  test('permissão do plugin aparece no catálogo, é concedida e revogada', async ({ page }) => {
    await page.goto('/permissions');
    await page.getByPlaceholder('Buscar por permissão ou descrição').fill('contact');
    await expect(page.getByText(PLUGIN_VIEW, { exact: true })).toBeVisible();
    // Na matriz, a origem aparece no cabeçalho do grupo do recurso, não em cada permissão.
    const group = page.locator('tr.roles-group').filter({ hasText: `Plugin ${env.PLUGIN_ID}` });
    await expect(group).toBeVisible();

    // O papel tem plugin:use, mas não a permissão do plugin: a tela e a API continuam fechadas.
    const mine = await member.newPage();
    await openApp(mine, CONTACTS_PATH);
    await expect(mine.getByRole('heading', { name: 'Acesso restrito' })).toBeVisible();
    await expect(menuLink(mine, 'Contatos')).toHaveCount(0);
    expect((await member.request.get(CONTACTS_API)).status()).toBe(403);

    await page.goto(`/roles/${roleId}`);
    await setPermission(page, PLUGIN_VIEW, true);
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page).toHaveURL(/\/roles$/);

    await openApp(mine, CONTACTS_PATH);
    await expect(menuLink(mine, 'Contatos')).toBeVisible();
    await expect(mine.getByRole('cell', { name: 'Ana Souza', exact: true })).toBeVisible();
    expect((await member.request.get(CONTACTS_API)).status()).toBe(200);

    await page.goto(`/roles/${roleId}`);
    await setPermission(page, PLUGIN_VIEW, false);
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page).toHaveURL(/\/roles$/);

    await openApp(mine, CONTACTS_PATH);
    await expect(mine.getByRole('heading', { name: 'Acesso restrito' })).toBeVisible();
    await expect(menuLink(mine, 'Contatos')).toHaveCount(0);
    expect((await member.request.get(CONTACTS_API)).status()).toBe(403);
    await mine.close();
  });
});
