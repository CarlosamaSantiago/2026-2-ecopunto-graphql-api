import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/setup-app.js';

/** 👤 Joshua — Gestión de usuarios del enunciado + logout (suite complementaria). */
describe('Usuarios y logout, suite de administración (GraphQL e2e)', () => {
  let app: INestApplication<App>;
  let admin: string;
  let camila: string;

  type GqlError = { message: string; extensions: { code: string } };
  const gql = async (query: string, variables?: object, token?: string) => {
    const req = request(app.getHttpServer())
      .post('/graphql')
      .send({ query, variables });
    if (token) req.set('Authorization', `Bearer ${token}`);
    return (await req).body as {
      data?: Record<string, any>;
      errors?: GqlError[];
    };
  };
  const code = (b: { errors?: GqlError[] }) => b.errors?.[0]?.extensions.code;
  const login = async (email: string, password = 'Ecopunto123') =>
    (
      await gql(`mutation($i: LoginInput!) { login(input: $i) { token } }`, {
        i: { email, password },
      })
    ).data?.login?.token as string;

  const USERS = `query($f: UsersFilterInput, $p: PaginationInput) {
    users(filter: $f, pagination: $p) { data { id email roles isActive } meta { total page limit totalPages } }
  }`;
  const CREATE = `mutation($i: CreateUserInput!) { createUser(input: $i) { id email roles isActive } }`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = setupApp(moduleRef.createNestApplication());
    await app.init();
    await gql('mutation { executeSeed }');
    [admin, camila] = await Promise.all([
      login('admin@ecopunto.co'),
      login('camila@ecopunto.co'),
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  it('cualquier autenticado ve la lista; sin token -> UNAUTHENTICATED', async () => {
    const res = await gql(USERS, { p: { limit: 2 } }, camila);
    expect(res.data!.users.data).toHaveLength(2);
    expect(res.data!.users.meta.total).toBeGreaterThanOrEqual(3);
    expect(code(await gql(USERS))).toBe('UNAUTHENTICATED');
  });

  it('filtra por rol y busca por correo', async () => {
    const res = await gql(
      USERS,
      { f: { role: 'operator', search: 'operador' } },
      camila,
    );
    expect(res.data!.users.data.map((u: { email: string }) => u.email)).toEqual(
      ['operador@ecopunto.co'],
    );
  });

  it('el admin crea, modifica y elimina; el citizen recibe FORBIDDEN', async () => {
    const email = `nuevo${Date.now()}@ecopunto.co`;
    const input = {
      fullName: 'Nuevo Operador',
      email,
      password: 'Abc12345',
      roles: ['operator'],
    };
    expect(code(await gql(CREATE, { i: input }, camila))).toBe('FORBIDDEN');

    const created = await gql(CREATE, { i: input }, admin);
    const id = created.data!.createUser.id;
    expect(created.data!.createUser.roles).toEqual(['operator']);
    expect(await login(email, 'Abc12345')).toBeTruthy();

    expect(code(await gql(CREATE, { i: input }, admin))).toBe('CONFLICT');

    const upd = await gql(
      `mutation($id: ID!) { updateUser(id: $id, input: { roles: [citizen, operator] }) { roles } }`,
      { id },
      admin,
    );
    expect(upd.data!.updateUser.roles).toEqual(['citizen', 'operator']);
    expect(
      code(
        await gql(
          `mutation($id: ID!) { updateUser(id: $id, input: { fullName: "X Y Z" }) { id } }`,
          { id },
          camila,
        ),
      ),
    ).toBe('FORBIDDEN');

    const del = await gql(
      `mutation($id: ID!) { removeUser(id: $id) { isActive } }`,
      { id },
      admin,
    );
    expect(del.data!.removeUser.isActive).toBe(false);
    // Desactivado: ya no puede iniciar sesión
    const again = await gql(
      `mutation($i: LoginInput!) { login(input: $i) { token } }`,
      { i: { email, password: 'Abc12345' } },
    );
    expect(code(again)).toBe('UNAUTHENTICATED');
  });

  it('validaciones: contraseña débil -> BAD_USER_INPUT; usuario inexistente -> NOT_FOUND', async () => {
    const res = await gql(
      CREATE,
      {
        i: {
          fullName: 'Débil',
          email: 'debil@x.co',
          password: 'abc',
          roles: ['citizen'],
        },
      },
      admin,
    );
    expect(code(res)).toBe('BAD_USER_INPUT');
    const missing = await gql(
      `query { user(id: "00000000-0000-4000-8000-000000000000") { id } }`,
      {},
      admin,
    );
    expect(code(missing)).toBe('NOT_FOUND');
  });

  it('el admin no puede quitarse su rol admin ni eliminarse', async () => {
    const me = await gql('{ me { id } }', {}, admin);
    const id = me.data!.me.id;
    expect(
      code(
        await gql(
          `mutation($id: ID!) { updateUser(id: $id, input: { roles: [citizen] }) { id } }`,
          { id },
          admin,
        ),
      ),
    ).toBe('BAD_USER_INPUT');
    expect(
      code(
        await gql(
          `mutation($id: ID!) { removeUser(id: $id) { id } }`,
          { id },
          admin,
        ),
      ),
    ).toBe('BAD_USER_INPUT');
  });

  it('updateProfile edita mi nombre y teléfono', async () => {
    const res = await gql(
      `mutation { updateProfile(input: { fullName: "Camila Ruiz", phone: "3001234567" }) { fullName phone } }`,
      {},
      camila,
    );
    expect(res.data!.updateProfile).toEqual({
      fullName: 'Camila Ruiz',
      phone: '3001234567',
    });
  });

  it('logout invalida el token', async () => {
    const token = await login('operador@ecopunto.co');
    const out = await gql('mutation { logout }', {}, token);
    expect(out.data!.logout).toBe(true);
    expect(code(await gql('{ me { id } }', {}, token))).toBe('UNAUTHENTICATED');
  });
});
