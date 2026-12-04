import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { addDays, todayInCali } from '../src/pickups/pickups.service.js';
import { setupApp } from '../src/setup-app.js';

// recolecciones, recompensas y notificaciones: crud propio, admin sobre
// cualquiera, otro ciudadano no ve las ajenas, estados, puntos y canjes
describe('Recolecciones, recompensas y notificaciones (GraphQL e2e)', () => {
  let app: INestApplication<App>;
  let admin: string;
  let operator: string;
  let camila: string;
  let stranger: string;
  let operatorId: string;
  let addressId: string;
  let categories: Record<string, string>;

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
  const login = async (email: string) =>
    (
      await gql(`mutation($i: LoginInput!) { login(input: $i) { token } }`, {
        i: { email, password: 'Ecopunto123' },
      })
    ).data!.login.token as string;

  const CREATE = `mutation($i: CreatePickupInput!) {
    createPickup(input: $i) { id status addressLine items { quantity category { slug } } statusHistory { status } }
  }`;
  const STATUS = `mutation($id: ID!, $s: PickupStatus!) {
    updatePickupStatus(id: $id, input: { status: $s }) { status pointsAwarded }
  }`;
  const ME = `{ me { ecoPoints } }`;

  const newPickup = async (token: string, over: object = {}) => {
    const res = await gql(
      CREATE,
      {
        i: {
          items: [{ categoryId: categories.pilas, quantity: 'ONE_BAG' }],
          scheduledDate: addDays(todayInCali(), 1),
          timeSlot: 'MORNING_LATE',
          addressId,
          ...over,
        },
      },
      token,
    );
    return res;
  };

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
    stranger = (
      await gql(
        `mutation($i: RegisterInput!) { register(input: $i) { token } }`,
        {
          i: {
            fullName: 'Vecino Curioso',
            email: `vecino${Date.now()}@test.co`,
            password: 'Abc12345',
          },
        },
      )
    ).data!.register.token;

    operatorId = (await gql('{ me { id } }', {}, operator)).data!.me.id;
    addressId = (
      await gql('{ myAddresses { id isDefault } }', {}, camila)
    ).data!.myAddresses.find((a: { isDefault: boolean }) => a.isDefault).id;
    const cats = await gql('{ wasteCategories { id slug } }', {}, camila);
    categories = Object.fromEntries(
      cats.data!.wasteCategories.map((c: { slug: string; id: string }) => [
        c.slug,
        c.id,
      ]),
    );
  });

  afterAll(async () => {
    await app.close();
  });

  describe('CRUD propio', () => {
    it('Camila agenda en su dirección: SCHEDULED con historial', async () => {
      const res = await newPickup(camila);
      expect(res.data!.createPickup).toMatchObject({
        status: 'SCHEDULED',
        addressLine: 'Cl. 13 # 66-40, apto 502',
        statusHistory: [{ status: 'SCHEDULED' }],
      });
    });

    it('validaciones: fecha pasada, sin residuos y dirección ajena', async () => {
      expect(
        code(
          await newPickup(camila, {
            scheduledDate: addDays(todayInCali(), -1),
          }),
        ),
      ).toBe('BAD_USER_INPUT');
      expect(code(await newPickup(camila, { items: [] }))).toBe(
        'BAD_USER_INPUT',
      );
      expect(code(await newPickup(stranger))).toBe('NOT_FOUND');
    });

    it('lista paginada de las suyas (el seed trae 2) con filtro por estado', async () => {
      const q = `query($f: PickupsFilterInput) { pickups(filter: $f) { data { id status } meta { total } } }`;
      const all = await gql(q, {}, camila);
      expect(all.data!.pickups.meta.total).toBeGreaterThanOrEqual(3);
      const delivered = await gql(q, { f: { status: 'DELIVERED' } }, camila);
      expect(
        delivered.data!.pickups.data.every(
          (p: { status: string }) => p.status === 'DELIVERED',
        ),
      ).toBe(true);
      const none = await gql(q, {}, stranger);
      expect(none.data!.pickups.meta.total).toBe(0);
    });

    it('reagenda la suya; otro ciudadano no la ve ni la toca (NOT_FOUND)', async () => {
      const id = (await newPickup(camila)).data!.createPickup.id;
      const upd = await gql(
        `mutation($id: ID!) { updatePickup(id: $id, input: { timeSlot: AFTERNOON_LATE, notes: "Timbre 2" }) { timeSlot notes } }`,
        { id },
        camila,
      );
      expect(upd.data!.updatePickup).toEqual({
        timeSlot: 'AFTERNOON_LATE',
        notes: 'Timbre 2',
      });

      const q = `query($id: ID!) { pickup(id: $id) { id } }`;
      expect(code(await gql(q, { id }, stranger))).toBe('NOT_FOUND');
      expect(
        code(
          await gql(
            `mutation($id: ID!) { removePickup(id: $id) { id } }`,
            { id },
            stranger,
          ),
        ),
      ).toBe('NOT_FOUND');
    });

    it('elimina la suya mientras está agendada', async () => {
      const id = (await newPickup(camila)).data!.createPickup.id;
      const del = await gql(
        `mutation($id: ID!) { removePickup(id: $id) { id status } }`,
        { id },
        camila,
      );
      expect(del.data!.removePickup).toEqual({ id, status: 'SCHEDULED' });
      expect(
        code(
          await gql(
            `query($id: ID!) { pickup(id: $id) { id } }`,
            { id },
            camila,
          ),
        ),
      ).toBe('NOT_FOUND');
    });
  });

  describe('admin sobre las de cualquiera', () => {
    it('la lista del admin dice de quien es cada recoleccion', async () => {
      const res = await gql(
        `{ pickups { data { id user { email } } } }`,
        {},
        admin,
      );
      expect(res.errors).toBeUndefined();
      expect(
        res.data!.pickups.data.some(
          (p: { user: { email: string } }) =>
            p.user.email === 'camila@ecopunto.co',
        ),
      ).toBe(true);
    });

    it('ve todas, modifica y elimina la de Camila', async () => {
      const id = (await newPickup(camila)).data!.createPickup.id;
      const upd = await gql(
        `mutation($id: ID!) { updatePickup(id: $id, input: { notes: "Cambio del admin" }) { notes } }`,
        { id },
        admin,
      );
      expect(upd.data!.updatePickup.notes).toBe('Cambio del admin');

      const del = await gql(
        `mutation($id: ID!) { removePickup(id: $id) { id } }`,
        { id },
        admin,
      );
      expect(del.data!.removePickup.id).toBe(id);
    });

    it('citizen no puede asignar operador (FORBIDDEN)', async () => {
      const id = (await newPickup(camila)).data!.createPickup.id;
      const q = `mutation($id: ID!, $op: ID!) { assignPickupOperator(id: $id, operatorId: $op) { id } }`;
      expect(code(await gql(q, { id, op: operatorId }, camila))).toBe(
        'FORBIDDEN',
      );
    });
  });

  describe('máquina de estados y EcoPuntos', () => {
    it('admin asigna, operador avanza hasta DELIVERED y Camila gana puntos', async () => {
      const before = (await gql(ME, {}, camila)).data!.me.ecoPoints;
      const id = (await newPickup(camila)).data!.createPickup.id;

      const assign = await gql(
        `mutation($id: ID!, $op: ID!) { assignPickupOperator(id: $id, operatorId: $op) { operator { id } } }`,
        { id, op: operatorId },
        admin,
      );
      expect(assign.data!.assignPickupOperator.operator.id).toBe(operatorId);

      // saltarse estados -> BAD_USER_INPUT
      expect(code(await gql(STATUS, { id, s: 'DELIVERED' }, operator))).toBe(
        'BAD_USER_INPUT',
      );
      // el ciudadano no avanza estados -> FORBIDDEN
      expect(code(await gql(STATUS, { id, s: 'ON_THE_WAY' }, camila))).toBe(
        'FORBIDDEN',
      );

      for (const s of ['ON_THE_WAY', 'PICKED_UP', 'DELIVERED']) {
        const res = await gql(STATUS, { id, s }, operator);
        expect(res.data!.updatePickupStatus.status).toBe(s);
      }

      const after = (await gql(ME, {}, camila)).data!.me.ecoPoints;
      expect(after).toBe(before + 50);

      const notifs = await gql(
        '{ unreadNotificationsCount myNotifications { id title } }',
        {},
        camila,
      );
      expect(notifs.data!.unreadNotificationsCount).toBeGreaterThan(0);
      expect(notifs.data!.myNotifications[0].title).toBe(
        'Tus residuos llegaron a un operador autorizado',
      );

      // ya entregada: el dueno no la puede eliminar
      expect(
        code(
          await gql(
            `mutation($id: ID!) { removePickup(id: $id) { id } }`,
            { id },
            camila,
          ),
        ),
      ).toBe('BAD_USER_INPUT');
    });

    it('historial de EcoPuntos paginado', async () => {
      const res = await gql(
        `{ myPointTransactions(pagination: { limit: 2 }) { data { amount type } meta { total } } }`,
        {},
        camila,
      );
      expect(res.data!.myPointTransactions.data).toHaveLength(2);
      expect(res.data!.myPointTransactions.meta.total).toBeGreaterThanOrEqual(
        3,
      );
    });
  });

  describe('recompensas y notificaciones', () => {
    const REWARDS = `{ rewards { id title cost stock } }`;
    const REDEEM = `mutation($id: ID!) { redeemReward(rewardId: $id) { code cost } }`;

    it('resumen: saldo, nivel e impacto', async () => {
      const res = await gql(
        '{ myRewardsSummary { ecoPoints level { name } impact { batteries oilLiters waterProtectedLiters } stats { pickups } } }',
        {},
        camila,
      );
      const s = res.data!.myRewardsSummary;
      expect(s.ecoPoints).toBeGreaterThanOrEqual(1250);
      expect(s.level.name).toBe('Guardián verde');
      expect(s.impact.waterProtectedLiters).toBe(s.impact.oilLiters * 40_000);
    });

    it('canjea un cupón: código ECO-XXXX-XXXX y se descuentan los puntos', async () => {
      const before = (await gql(ME, {}, camila)).data!.me.ecoPoints;
      const list = (await gql(REWARDS, {}, camila)).data!.rewards;
      const bag = list.find((r: { title: string }) =>
        r.title.startsWith('Bolsa'),
      );
      const res = await gql(REDEEM, { id: bag.id }, camila);
      expect(res.data!.redeemReward.code).toMatch(
        /^ECO-[A-Z2-9]{4}-[A-Z2-9]{4}$/,
      );
      expect((await gql(ME, {}, camila)).data!.me.ecoPoints).toBe(
        before - bag.cost,
      );
      const mine = await gql('{ myRedemptions { code } }', {}, camila);
      expect(mine.data!.myRedemptions).toHaveLength(1);
    });

    it('sin stock o sin saldo -> BAD_USER_INPUT', async () => {
      const list = (await gql(REWARDS, {}, camila)).data!.rewards;
      const soldOut = list.find((r: { stock: number | null }) => r.stock === 0);
      expect(code(await gql(REDEEM, { id: soldOut.id }, camila))).toBe(
        'BAD_USER_INPUT',
      );
      const tree = list.find((r: { cost: number }) => r.cost === 1500);
      expect(code(await gql(REDEEM, { id: tree.id }, stranger))).toBe(
        'BAD_USER_INPUT',
      );
    });

    it('CRUD de cupones solo admin', async () => {
      const create = `mutation { createReward(input: { title: "Bono MIO", cost: 600, stock: 20 }) { id stock } }`;
      expect(code(await gql(create, {}, camila))).toBe('FORBIDDEN');
      const id = (await gql(create, {}, admin)).data!.createReward.id;
      const upd = await gql(
        `mutation($id: ID!) { updateReward(id: $id, input: { stock: 15 }) { stock } }`,
        { id },
        admin,
      );
      expect(upd.data!.updateReward.stock).toBe(15);
      const del = await gql(
        `mutation($id: ID!) { removeReward(id: $id) { isActive } }`,
        { id },
        admin,
      );
      expect(del.data!.removeReward.isActive).toBe(false);
    });

    it('marcar notificaciones como leídas', async () => {
      const list = await gql('{ myNotifications { id isRead } }', {}, camila);
      const unread = list.data!.myNotifications.find(
        (n: { isRead: boolean }) => !n.isRead,
      );
      const one = await gql(
        `mutation($id: ID!) { markNotificationAsRead(id: $id) { isRead } }`,
        { id: unread.id },
        camila,
      );
      expect(one.data!.markNotificationAsRead.isRead).toBe(true);
      expect(
        code(
          await gql(
            `mutation($id: ID!) { markNotificationAsRead(id: $id) { id } }`,
            { id: unread.id },
            stranger,
          ),
        ),
      ).toBe('NOT_FOUND');
      await gql('mutation { markAllNotificationsAsRead }', {}, camila);
      const count = await gql('{ unreadNotificationsCount }', {}, camila);
      expect(count.data!.unreadNotificationsCount).toBe(0);
    });
  });
});
