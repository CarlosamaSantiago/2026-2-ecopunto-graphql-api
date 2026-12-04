import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/setup-app.js';

<<<<<<< HEAD
/**
 * 👤 Santiago — Gestión de usuarios y sesión (GraphQL e2e).
 * Enunciado: el superadmin (admin) crea, modifica y elimina usuarios; cualquier
 * autenticado ve la lista; el resto no puede modificar. Más el logout real.
 */
describe('Usuarios y sesión (GraphQL e2e)', () => {
  let app: INestApplication<App>;
  let admin: string;
  let adminId: string;
  let camila: string;

  type GqlError = { message: string; extensions: { code: string } };
  type GqlBody = { data?: Record<string, any> | null; errors?: GqlError[] };

=======
/** Gestión de usuarios del enunciado + logout. */
describe('Usuarios y logout (GraphQL e2e)', () => {
  let app: INestApplication<App>;
  let admin: string;
  let camila: string;

  type GqlError = { message: string; extensions: { code: string } };
>>>>>>> c60e5722eac04994d137aa60f824fcb565c57ef0
  const gql = async (query: string, variables?: object, token?: string) => {
    const req = request(app.getHttpServer())
      .post('/graphql')
      .send({ query, variables });
    if (token) req.set('Authorization', `Bearer ${token}`);
<<<<<<< HEAD
    return (await req).body as GqlBody;
  };
  const code = (b: GqlBody) => b.errors?.[0]?.extensions.code;
  const message = (b: GqlBody) => b.errors?.[0]?.message;

  const LOGIN = `mutation($i: LoginInput!) { login(input: $i) { token user { id roles } } }`;
  const login = async (email: string, password = 'Ecopunto123') =>
    (await gql(LOGIN, { i: { email, password } })).data!.login as {
      token: string;
      user: { id: string; roles: string[] };
    };

  const USERS = `query($f: UsersFilterInput, $p: PaginationInput) {
    users(filter: $f, pagination: $p) { data { id email roles } meta { total page limit totalPages } }
  }`;
  const CREATE = `mutation($i: CreateUserInput!) { createUser(input: $i) { id email fullName roles isActive } }`;
  const UPDATE = `mutation($id: ID!, $i: UpdateUserInput!) { updateUser(id: $id, input: $i) { id fullName roles } }`;
  const REMOVE = `mutation($id: ID!) { removeUser(id: $id) { id isActive } }`;
  const PROFILE = `mutation($i: UpdateProfileInput!) { updateProfile(input: $i) { fullName phone roles } }`;
  const ME = `{ me { email fullName } }`;

  /** Correo único por prueba para no chocar con otras corridas. */
  const uniqueEmail = (prefix: string) =>
    `${prefix}.${Date.now()}${Math.floor(Math.random() * 1000)}@test.co`;

  const createUser = (over: object = {}) =>
    gql(
      CREATE,
      {
        i: {
          fullName: 'Usuario De Prueba',
          email: uniqueEmail('nuevo'),
          password: 'Abc12345',
          roles: ['citizen'],
          ...over,
        },
      },
      admin,
    );
=======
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
>>>>>>> c60e5722eac04994d137aa60f824fcb565c57ef0

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = setupApp(moduleRef.createNestApplication());
    await app.init();
<<<<<<< HEAD

    await gql('mutation { executeSeed }');
    const a = await login('admin@ecopunto.co');
    admin = a.token;
    adminId = a.user.id;
    camila = (await login('camila@ecopunto.co')).token;
=======
    await gql('mutation { executeSeed }');
    [admin, camila] = await Promise.all([
      login('admin@ecopunto.co'),
      login('camila@ecopunto.co'),
    ]);
>>>>>>> c60e5722eac04994d137aa60f824fcb565c57ef0
  });

  afterAll(async () => {
    await app.close();
  });

<<<<<<< HEAD
  describe('users (lista)', () => {
    it('cualquier autenticado la ve, paginada', async () => {
      const res = await gql(USERS, { p: { page: 1, limit: 2 } }, camila);
      expect(res.errors).toBeUndefined();
      expect(res.data!.users.data).toHaveLength(2);
      expect(res.data!.users.meta).toMatchObject({ page: 1, limit: 2 });
      // el seed trae al menos admin, operador y Camila
      expect(res.data!.users.meta.total).toBeGreaterThanOrEqual(3);
      expect(res.data!.users.meta.totalPages).toBeGreaterThanOrEqual(2);
    });

    it('filtra por rol', async () => {
      const res = await gql(USERS, { f: { role: 'operator' } }, camila);
      const users = res.data!.users.data as { roles: string[] }[];
      expect(users.length).toBeGreaterThan(0);
      expect(users.every((u) => u.roles.includes('operator'))).toBe(true);
    });

    it('busca por nombre o correo sin importar mayúsculas', async () => {
      const res = await gql(USERS, { f: { search: 'CAMILA' } }, admin);
      expect(res.data!.users.data).toEqual([
        expect.objectContaining({ email: 'camila@ecopunto.co' }),
      ]);
    });

    it('sin token -> UNAUTHENTICATED', async () => {
      expect(code(await gql(USERS))).toBe('UNAUTHENTICATED');
    });
  });

  describe('createUser', () => {
    it('el admin crea un usuario con el rol que elija y puede iniciar sesión', async () => {
      const email = uniqueEmail('operador');
      const res = await createUser({ email, roles: ['operator'] });

      expect(res.errors).toBeUndefined();
      expect(res.data!.createUser).toMatchObject({
        email,
        roles: ['operator'],
        isActive: true,
      });
      const session = await login(email, 'Abc12345');
      expect(session.user.roles).toEqual(['operator']);
    });

    it('un ciudadano no puede crear usuarios -> FORBIDDEN', async () => {
      const res = await gql(
        CREATE,
        {
          i: {
            fullName: 'No Permitido',
            email: uniqueEmail('x'),
            password: 'Abc12345',
            roles: ['admin'],
          },
        },
        camila,
      );
      expect(code(res)).toBe('FORBIDDEN');
    });

    it('correo repetido -> BAD_USER_INPUT con mensaje claro', async () => {
      const res = await createUser({ email: 'camila@ecopunto.co' });
      expect(code(res)).toBe('BAD_USER_INPUT');
      expect(message(res)).toBe('Ya existe una cuenta con ese correo');
    });

    it('valida el input (contraseña débil, correo inválido)', async () => {
      const res = await createUser({ email: 'no-es-correo', password: 'abc' });
      expect(code(res)).toBe('BAD_USER_INPUT');
    });
  });

  describe('updateUser', () => {
    it('el admin cambia roles y el token anterior del usuario deja de servir', async () => {
      const email = uniqueEmail('rol');
      const id = (await createUser({ email })).data!.createUser.id as string;
      const before = await login(email, 'Abc12345');

      const res = await gql(
        UPDATE,
        { id, i: { roles: ['citizen', 'operator'], fullName: 'Nuevo Nombre' } },
        admin,
      );

      expect(res.data!.updateUser).toMatchObject({
        fullName: 'Nuevo Nombre',
        roles: ['citizen', 'operator'],
      });
      // sesión cerrada: el token viejo ya no sirve, uno nuevo trae los roles nuevos
      expect(code(await gql(ME, undefined, before.token))).toBe(
        'UNAUTHENTICATED',
      );
      const after = await login(email, 'Abc12345');
      expect(after.user.roles).toEqual(['citizen', 'operator']);
    });

    it('un admin no puede quitarse su propio rol admin', async () => {
      const res = await gql(
        UPDATE,
        { id: adminId, i: { roles: ['citizen'] } },
        admin,
      );
      expect(code(res)).toBe('BAD_USER_INPUT');
      expect(message(res)).toBe('No puedes quitarte tu propio rol de admin');
    });

    it('un ciudadano no puede modificar usuarios -> FORBIDDEN', async () => {
      const res = await gql(
        UPDATE,
        { id: adminId, i: { fullName: 'Hackeado' } },
        camila,
      );
      expect(code(res)).toBe('FORBIDDEN');
    });

    it('usuario que no existe -> NOT_FOUND', async () => {
      const res = await gql(
        UPDATE,
        {
          id: '00000000-0000-4000-8000-000000000000',
          i: { fullName: 'Nadie' },
        },
        admin,
      );
      expect(code(res)).toBe('NOT_FOUND');
    });
  });

  describe('removeUser', () => {
    it('el admin lo desactiva (soft delete) y ya no puede iniciar sesión', async () => {
      const email = uniqueEmail('borrar');
      const id = (await createUser({ email })).data!.createUser.id as string;

      const res = await gql(REMOVE, { id }, admin);

      expect(res.data!.removeUser).toEqual({ id, isActive: false });
      const retry = await gql(LOGIN, { i: { email, password: 'Abc12345' } });
      expect(code(retry)).toBe('UNAUTHENTICATED');
      expect(message(retry)).toBe('Usuario inactivo');
    });

    it('un admin no puede eliminarse a sí mismo', async () => {
      const res = await gql(REMOVE, { id: adminId }, admin);
      expect(code(res)).toBe('BAD_USER_INPUT');
    });

    it('un ciudadano no puede eliminar usuarios -> FORBIDDEN', async () => {
      expect(code(await gql(REMOVE, { id: adminId }, camila))).toBe(
        'FORBIDDEN',
      );
    });
  });

  describe('updateProfile', () => {
    it('cada uno edita su nombre y teléfono (no sus roles)', async () => {
      const res = await gql(
        PROFILE,
        { i: { fullName: '  Camila Rodríguez  ', phone: '3001234567' } },
        camila,
      );
      expect(res.data!.updateProfile).toEqual({
        fullName: 'Camila Rodríguez',
        phone: '3001234567',
        roles: ['citizen'],
      });
    });

    it('valida el input -> BAD_USER_INPUT', async () => {
      const res = await gql(PROFILE, { i: { fullName: 'C' } }, camila);
      expect(code(res)).toBe('BAD_USER_INPUT');
    });
  });

  describe('logout', () => {
    it('cierra la sesión en todos los dispositivos', async () => {
      const email = uniqueEmail('logout');
      await createUser({ email });
      const phone = await login(email, 'Abc12345');
      const laptop = await login(email, 'Abc12345');

      const res = await gql('mutation { logout }', undefined, phone.token);
      expect(res.data).toEqual({ logout: true });

      // los dos tokens anteriores dejan de servir
      expect(code(await gql(ME, undefined, phone.token))).toBe(
        'UNAUTHENTICATED',
      );
      expect(code(await gql(ME, undefined, laptop.token))).toBe(
        'UNAUTHENTICATED',
      );
      // y puede volver a entrar
      const again = await login(email, 'Abc12345');
      expect((await gql(ME, undefined, again.token)).data!.me.email).toBe(
        email,
      );
    });

    it('sin token -> UNAUTHENTICATED', async () => {
      expect(code(await gql('mutation { logout }'))).toBe('UNAUTHENTICATED');
    });
=======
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
>>>>>>> c60e5722eac04994d137aa60f824fcb565c57ef0
  });
});
