import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bootstrapManagers } from '../auth/bootstrap.js';
import { createSession, loadSessionUser } from '../auth/sessions.js';
import {
  ADMIN_ROLE_ID,
  compatRole,
  GUEST_ROLE_ID,
  MANAGER_ROLE_ID,
  permissionsOfUser,
} from '../permissions/index.js';
import { DEFAULT_TEAM_ID } from '../test-app.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from '../test-utils.js';
import {
  createTeam,
  deleteTeam,
  respondInvitation,
  setTeamMember,
  unlinkTeamMember,
  type TeamMemberInput,
} from './service.js';

describe.skipIf(!TEST_DATABASE_URL)('papel global (users.role_id) conforme os vínculos', () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
  });
  afterAll(async () => {
    await t.drop();
  });
  beforeEach(async () => {
    await t.sql`delete from users`;
    await t.sql`delete from teams where id <> ${DEFAULT_TEAM_ID}`;
  });

  const addUser = async (email: string, roleId: string | null = null) => {
    const [u] = await t.sql<{ id: string }[]>`
      insert into users (email, name, role_id) values (${email}, 'Fulano', ${roleId}) returning id`;
    return u!.id;
  };
  const session = async (id: string) =>
    (await loadSessionUser(t.sql, (await createSession(t.sql, id, 60)).token))!;
  const role = async (id: string) => compatRole(await permissionsOfUser(t.sql, id));
  const globalRole = async (id: string) => {
    const [r] = await t.sql<{ role_id: string | null }[]>`
      select role_id from users where id = ${id}`;
    return r!.role_id;
  };
  /** Master fora das equipes: pode gerenciar qualquer uma. */
  const master = async () => {
    const id = await addUser('master@x.com', ADMIN_ROLE_ID);
    await t.sql`update users set is_master = true where id = ${id}`;
    return session(id);
  };

  /** Convida e aceita: o vínculo só vale depois do aceite. */
  const join = async (
    actor: Awaited<ReturnType<typeof session>>,
    teamId: string,
    id: string,
    input?: TeamMemberInput,
  ) => {
    await setTeamMember(t.sql, actor, teamId, id, input);
    await respondInvitation(t.sql, await session(id), teamId, true);
  };

  it('convite pendente, recusado ou cancelado não dá acesso nem papel global', async () => {
    const actor = await master();
    const id = await addUser('convidada@x.com');
    const team = await createTeam(t.sql, actor, { name: 'Temporária' });

    await setTeamMember(t.sql, actor, team.id, id, { role: 'manager' });
    await setTeamMember(t.sql, actor, DEFAULT_TEAM_ID, id, { role: 'manager' });
    expect(await globalRole(id)).toBeNull();
    expect(await role(id)).toBe('guest');
    expect((await session(id)).permissions).not.toContain('team-member:edit');

    await respondInvitation(t.sql, await session(id), DEFAULT_TEAM_ID, false);
    await unlinkTeamMember(t.sql, actor, DEFAULT_TEAM_ID, id);
    await deleteTeam(t.sql, actor, team.id);
    expect(await globalRole(id)).toBeNull();
    expect(await role(id)).toBe('guest');
  });

  it('quem ganha equipe passa a depender do vínculo; ao sair da última vira Convidado', async () => {
    const actor = await master();
    const id = await addUser('ana@x.com');
    expect(await role(id)).toBe('guest');

    await join(actor, DEFAULT_TEAM_ID, id);
    expect(await globalRole(id)).toBeNull();
    expect(await role(id)).toBe('member');

    // Sem equipe, vira Convidado: perde leitura e contatos entre equipes (#216).
    await unlinkTeamMember(t.sql, actor, DEFAULT_TEAM_ID, id);
    expect(await globalRole(id)).toBe(GUEST_ROLE_ID);
    expect(await role(id)).toBe('guest');
  });

  it('excluir equipe rebaixa ex-membro a Convidado, nunca ao papel da equipe', async () => {
    const actor = await master();
    const boss = await addUser('chefe@x.com');
    const both = await addUser('duas@x.com');
    const team = await createTeam(t.sql, actor, { name: 'Temporária' });
    await join(actor, team.id, boss, { role: 'manager' });
    await join(actor, team.id, both, { role: 'manager' });
    await join(actor, DEFAULT_TEAM_ID, both, { role: 'member' });

    await deleteTeam(t.sql, actor, team.id);

    // Quem só tinha a equipe excluída vira Convidado (como ao sair da última equipe),
    // e não Manager: o papel por-equipe nunca vira papel global (escalada de privilégio).
    expect(await globalRole(boss)).toBe(GUEST_ROLE_ID);
    expect(await role(boss)).toBe('guest');
    expect(await globalRole(both)).toBeNull();
    expect(await role(both)).toBe('member');
  });

  it('o papel global de Admin sobrevive aos vínculos e ao bootstrap', async () => {
    const actor = await master();
    const id = await addUser('adm@x.com', ADMIN_ROLE_ID);
    await setTeamMember(t.sql, actor, DEFAULT_TEAM_ID, id);
    await t.sql`update users set active = false where id = ${id}`;
    await bootstrapManagers(t.sql, ['adm@x.com']);
    expect(await globalRole(id)).toBe(ADMIN_ROLE_ID);
    expect(await role(id)).toBe('manager');
  });

  it('bootstrap de gestor não deixa papel global valendo em todas as equipes', async () => {
    await bootstrapManagers(t.sql, ['gestor@x.com']);
    const [u] = await t.sql<{ id: string; role_id: string | null }[]>`
      select id, role_id from users where email = 'gestor@x.com'`;
    expect(u!.role_id).toBeNull();
    const rows = await t.sql`select role_id from team_members where user_id = ${u!.id}`;
    expect([...rows]).toEqual([{ role_id: MANAGER_ROLE_ID }]);
    expect(await bootstrapManagers(t.sql, ['gestor@x.com'])).toEqual([]);
  });
});
