import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationsService } from '../notifications/notifications.service.js';
import { EcoPointsService } from '../rewards/eco-points.service.js';
import { EcoPointTransactionType } from '../rewards/enums/rewards.enums.js';
import { User } from '../users/entities/user.entity.js';
import { ValidRoles } from '../users/enums/valid-roles.enum.js';
import { UsersService } from '../users/users.service.js';
import { WasteCategoriesService } from '../waste-categories/waste-categories.service.js';
import {
  CollectionPointsService,
  localDayAndMinutes,
} from './collection-points.service.js';
import { CollectionPoint } from './entities/collection-point.entity.js';
import { DropOff } from './entities/drop-off.entity.js';

/** Query builder falso: cada método encadenable devuelve el mismo objeto. */
const makeQb = () => {
  const qb: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const m of [
    'leftJoinAndSelect',
    'select',
    'addSelect',
    'where',
    'andWhere',
    'setParameters',
    'orderBy',
    'addOrderBy',
    'skip',
    'take',
    'limit',
  ]) {
    qb[m] = vi.fn(() => qb);
  }
  qb.getManyAndCount = vi.fn();
  qb.getRawMany = vi.fn();
  return qb;
};

/** Fecha en hora de Cali (UTC-5, sin horario de verano). */
const cali = (iso: string) => new Date(`${iso}-05:00`);

