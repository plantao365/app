import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AuthEnv } from '../auth/index.js';
import { createSecretCipher, parseKeyring } from '../crypto/index.js';
import type { Sql } from '../db.js';
import { createLogger } from '../logger.js';
import { buildTestApp, csrfHeaders, loginAs, TEST_ORIGIN, type TestUser } from '../test-app.js';
import { ADMIN_ROLE_ID } from '../permissions/index.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from '../test-utils.js';
import { encodePackage } from './package.js';
import { PluginRegistry } from './registry.js';
import { createPluginsRouter } from './router.js';
import type { PluginManifest } from './types.js';

const keyring = `1:${randomBytes(32).toString('base64')}`;

const pkg = (
  id: string,
  server: string,
  grants: string[] = ['crypto:encrypt', 'crypto:decrypt'],
) => {
  const manifest: PluginManifest = {
    id,
    name: id,
    version: '1.0.0',
    kernelApi: '^2.7.0',
    server: { entry: 'server/index.js' },
    requires: [
      { scope: 'crypto:encrypt', reason: 'Cifrar a credencial.' },
      { scope: 'crypto:decrypt', reason: 'Usar a credencial.' },
    ],
  };
  const archive = encodePackage(manifest, { 'server/index.js': server });
  return { archive: archive.toString('base64'), acceptRisk: true, grants };
};

describe.skipIf(!TEST_DATABASE_URL)('ctx.crypto do plugin', () => {
  let t: TestDb;
  let sql: Sql;
  let dir: string;
  let registry: PluginRegistry;
  let app: Hono<AuthEnv>;
  let master: TestUser;

  const call = (method: string, url: string, body?: unknown) =>
    app.request(url, {
      method,
      headers: {
        cookie: master.cookie,
        ...csrfHeaders,
        origin: TEST_ORIGIN,
        'content-type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  beforeAll(async () => {
    t = await createTestDb();
    sql = t.sql;
    dir = await mkdtemp(path.join(os.tmpdir(), 'plugin-crypto-'));
    registry = new PluginRegistry({
      sql,
      logger: createLogger({ level: 'silent' }),
      pluginsDir: dir,
      secretCipher: createSecretCipher(parseKeyring(keyring)),
    });
    app = buildTestApp(sql, (a) => a.route('/api', createPluginsRouter({ registry })));
    master = await loginAs(sql, { email: 'master@example.com', role: 'manager' });
    await sql`update users set is_master = true, role_id = ${ADMIN_ROLE_ID} where id = ${master.id}`;
  });

  afterAll(async () => {
    await registry.stopAll();
    await t.drop();
    await rm(dir, { recursive: true, force: true });
  });

  it('cifra e decifra com a chave do core; contexto errado falha', async () => {
    const server = `export default { async setup(ctx) {
      const blob = ctx.crypto.encrypt('segredo-123', ['t1', 'api_key']);
      let wrongContext = false;
      try { ctx.crypto.decrypt(blob, ['t2', 'api_key']); } catch { wrongContext = true; }
      await ctx.enqueueEmail(ctx.db, {
        to: 'x@example.com', subject: 'crypto', dedupeKey: 'c1',
        paragraphs: [JSON.stringify({
          available: ctx.crypto.available, version: ctx.crypto.currentVersion,
          plain: ctx.crypto.decrypt(blob, ['t1', 'api_key']),
          leaks: blob.includes('segredo-123'), wrongContext, mask: ctx.crypto.mask('segredo-123'),
        })],
      });
    } };`;
    expect((await call('POST', '/api/plugins', pkg('crypter', server))).status).toBe(201);
    expect((await call('POST', '/api/plugins/crypter/enable')).status).toBe(200);
    const [row] = await sql<{ text: string }[]>`
      select text from email_outbox where dedupe_key = 'crypter:c1'`;
    const out = JSON.parse(row!.text.split('\n').find((l) => l.startsWith('{'))!);
    expect(out).toEqual({
      available: true,
      version: 1,
      plain: 'segredo-123',
      leaks: false,
      wrongContext: true,
      mask: '••••-123',
    });
  });

  it('sem autorização de criptografia o plugin recebe crypto_not_granted', async () => {
    const server = `export default { async setup(ctx) {
      const tryIt = (fn) => { try { fn(); return 'ok'; } catch (e) { return e.message; } };
      await ctx.enqueueEmail(ctx.db, {
        to: 'x@example.com', subject: 'crypto', dedupeKey: 'c2',
        paragraphs: [JSON.stringify({
          enc: tryIt(() => ctx.crypto.encrypt('a', ['t1', 'f'])),
          dec: tryIt(() => ctx.crypto.decrypt('v1.1.x.y', ['t1', 'f'])),
        })],
      });
    } };`;
    expect((await call('POST', '/api/plugins', pkg('nogrant', server, []))).status).toBe(201);
    expect((await call('POST', '/api/plugins/nogrant/enable')).status).toBe(200);
    const [row] = await sql<{ text: string }[]>`
      select text from email_outbox where dedupe_key = 'nogrant:c2'`;
    const out = JSON.parse(row!.text.split('\n').find((l) => l.startsWith('{'))!);
    expect(out).toEqual({ enc: 'crypto_not_granted', dec: 'crypto_not_granted' });
  });
});
