import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/setup-app.js';

/**
 * 👤 Joshua — categorías, puntos (recomendador, CRUD admin, sello),
 * drop-offs y "Mis direcciones" en GraphQL.
 */
describe('Puntos, categorías y direcciones (GraphQL e2e)', () => {
  let app: INestApplication<App>;
  let admin: string;
  let operator: string;
  let camila: string;
  let stranger: string;
  let categories: Record<string, string>;
  let sanFernandoId: string;
  let unicentroId: string;

  type GqlError = { message: string; extensions: { code: string } };
  const gql = async (query: string, variables?: object, token?: string) => {
    const req = request(app.getHttpServer())
      .post('/graphql')
      .send({ query, variables });
    if (token) req.set('Authorization', `Bearer ${token}`);
    const res = await req;
    return res.body as {
      data?: Record<string, any>;
      errors?: GqlError[];
    };
  };
  const code = (body: { errors?: GqlError[] }) =>
    body.errors?.[0]?.extensions.code;

  const login = async (email: string) => {
    const body = await gql(
      `mutation($i: LoginInput!) { login(input: $i) { token } }`,
      { i: { email, password: 'Ecopunto123' } },
    );
    return body.data!.login.token as string;
  };

  const POINTS = `query($f: CollectionPointsFilterInput, $p: PaginationInput) {
    collectionPoints(filter: $f, pagination: $p) {
      data { id name neighborhood isVerified categories { slug } }
      meta { total page limit totalPages }
    }
  }`;
  const NEARBY = `query($i: NearbyPointsInput!) {
    nearbyCollectionPoints(input: $i) {
      distanceKm isOpenNow point { id name isVerified }
    }
  }`;
  const DROP_OFF = `mutation($i: CreateDropOffInput!) {
    registerDropOff(input: $i) { id quantity pointsAwarded }
  }`;
  const MY_ADDRESSES = `{ myAddresses { id label isDefault } }`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = setupApp(moduleRef.createNestApplication());
    await app.init();

    await gql('mutation { executeSeed }');
    [admin, operator, camila] = await Promise.all([
      login('admin@ecopunto.co'),
      login('operador@ecopunto.co'),
      login('camila@ecopunto.co'),
    ]);
    const reg = await gql(
      `mutation($i: RegisterInput!) { register(input: $i) { token } }`,
      {
        i: {
          fullName: 'Vecino Curioso',
          email: `vecino${Date.now()}@test.co`,
          password: 'Abc12345',
        },
      },
    );
    stranger = reg.data!.register.token;

    const cats = await gql('{ wasteCategories { id slug } }', {}, camila);
    categories = Object.fromEntries(
      cats.data!.wasteCategories.map((c: { slug: string; id: string }) => [
        c.slug,
        c.id,
      ]),
    );
    const find = async (search: string) =>
      (await gql(POINTS, { f: { search }, p: { limit: 1 } }, camila)).data!
        .collectionPoints.data[0].id as string;
    sanFernandoId = await find('San Fernando');
    unicentroId = await find('Unicentro');
  });

  afterAll(async () => {
    await app.close();
  });

  // ---------------------------------------------------------------------------
  describe('categorías', () => {
    it('sin token -> UNAUTHENTICATED', async () => {
      expect(code(await gql('{ wasteCategories { id } }'))).toBe(
        'UNAUTHENTICATED',
      );
    });

    it('lista 3 y busca por slug; slug inexistente -> NOT_FOUND', async () => {
      expect(Object.keys(categories).sort()).toEqual([
        'aceite',
        'electronicos',
        'pilas',
      ]);
      const q = `query($t: String!) { wasteCategory(term: $t) { id } }`;
      const ok = await gql(q, { t: 'pilas' }, camila);
      expect(ok.data!.wasteCategory.id).toBe(categories.pilas);
      expect(code(await gql(q, { t: 'vidrio' }, camila))).toBe('NOT_FOUND');
    });

    it('CRUD admin; citizen FORBIDDEN; slug repetido CONFLICT', async () => {
      const create = `mutation($i: CreateWasteCategoryInput!) { createWasteCategory(input: $i) { id slug } }`;
      const input = {
        slug: 'vidrio',
        name: 'Vidrio',
        description: 'Botellas',
        deliveryInstructions: 'Limpias',
        icon: 'wine',
      };
      expect(code(await gql(create, { i: input }, camila))).toBe('FORBIDDEN');
      const created = await gql(create, { i: input }, admin);
      const id = created.data!.createWasteCategory.id;
      expect(code(await gql(create, { i: input }, admin))).toBe('CONFLICT');

      const upd = await gql(
        `mutation($id: ID!) { updateWasteCategory(id: $id, input: { pointsReward: 25 }) { pointsReward } }`,
        { id },
        admin,
      );
      expect(upd.data!.updateWasteCategory.pointsReward).toBe(25);

      const del = await gql(
        `mutation($id: ID!) { removeWasteCategory(id: $id) { isActive } }`,
        { id },
        admin,
      );
      expect(del.data!.removeWasteCategory.isActive).toBe(false);
    });

    it('input inválido -> BAD_USER_INPUT', async () => {
      const res = await gql(
        `mutation { createWasteCategory(input: { slug: "Con Espacios", name: "x", description: "x", deliveryInstructions: "x", icon: "x" }) { id } }`,
        {},
        admin,
      );
      expect(code(res)).toBe('BAD_USER_INPUT');
    });
  });

  // ---------------------------------------------------------------------------
  describe('puntos', () => {
    it('pagina los 20 puntos del seed', async () => {
      const res = await gql(POINTS, { p: { page: 2, limit: 5 } }, camila);
      expect(res.data!.collectionPoints.meta).toEqual({
        total: 20,
        page: 2,
        limit: 5,
        totalPages: 4,
      });
    });

    it('filtra por categoría y verificado', async () => {
      const res = await gql(
        POINTS,
        { f: { category: 'aceite', verified: true }, p: { limit: 50 } },
        camila,
      );
      const data = res.data!.collectionPoints.data;
      expect(data.length).toBeGreaterThan(0);
      for (const p of data) {
        expect(p.isVerified).toBe(true);
        expect(p.categories.map((c: { slug: string }) => c.slug)).toContain(
          'aceite',
        );
      }
    });

    it('recomendador: verificados primero, dentro del radio', async () => {
      const res = await gql(
        NEARBY,
        { i: { lat: 3.3921, lng: -76.5458, radiusKm: 6, limit: 50 } },
        camila,
      );
      const list: {
        distanceKm: number;
        point: { isVerified: boolean };
      }[] = res.data!.nearbyCollectionPoints;
      expect(list.length).toBeGreaterThan(3);
      expect(list.every((r) => r.distanceKm <= 6)).toBe(true);
      const i = list.findIndex((r) => !r.point.isVerified);
      if (i >= 0) {
        expect(list.slice(i).every((r) => !r.point.isVerified)).toBe(true);
      }
    });

    it('recomendador: el más cercano para aceite es el de Limonar', async () => {
      const res = await gql(
        NEARBY,
        { i: { lat: 3.3921, lng: -76.5458, category: 'aceite', limit: 3 } },
        camila,
      );
      expect(res.data!.nearbyCollectionPoints[0].point.name).toBe(
        'Aceite Limpio Limonar',
      );
    });

    it('recomendador: coordenadas inválidas -> BAD_USER_INPUT', async () => {
      expect(
        code(await gql(NEARBY, { i: { lat: 200, lng: -76.5 } }, camila)),
      ).toBe('BAD_USER_INPUT');
    });

    it('detalle; inexistente -> NOT_FOUND', async () => {
      const q = `query($id: ID!) { collectionPoint(id: $id) { id name } }`;
      const ok = await gql(q, { id: sanFernandoId }, camila);
      expect(ok.data!.collectionPoint.name).toBe('EcoAcopio San Fernando');
      expect(
        code(
          await gql(q, { id: '00000000-0000-4000-8000-000000000000' }, camila),
        ),
      ).toBe('NOT_FOUND');
    });

    it('admin crea, edita, verifica y desactiva; citizen FORBIDDEN', async () => {
      const create = `mutation($i: CreateCollectionPointInput!) {
        createCollectionPoint(input: $i) { id isVerified }
      }`;
      const input = {
        name: 'Punto e2e',
        address: 'Cl. 1 # 1-1',
        neighborhood: 'Prueba',
        latitude: 3.4,
        longitude: -76.53,
        openingHours: [{ day: 1, opens: '08:00', closes: '17:00' }],
        categoryIds: [categories.pilas],
      };
      expect(code(await gql(create, { i: input }, camila))).toBe('FORBIDDEN');
      const res = await gql(create, { i: input }, admin);
      const id = res.data!.createCollectionPoint.id;
      expect(res.data!.createCollectionPoint.isVerified).toBe(false);

      const upd = await gql(
        `mutation($id: ID!, $c: [ID!]) { updateCollectionPoint(id: $id, input: { categoryIds: $c }) { categories { slug } } }`,
        { id, c: [categories.pilas, categories.aceite] },
        admin,
      );
      expect(upd.data!.updateCollectionPoint.categories).toHaveLength(2);

      const verify = `mutation($id: ID!) { setCollectionPointVerified(id: $id, isVerified: true) { isVerified } }`;
      expect(code(await gql(verify, { id }, operator))).toBe('FORBIDDEN');
      expect(
        (await gql(verify, { id }, admin)).data!.setCollectionPointVerified
          .isVerified,
      ).toBe(true);

      const del = await gql(
        `mutation($id: ID!) { removeCollectionPoint(id: $id) { isActive } }`,
        { id },
        admin,
      );
      expect(del.data!.removeCollectionPoint.isActive).toBe(false);
    });

    it('categoría inexistente al crear -> BAD_USER_INPUT', async () => {
      const res = await gql(
        `mutation($c: [ID!]!) { createCollectionPoint(input: { name: "Malo", address: "x", neighborhood: "x", latitude: 3.4, longitude: -76.5, openingHours: [], categoryIds: $c }) { id } }`,
        { c: ['00000000-0000-4000-8000-000000000000'] },
        admin,
      );
      expect(code(res)).toBe('BAD_USER_INPUT');
    });

    it('el operador edita su punto pero no uno ajeno', async () => {
      const q = `mutation($id: ID!) { updateCollectionPoint(id: $id, input: { phone: "+57 602 555 9999" }) { phone } }`;
      const own = await gql(q, { id: sanFernandoId }, operator);
      expect(own.data!.updateCollectionPoint.phone).toBe('+57 602 555 9999');
      expect(code(await gql(q, { id: unicentroId }, operator))).toBe(
        'FORBIDDEN',
      );
    });
  });

  // ---------------------------------------------------------------------------
  describe('drop-offs', () => {
    const input = (over: object = {}) => ({
      i: {
        pointId: sanFernandoId,
        userEmail: 'camila@ecopunto.co',
        categoryId: categories.pilas,
        quantity: 3,
        ...over,
      },
    });

    it('el operador registra la entrega', async () => {
      const res = await gql(DROP_OFF, input(), operator);
      // NOT_IMPLEMENTED mientras María José porta EcoPointsService.award
      if (res.errors) {
        expect(code(res)).toBe('NOT_IMPLEMENTED');
      } else {
        expect(res.data!.registerDropOff.pointsAwarded).toBe(50);
      }
    });

    it('citizen -> FORBIDDEN; punto ajeno -> FORBIDDEN', async () => {
      expect(code(await gql(DROP_OFF, input(), camila))).toBe('FORBIDDEN');
      expect(
        code(await gql(DROP_OFF, input({ pointId: unicentroId }), operator)),
      ).toBe('FORBIDDEN');
    });

    it('categoría que no recibe -> BAD_USER_INPUT; correo desconocido -> NOT_FOUND', async () => {
      expect(
        code(
          await gql(
            DROP_OFF,
            input({ categoryId: categories.electronicos }),
            operator,
          ),
        ),
      ).toBe('BAD_USER_INPUT');
      expect(
        code(
          await gql(
            DROP_OFF,
            input({ userEmail: 'nadie@ecopunto.co' }),
            operator,
          ),
        ),
      ).toBe('NOT_FOUND');
    });
  });

  // ---------------------------------------------------------------------------
  describe('mis direcciones', () => {
    type Addr = { id: string; label: string; isDefault: boolean };
    const mine = async (token: string) =>
      (await gql(MY_ADDRESSES, {}, token)).data!.myAddresses as Addr[];

    it('Camila tiene Casa (predeterminada) y Universidad', async () => {
      const list = await mine(camila);
      expect(list.map((a) => a.label)).toEqual(['Casa', 'Universidad']);
    });

    it('crear como predeterminada deja una sola; setDefault y update', async () => {
      await gql(
        `mutation { createAddress(input: { label: "Abuela", line: "Cl. 70 # 1-10", isDefault: true }) { id } }`,
        {},
        camila,
      );
      let list = await mine(camila);
      expect(list.filter((a) => a.isDefault).map((a) => a.label)).toEqual([
        'Abuela',
      ]);

      const casa = list.find((a) => a.label === 'Casa')!;
      await gql(
        `mutation($id: ID!) { setDefaultAddress(id: $id) { id } }`,
        { id: casa.id },
        camila,
      );
      const upd = await gql(
        `mutation($id: ID!) { updateAddress(id: $id, input: { label: "Mi casa" }) { label isDefault } }`,
        { id: casa.id },
        camila,
      );
      expect(upd.data!.updateAddress).toEqual({
        label: 'Mi casa',
        isDefault: true,
      });
      list = await mine(camila);
      expect(list.filter((a) => a.isDefault)).toHaveLength(1);
    });

    it('otro usuario -> NOT_FOUND', async () => {
      const [addr] = await mine(camila);
      const res = await gql(
        `mutation($id: ID!) { removeAddress(id: $id) { id } }`,
        { id: addr.id },
        stranger,
      );
      expect(code(res)).toBe('NOT_FOUND');
    });

    it('borrar la predeterminada pasa el default a otra', async () => {
      const def = (await mine(camila)).find((a) => a.isDefault)!;
      const res = await gql(
        `mutation($id: ID!) { removeAddress(id: $id) { id label } }`,
        { id: def.id },
        camila,
      );
      expect(res.data!.removeAddress.id).toBe(def.id);
      const list = await mine(camila);
      expect(list.find((a) => a.id === def.id)).toBeUndefined();
      expect(list.filter((a) => a.isDefault)).toHaveLength(1);
    });

    it('input inválido -> BAD_USER_INPUT', async () => {
      const res = await gql(
        `mutation { createAddress(input: { label: "x", line: "1" }) { id } }`,
        {},
        camila,
      );
      expect(code(res)).toBe('BAD_USER_INPUT');
    });
  });
});