describe('CollectionPointsService', () => {
  let service: CollectionPointsService;
  let qb: ReturnType<typeof makeQb>;

  const admin = { id: 'a1', roles: [ValidRoles.admin] } as User;
  const operator = { id: 'o1', roles: [ValidRoles.operator] } as User;
  const otherOperator = { id: 'o2', roles: [ValidRoles.operator] } as User;

  const pilas = { id: 'cat-pilas', name: 'Pilas', pointsReward: 50 };
  const aceite = { id: 'cat-aceite', name: 'Aceite', pointsReward: 30 };

  const makePoint = (overrides: Partial<CollectionPoint> = {}) =>
    ({
      id: 'p1',
      name: 'EcoAcopio San Fernando',
      isActive: true,
      isVerified: true,
      categories: [pilas],
      operator: { id: operator.id },
      openingHours: [1, 2, 3, 4, 5].map((day) => ({
        day,
        opens: '08:00',
        closes: '18:00',
      })),
      ...overrides,
    }) as unknown as CollectionPoint;

  const pointRepository = {
    createQueryBuilder: vi.fn(),
    findBy: vi.fn(),
    findOneBy: vi.fn(),
    findOne: vi.fn(),
    create: vi.fn((data: object) => data),
    save: vi.fn((data: object) => Promise.resolve({ id: 'p1', ...data })),
  };
  const manager = {
    create: vi.fn((_e: unknown, data: object) => data),
    save: vi.fn((data: object) => Promise.resolve({ id: 'd1', ...data })),
  };
  const dropOffRepository = {
    manager: {
      transaction: vi.fn((work: (m: typeof manager) => unknown) =>
        work(manager),
      ),
    },
  };
  const userRepository = { findOneBy: vi.fn() };
  const ecoPointsService = { award: vi.fn() };
  const categoriesService = { findByIds: vi.fn() };
  const usersService = { findOneOrFail: vi.fn() };
  const notificationsService = { notify: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    qb = makeQb();
    pointRepository.createQueryBuilder.mockReturnValue(qb);
    const moduleRef = await Test.createTestingModule({
      providers: [
        CollectionPointsService,
        {
          provide: getRepositoryToken(CollectionPoint),
          useValue: pointRepository,
        },
        { provide: getRepositoryToken(DropOff), useValue: dropOffRepository },
        { provide: getRepositoryToken(User), useValue: userRepository },
        { provide: EcoPointsService, useValue: ecoPointsService },
        { provide: WasteCategoriesService, useValue: categoriesService },
        { provide: UsersService, useValue: usersService },
        { provide: NotificationsService, useValue: notificationsService },
      ],
    }).compile();
    service = moduleRef.get(CollectionPointsService);
  });

  // ---------------------------------------------------------------------------
  describe('isOpenAt (hora de Cali)', () => {
    const point = makePoint();

    it('abierto un lunes a las 10:00', () => {
      expect(service.isOpenAt(point, cali('2026-11-30T10:00:00'))).toBe(true);
    });

    it('cerrado antes de abrir y justo a la hora de cierre', () => {
      expect(service.isOpenAt(point, cali('2026-11-30T07:59:00'))).toBe(false);
      expect(service.isOpenAt(point, cali('2026-11-30T18:00:00'))).toBe(false);
    });

    it('cerrado el domingo (no hay horario)', () => {
      expect(service.isOpenAt(point, cali('2026-11-29T10:00:00'))).toBe(false);
    });

    it('usa la hora de Cali aunque el server esté en UTC', () => {
      // 02:00 UTC del martes = 21:00 del lunes en Cali → cerrado
      expect(service.isOpenAt(point, new Date('2026-12-01T02:00:00Z'))).toBe(
        false,
      );
      // 14:00 UTC = 09:00 en Cali → abierto
      expect(service.isOpenAt(point, new Date('2026-11-30T14:00:00Z'))).toBe(
        true,
      );
    });

    it('soporta horarios que pasan la medianoche', () => {
      const night = makePoint({
        openingHours: [{ day: 5, opens: '20:00', closes: '02:00' }],
      });
      expect(service.isOpenAt(night, cali('2026-12-04T23:00:00'))).toBe(true); // vie
      expect(service.isOpenAt(night, cali('2026-12-05T01:00:00'))).toBe(true); // sáb madrugada
      expect(service.isOpenAt(night, cali('2026-12-05T03:00:00'))).toBe(false);
    });

    it('sin horarios = cerrado', () => {
      expect(
        service.isOpenAt(
          { openingHours: [] } as unknown as CollectionPoint,
          new Date(),
        ),
      ).toBe(false);
    });

    it('localDayAndMinutes calcula día y minutos', () => {
      expect(localDayAndMinutes(cali('2026-11-29T13:45:00'))).toEqual({
        day: 0,
        minutes: 13 * 60 + 45,
      });
    });
  });

  // ---------------------------------------------------------------------------
  describe('findAll', () => {
    it('pagina y aplica filtros', async () => {
      qb.getManyAndCount.mockResolvedValue([[makePoint()], 21]);
      const res = await service.findAll(
        { category: 'pilas', search: ' unicentro ', verified: true },
        { page: 2, limit: 10 },
      );
      expect(res.meta).toEqual({
        total: 21,
        page: 2,
        limit: 10,
        totalPages: 3,
      });
      expect(qb.skip).toHaveBeenCalledWith(10);
      expect(qb.take).toHaveBeenCalledWith(10);
      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('EXISTS'),
        {
          categorySlug: 'pilas',
        },
      );
      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('ILIKE'),
        { search: '%unicentro%' },
      );
      expect(qb.andWhere).toHaveBeenCalledWith('p.isVerified = :verified', {
        verified: true,
      });
      expect(qb.orderBy).toHaveBeenCalledWith('p.isVerified', 'DESC');
    });

    it('sin filtros solo pide activos', async () => {
      qb.getManyAndCount.mockResolvedValue([[], 0]);
      await service.findAll({}, { page: 1, limit: 10 });
      expect(qb.where).toHaveBeenCalledWith('p.isActive = true');
      expect(qb.andWhere).not.toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  describe('findNearby', () => {
    const query = { lat: 3.45, lng: -76.53, radiusKm: 5, limit: 10 };

    it('respeta el orden del SQL y agrega distanceKm e isOpenNow', async () => {
      qb.getRawMany.mockResolvedValue([
        { id: 'verificado-lejos', distance: '3.456' },
        { id: 'no-verificado-cerca', distance: 0.5 },
      ]);
      pointRepository.findBy.mockResolvedValue([
        makePoint({ id: 'no-verificado-cerca', isVerified: false }),
        makePoint({ id: 'verificado-lejos' }),
      ]);
      const res = await service.findNearby({ ...query, category: 'Aceite' });

      expect(res.map((r) => r.point.id)).toEqual([
        'verificado-lejos',
        'no-verificado-cerca',
      ]);
      expect(res[0].distanceKm).toBe(3.46);
      expect(typeof res[0].isOpenNow).toBe('boolean');
      expect(qb.setParameters).toHaveBeenCalledWith({
        lat: 3.45,
        lng: -76.53,
        radiusKm: 5,
      });
      expect(qb.andWhere).toHaveBeenCalledWith(expect.any(String), {
        categorySlug: 'aceite',
      });
      expect(qb.orderBy).toHaveBeenCalledWith('p.isVerified', 'DESC');
      expect(qb.addOrderBy).toHaveBeenCalledWith('distance', 'ASC');
      expect(qb.limit).toHaveBeenCalledWith(10);
    });

    it('sin resultados no hace la segunda consulta', async () => {
      qb.getRawMany.mockResolvedValue([]);
      await expect(service.findNearby(query)).resolves.toEqual([]);
      expect(pointRepository.findBy).not.toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  describe('findOne / create / setVerified / remove', () => {
    it('404 si el punto no existe o está inactivo', async () => {
      pointRepository.findOneBy.mockResolvedValue(null);
      await expect(service.findOne('x')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('create valida categorías y operador', async () => {
      categoriesService.findByIds.mockResolvedValue([pilas]);
      usersService.findOneOrFail.mockResolvedValue(operator);
      const res = await service.create({
        name: 'Nuevo',
        categoryIds: ['cat-pilas'],
        operatorId: 'o1',
      } as never);
      expect(res).toMatchObject({ categories: [pilas], operator });
    });

    it('create sin operador lo deja en null', async () => {
      categoriesService.findByIds.mockResolvedValue([pilas]);
      const res = await service.create({
        name: 'Nuevo',
        categoryIds: ['cat-pilas'],
      } as never);
      expect(res).toMatchObject({ operator: null });
      expect(usersService.findOneOrFail).not.toHaveBeenCalled();
    });

    it('400 si el operador asignado no tiene rol operator', async () => {
      categoriesService.findByIds.mockResolvedValue([pilas]);
      usersService.findOneOrFail.mockResolvedValue({
        ...admin,
        fullName: 'Admin',
      });
      await expect(
        service.create({
          name: 'Nuevo',
          categoryIds: ['cat-pilas'],
          operatorId: 'a1',
        } as never),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('setVerified cambia el sello', async () => {
      pointRepository.findOneBy.mockResolvedValue(
        makePoint({ isVerified: false }),
      );
      const res = await service.setVerified('p1', true);
      expect(res.isVerified).toBe(true);
    });

    it('remove hace soft delete', async () => {
      pointRepository.findOneBy.mockResolvedValue(makePoint());
      await expect(service.remove('p1')).resolves.toMatchObject({
        isActive: false,
      });
      expect(pointRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ isActive: false }),
      );
    });
  });

  // ---------------------------------------------------------------------------
  describe('update (reglas de dueño)', () => {
    beforeEach(() => {
      pointRepository.findOne.mockResolvedValue(makePoint());
      pointRepository.findOneBy.mockImplementation(() =>
        Promise.resolve(makePoint({ name: 'Editado' })),
      );
    });

    it('el operador edita SU punto', async () => {
      const res = await service.update('p1', { name: 'Editado' }, operator);
      expect(res.name).toBe('Editado');
    });

    it('403 si el operador no es dueño del punto', async () => {
      await expect(
        service.update('p1', { name: 'X' }, otherOperator),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('403 si el operador intenta cambiar el operador', async () => {
      await expect(
        service.update('p1', { operatorId: 'o2' }, operator),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('el admin edita cualquiera, categorías y operador', async () => {
      categoriesService.findByIds.mockResolvedValue([pilas, aceite]);
      usersService.findOneOrFail.mockResolvedValue(otherOperator);
      await service.update(
        'p1',
        { categoryIds: ['cat-pilas', 'cat-aceite'], operatorId: 'o2' },
        admin,
      );
      expect(pointRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          categories: [pilas, aceite],
          operator: otherOperator,
        }),
      );
    });

    it('404 si el punto no existe', async () => {
      pointRepository.findOne.mockResolvedValue(null);
      await expect(
        service.update('p1', { name: 'X' }, admin),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // ---------------------------------------------------------------------------
  describe('registerDropOff', () => {
    const camila = { id: 'c1', email: 'camila@ecopunto.co' } as User;
    const dto = {
      pointId: 'p1',
      userEmail: ' Camila@Ecopunto.co ',
      categoryId: 'cat-pilas',
      quantity: 3,
    };

    beforeEach(() => {
      pointRepository.findOne.mockResolvedValue(makePoint());
      categoriesService.findByIds.mockResolvedValue([pilas]);
      userRepository.findOneBy.mockResolvedValue(camila);
    });

    it('guarda la entrega, da EcoPuntos y notifica en la misma transacción', async () => {
      const res = await service.registerDropOff(dto, operator);

      expect(res).toMatchObject({ quantity: 3, pointsAwarded: 50 });
      expect(userRepository.findOneBy).toHaveBeenCalledWith({
        email: 'camila@ecopunto.co',
        isActive: true,
      });
      expect(ecoPointsService.award).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'c1',
          amount: 50,
          type: EcoPointTransactionType.DROP_OFF,
          referenceId: 'd1',
        }),
        manager,
      );
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'c1', referenceId: 'd1' }),
        manager,
      );
    });

    it('el admin registra en cualquier punto', async () => {
      pointRepository.findOne.mockResolvedValue(makePoint({ operator: null }));
      await expect(service.registerDropOff(dto, admin)).resolves.toBeDefined();
    });

    it('403 si el operador no opera ese punto', async () => {
      await expect(
        service.registerDropOff(dto, otherOperator),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('400 si el punto no recibe esa categoría', async () => {
      categoriesService.findByIds.mockResolvedValue([aceite]);
      await expect(
        service.registerDropOff(dto, operator),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('404 si el correo no es de un usuario activo', async () => {
      userRepository.findOneBy.mockResolvedValue(null);
      await expect(
        service.registerDropOff(dto, operator),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(ecoPointsService.award).not.toHaveBeenCalled();
    });

    it('categoría de 0 puntos: guarda sin mover el libro contable', async () => {
      categoriesService.findByIds.mockResolvedValue([
        { ...pilas, pointsReward: 0 },
      ]);
      await service.registerDropOff(dto, operator);
      expect(ecoPointsService.award).not.toHaveBeenCalled();
      expect(manager.save).toHaveBeenCalled();
    });
  });
});
