import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { CoreImportInput } from '@plantao365/plugin-sdk';
import type { Sql } from '../db.js';
import { DEFAULT_TEAM_ID, loginAs, type TestUser } from '../test-app.js';
import { createTestDb, type TestDb } from '../test-utils.js';
import { analyzeImport, commitImport } from './external-import.js';

const NOW = new Date('2027-06-01T12:00:00Z');

describe.skipIf(!process.env['TEST_DATABASE_URL'])('importação por plugin (PostgreSQL)', () => {
  let t: TestDb;
  let sql: Sql;
  let manager: TestUser;
  let ana: TestUser;
  let off: TestUser;

  beforeAll(async () => {
    t = await createTestDb();
    sql = t.sql;
    manager = await loginAs(sql, { email: 'gestora@x.test', role: 'manager' });
    ana = await loginAs(sql, { email: 'ana@x.test' });
    off = await loginAs(sql, { email: 'off@x.test', active: false });
  });
  afterAll(() => t.drop());
  beforeEach(async () => {
    await sql`delete from schedules`;
    await sql`delete from domain_events`;
  });

  const input = (
    rows: CoreImportInput['rows'],
    options: Partial<CoreImportInput['options']> = {},
    actorId = manager.id,
  ): CoreImportInput => ({
    teamId: DEFAULT_TEAM_ID,
    actorId,
    rows,
    options: {
      pastStatus: 'published',
      futureStatus: 'draft',
      emitPastEvents: false,
      hoursSource: 'team',
      ...options,
    },
  });
  const row = (line: number, date: string, userId: string | null = ana.id) => ({
    line,
    date,
    userId,
  });
  const commit = (i: CoreImportInput) =>
    sql.begin((tx) => commitImport(tx as unknown as Sql, i, NOW));
  const events = async () =>
    (await sql<{ type: string }[]>`select type from domain_events order by seq`).map((e) => e.type);

  it('separa passado e futuro; só o futuro dispara evento', async () => {
    const r = await commit(input([row(2, '2027-05-01'), row(3, '2027-07-01')]));
    expect(r.errors).toEqual([]);
    expect(r.segments.map((s) => [s.status, s.emitsEvents])).toEqual([
      ['published', false],
      ['draft', true],
    ]);
    expect(r.scheduleIds).toHaveLength(2);
    expect(await events()).toEqual(['schedule.generated']);
  });

  it('com emitPastEvents, a publicada dispara schedule.published', async () => {
    await commit(input([row(2, '2027-05-01')], { emitPastEvents: true }));
    expect(await events()).toEqual(['schedule.published']);
  });

  it('usa horas e período do arquivo quando pedido', async () => {
    await commit(
      input([{ ...row(2, '2027-05-03'), hours: 12, startTime: '19:00', endTime: '07:00' }], {
        hoursSource: 'file',
      }),
    );
    const [s] = await sql<{ hours: number; starts_at: Date; ends_at: Date }[]>`
      select hours, starts_at, ends_at from shifts`;
    expect(s).toEqual({
      hours: 12,
      starts_at: new Date('2027-05-03T22:00:00Z'),
      ends_at: new Date('2027-05-04T10:00:00Z'),
    });
  });

  it('membro inativo vale só para datas passadas', async () => {
    expect((await analyzeImport(sql, input([row(2, '2027-05-01', off.id)]), NOW)).errors).toEqual(
      [],
    );
    const future = await analyzeImport(sql, input([row(2, '2027-07-01', off.id)]), NOW);
    expect(future.errors[0]?.message).toContain('inativo');
  });

  it('bloqueia data repetida e período já publicado, sem gravar', async () => {
    const dup = await commit(input([row(2, '2027-05-01'), row(3, '2027-05-01')]));
    expect(dup.errors[0]?.line).toBe(3);
    expect(dup.scheduleIds).toEqual([]);
    await commit(input([row(2, '2027-05-01')]));
    const again = await commit(input([row(2, '2027-05-01')]));
    expect(again.errors[0]?.message).toContain('escala publicada');
  });

  it('quem não pode criar escala não importa', async () => {
    const r = await commit(input([row(2, '2027-05-01')], {}, ana.id));
    expect(r.errors[0]?.message).toContain('Sem permissão');
    expect(r.scheduleIds).toEqual([]);
  });
});
