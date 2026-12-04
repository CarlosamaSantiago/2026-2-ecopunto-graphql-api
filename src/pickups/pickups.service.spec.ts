import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { AddressesService } from '../addresses/addresses.service.js';
import { NotificationType } from '../notifications/enums/notification-type.enum.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { EcoPointsService } from '../rewards/eco-points.service.js';
import { EcoPointTransactionType } from '../rewards/enums/rewards.enums.js';
import { User } from '../users/entities/user.entity.js';
import { ValidRoles } from '../users/enums/valid-roles.enum.js';
import { UsersService } from '../users/users.service.js';
import { WasteCategoriesService } from '../waste-categories/waste-categories.service.js';
import { Pickup } from './entities/pickup.entity.js';
import {
  PickupQuantity,
  PickupStatus,
  TimeSlot,
} from './enums/pickup.enums.js';
import { addDays, PickupsService, todayInCali } from './pickups.service.js';

// cada dependencia se reemplaza por un objeto con vi.fn()
describe('PickupsService', () => {
  let service: PickupsService;

  const citizen = { id: 'c1', roles: [ValidRoles.citizen] } as User;
  const otherCitizen = { id: 'c2', roles: [ValidRoles.citizen] } as User;
  const operator = { id: 'o1', roles: [ValidRoles.operator] } as User;
  const admin = { id: 'a1', roles: [ValidRoles.admin] } as User;

  const pilas = { id: 'cat-pilas', name: 'Pilas', pointsReward: 50 };
  const aceite = { id: 'cat-aceite', name: 'Aceite', pointsReward: 30 };

  const makePickup = (overrides: Partial<Pickup> = {}) =>
    ({
      id: 'p1',
      user: { id: citizen.id },
      operator: { id: operator.id },
      scheduledDate: '2026-12-01',
      timeSlot: TimeSlot.MORNING_LATE,
      status: PickupStatus.SCHEDULED,
      pointsAwarded: 0,
      items: [
        { category: pilas, quantity: PickupQuantity.ONE_BAG },
        { category: aceite, quantity: PickupQuantity.ONE_BAG },
      ],
      statusHistory: [],
      ...overrides,
    }) as unknown as Pickup;

  const pickupRepository = {
    findOne: vi.fn(),
    findAndCount: vi.fn(),
    delete: vi.fn(),
  };
  const manager = {
    create: vi.fn((_e: unknown, data: object) => data),
    save: vi.fn((data: object) => Promise.resolve({ id: 'p1', ...data })),
    update: vi.fn(),
  };
  const dataSource = {
    transaction: vi.fn((work: (m: typeof manager) => unknown) => work(manager)),
  };
  const addressesService = { findOneOwned: vi.fn() };
  const categoriesService = { findByIds: vi.fn() };
  const usersService = { findOneOrFail: vi.fn() };
  const ecoPointsService = { award: vi.fn() };
  const notificationsService = { notify: vi.fn() };

  const today = todayInCali();

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        PickupsService,
        { provide: getRepositoryToken(Pickup), useValue: pickupRepository },
        { provide: getDataSourceToken(), useValue: dataSource },
        { provide: AddressesService, useValue: addressesService },
        { provide: WasteCategoriesService, useValue: categoriesService },
        { provide: UsersService, useValue: usersService },
        { provide: EcoPointsService, useValue: ecoPointsService },
        { provide: NotificationsService, useValue: notificationsService },
      ],
    }).compile();

    service = moduleRef.get(PickupsService);
  });

  it('se crea', () => {
    expect(service).toBeDefined();
  });

  describe('canTransition', () => {
    it('permite SCHEDULED -> ON_THE_WAY', () => {
      expect(
        service.canTransition(PickupStatus.SCHEDULED, PickupStatus.ON_THE_WAY),
      ).toBe(true);
    });

    it('NO permite DELIVERED -> SCHEDULED', () => {
      expect(
        service.canTransition(PickupStatus.DELIVERED, PickupStatus.SCHEDULED),
      ).toBe(false);
    });

    it('NO permite cancelar algo ya recogido', () => {
      expect(
        service.canTransition(PickupStatus.PICKED_UP, PickupStatus.CANCELLED),
      ).toBe(false);
    });
  });

  describe('utilidades de fecha', () => {
    it('todayInCali usa la hora de Cali (UTC-5), no UTC', () => {
      // 2 a.m. UTC del 28 = 9 p.m. del 27 en cali
      expect(todayInCali(new Date('2026-11-28T02:00:00Z'))).toBe('2026-11-27');
    });

    it('addDays cruza meses y años', () => {
      expect(addDays('2026-12-25', 14)).toBe('2027-01-08');
    });
  });

  describe('create', () => {
    const dto = {
      items: [
        { categoryId: pilas.id, quantity: PickupQuantity.ONE_BAG },
        { categoryId: aceite.id, quantity: PickupQuantity.TWO_THREE_BAGS },
      ],
      scheduledDate: addDays(today, 2),
      timeSlot: TimeSlot.MORNING_LATE,
      addressId: 'addr-1',
      notes: 'Portería',
    };

    beforeEach(() => {
      addressesService.findOneOwned.mockResolvedValue({
        id: 'addr-1',
        line: 'Cl. 13 # 66-40',
      });
      categoriesService.findByIds.mockResolvedValue([pilas, aceite]);
      pickupRepository.findOne.mockResolvedValue(makePickup());
    });

    it('agenda: copia la dirección, crea items, log inicial y notificación', async () => {
      const result = await service.create(dto, citizen);

      expect(addressesService.findOneOwned).toHaveBeenCalledWith(
        'addr-1',
        citizen,
      );
      expect(categoriesService.findByIds).toHaveBeenCalledWith([
        pilas.id,
        aceite.id,
      ]);
      const created = manager.create.mock.calls[0][1] as Record<string, any>;
      expect(created).toMatchObject({
        user: { id: 'c1' },
        addressLine: 'Cl. 13 # 66-40',
        status: PickupStatus.SCHEDULED,
        notes: 'Portería',
      });
      expect(created.items).toEqual([
        { category: pilas, quantity: PickupQuantity.ONE_BAG },
        { category: aceite, quantity: PickupQuantity.TWO_THREE_BAGS },
      ]);
      expect(created.statusHistory[0].status).toBe(PickupStatus.SCHEDULED);
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'c1',
          type: NotificationType.PICKUP_STATUS,
          title: 'Recolección agendada',
        }),
        manager,
      );
      expect(result.id).toBe('p1');
    });

    it('sin notas guarda null', async () => {
      await service.create({ ...dto, notes: undefined }, citizen);
      expect(manager.create.mock.calls[0][1]).toMatchObject({ notes: null });
    });

    it('permite agendar para hoy y para el día 14', async () => {
      await service.create({ ...dto, scheduledDate: today }, citizen);
      await service.create(
        { ...dto, scheduledDate: addDays(today, 14) },
        citizen,
      );
      expect(dataSource.transaction).toHaveBeenCalledTimes(2);
    });

    it('400 si la fecha está en el pasado', async () => {
      await expect(
        service.create({ ...dto, scheduledDate: addDays(today, -1) }, citizen),
      ).rejects.toThrow('La fecha no puede estar en el pasado');
    });

    it('400 si la fecha supera los 14 días', async () => {
      await expect(
        service.create({ ...dto, scheduledDate: addDays(today, 15) }, citizen),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(addressesService.findOneOwned).not.toHaveBeenCalled();
    });

    it('400 si se repite una categoría', async () => {
      await expect(
        service.create(
          { ...dto, items: [dto.items[0], dto.items[0]] },
          citizen,
        ),
      ).rejects.toThrow(/No repitas una categoría/);
    });

    it('propaga el 404 si la dirección no es mía', async () => {
      addressesService.findOneOwned.mockRejectedValue(new NotFoundException());
      await expect(service.create(dto, citizen)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });
  });

  describe('findAll', () => {
    beforeEach(() => {
      pickupRepository.findAndCount.mockResolvedValue([[makePickup()], 1]);
    });

    const whereOf = () => pickupRepository.findAndCount.mock.calls[0][0].where;

    it('citizen: solo las suyas', async () => {
      const res = await service.findAll({}, { page: 1, limit: 10 }, citizen);
      expect(whereOf()).toEqual({ user: { id: 'c1' } });
      expect(res.meta.total).toBe(1);
    });

    it('operator: asignadas o propias, con filtro de estado', async () => {
      await service.findAll(
        { status: PickupStatus.ON_THE_WAY },
        { page: 1, limit: 10 },
        operator,
      );
      expect(whereOf()).toEqual([
        { status: PickupStatus.ON_THE_WAY, operator: { id: 'o1' } },
        { status: PickupStatus.ON_THE_WAY, user: { id: 'o1' } },
      ]);
    });

    it('admin: todas, con paginación', async () => {
      await service.findAll({}, { page: 3, limit: 5 }, admin);
      const options = pickupRepository.findAndCount.mock.calls[0][0];
      expect(options.where).toEqual({});
      expect(options.skip).toBe(10);
      expect(options.take).toBe(5);
      // trae al ciudadano para que admin y operador sepan de quien es
      expect(options.relations).toEqual({ operator: true, user: true });
    });
  });

  describe('findOne', () => {
    beforeEach(() => pickupRepository.findOne.mockResolvedValue(makePickup()));

    it('el dueño la ve, con el historial ordenado', async () => {
      await expect(service.findOne('p1', citizen)).resolves.toBeDefined();
      expect(pickupRepository.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          order: { statusHistory: { createdAt: 'ASC' } },
        }),
      );
    });

    it('el operador asignado y el admin la ven', async () => {
      await expect(service.findOne('p1', operator)).resolves.toBeDefined();
      await expect(service.findOne('p1', admin)).resolves.toBeDefined();
    });

    it('otro ciudadano recibe 404', async () => {
      await expect(service.findOne('p1', otherCitizen)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('sin operador asignado, un operador cualquiera recibe 404', async () => {
      pickupRepository.findOne.mockResolvedValue(
        makePickup({ operator: null }),
      );
      await expect(service.findOne('p1', operator)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('404 si no existe', async () => {
      pickupRepository.findOne.mockResolvedValue(null);
      await expect(service.findOne('p9', admin)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('update (reagendar)', () => {
    beforeEach(() => pickupRepository.findOne.mockResolvedValue(makePickup()));

    it('cambia fecha, franja y notas, y notifica', async () => {
      const newDate = addDays(today, 3);
      await service.update(
        'p1',
        {
          scheduledDate: newDate,
          timeSlot: TimeSlot.AFTERNOON_EARLY,
          notes: 'Timbre 2',
        },
        citizen,
      );
      expect(manager.update).toHaveBeenCalledWith(
        Pickup,
        { id: 'p1' },
        {
          scheduledDate: newDate,
          timeSlot: TimeSlot.AFTERNOON_EARLY,
          notes: 'Timbre 2',
        },
      );
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Recolección reagendada' }),
        manager,
      );
    });

    it('solo la franja', async () => {
      await service.update(
        'p1',
        { timeSlot: TimeSlot.AFTERNOON_LATE },
        citizen,
      );
      expect(manager.update).toHaveBeenCalledWith(
        Pickup,
        { id: 'p1' },
        { timeSlot: TimeSlot.AFTERNOON_LATE },
      );
    });

    it('400 si no envía cambios', async () => {
      await expect(service.update('p1', {}, citizen)).rejects.toThrow(
        'No enviaste ningún cambio',
      );
    });

    it('400 si la nueva fecha no es válida', async () => {
      await expect(
        service.update('p1', { scheduledDate: addDays(today, 30) }, citizen),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('400 si ya no está SCHEDULED', async () => {
      pickupRepository.findOne.mockResolvedValue(
        makePickup({ status: PickupStatus.ON_THE_WAY }),
      );
      await expect(
        service.update('p1', { timeSlot: TimeSlot.MORNING_EARLY }, citizen),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('el admin modifica la de cualquiera y el ciudadano recibe aviso', async () => {
      await service.update('p1', { timeSlot: TimeSlot.MORNING_EARLY }, admin);
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'c1',
          title: 'El administrador modificó tu recolección',
        }),
        manager,
      );
    });

    it('404 si no es el dueño', async () => {
      await expect(
        service.update(
          'p1',
          { timeSlot: TimeSlot.MORNING_EARLY },
          otherCitizen,
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('remove', () => {
    beforeEach(() => pickupRepository.findOne.mockResolvedValue(makePickup()));

    it('el dueño elimina la suya si está agendada y recibe la eliminada', async () => {
      const removed = await service.remove('p1', citizen);
      expect(pickupRepository.delete).toHaveBeenCalledWith({ id: 'p1' });
      expect(removed.id).toBe('p1');
    });

    it('el dueño también puede eliminar una cancelada', async () => {
      pickupRepository.findOne.mockResolvedValue(
        makePickup({ status: PickupStatus.CANCELLED }),
      );
      await service.remove('p1', citizen);
      expect(pickupRepository.delete).toHaveBeenCalled();
    });

    it('400 si el dueño intenta eliminar una que ya salió', async () => {
      pickupRepository.findOne.mockResolvedValue(
        makePickup({ status: PickupStatus.ON_THE_WAY }),
      );
      await expect(service.remove('p1', citizen)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(pickupRepository.delete).not.toHaveBeenCalled();
    });

    it('el admin elimina la de cualquiera en cualquier estado', async () => {
      pickupRepository.findOne.mockResolvedValue(
        makePickup({ status: PickupStatus.DELIVERED }),
      );
      await service.remove('p1', admin);
      expect(pickupRepository.delete).toHaveBeenCalledWith({ id: 'p1' });
    });

    it('404 si es de otro ciudadano', async () => {
      await expect(service.remove('p1', otherCitizen)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('updateStatus (máquina de estados)', () => {
    it('operador asignado: SCHEDULED -> ON_THE_WAY', async () => {
      pickupRepository.findOne.mockResolvedValue(makePickup());
      await service.updateStatus(
        'p1',
        { status: PickupStatus.ON_THE_WAY, note: 'Saliendo' },
        operator,
      );
      expect(manager.update).toHaveBeenCalledWith(
        Pickup,
        { id: 'p1' },
        { status: PickupStatus.ON_THE_WAY },
      );
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Tu reciclador va en camino',
          type: NotificationType.PICKUP_STATUS,
        }),
        manager,
      );
      expect(ecoPointsService.award).not.toHaveBeenCalled();
    });

    it('ON_THE_WAY -> PICKED_UP sin nota guarda note null', async () => {
      pickupRepository.findOne.mockResolvedValue(
        makePickup({ status: PickupStatus.ON_THE_WAY }),
      );
      await service.updateStatus(
        'p1',
        { status: PickupStatus.PICKED_UP },
        operator,
      );
      expect(manager.create).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ note: null }),
      );
    });

    it('PICKED_UP -> DELIVERED da los EcoPuntos (suma de categorías) en la misma transacción', async () => {
      pickupRepository.findOne.mockResolvedValue(
        makePickup({ status: PickupStatus.PICKED_UP }),
      );
      await service.updateStatus(
        'p1',
        { status: PickupStatus.DELIVERED },
        operator,
      );
      expect(ecoPointsService.award).toHaveBeenCalledWith(
        {
          userId: 'c1',
          amount: 80,
          type: EcoPointTransactionType.PICKUP,
          description: 'Recolección a domicilio · Pilas, Aceite',
          referenceId: 'p1',
        },
        manager,
      );
      expect(manager.update).toHaveBeenCalledWith(
        Pickup,
        { id: 'p1' },
        { status: PickupStatus.DELIVERED, pointsAwarded: 80 },
      );
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          type: NotificationType.POINTS,
          body: expect.stringContaining('+80 EcoPuntos'),
        }),
        manager,
      );
    });

    it('DELIVERED con categorías de 0 puntos no llama award', async () => {
      pickupRepository.findOne.mockResolvedValue(
        makePickup({
          status: PickupStatus.PICKED_UP,
          items: [
            {
              category: { ...pilas, pointsReward: 0 },
              quantity: PickupQuantity.ONE_BAG,
            },
          ] as never,
        }),
      );
      await service.updateStatus(
        'p1',
        { status: PickupStatus.DELIVERED },
        admin,
      );
      expect(ecoPointsService.award).not.toHaveBeenCalled();
    });

    it('400 si la transición no es válida (SCHEDULED -> DELIVERED)', async () => {
      pickupRepository.findOne.mockResolvedValue(makePickup());
      await expect(
        service.updateStatus('p1', { status: PickupStatus.DELIVERED }, admin),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(ecoPointsService.award).not.toHaveBeenCalled();
    });

    it('403 si el operador no está asignado', async () => {
      pickupRepository.findOne.mockResolvedValue(
        makePickup({ operator: { id: 'otro' } as User }),
      );
      await expect(
        service.updateStatus(
          'p1',
          { status: PickupStatus.ON_THE_WAY },
          operator,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('el admin puede moverla aunque no tenga operador', async () => {
      pickupRepository.findOne.mockResolvedValue(
        makePickup({ operator: null }),
      );
      await expect(
        service.updateStatus('p1', { status: PickupStatus.ON_THE_WAY }, admin),
      ).resolves.toBeDefined();
    });
  });

  describe('assignOperator', () => {
    beforeEach(() => pickupRepository.findOne.mockResolvedValue(makePickup()));

    it('asigna un operador activo y notifica al ciudadano', async () => {
      usersService.findOneOrFail.mockResolvedValue({
        id: 'o1',
        fullName: 'Operador San Fernando',
        roles: [ValidRoles.operator],
        isActive: true,
      });
      await service.assignOperator('p1', 'o1');
      expect(manager.update).toHaveBeenCalledWith(
        Pickup,
        { id: 'p1' },
        { operator: { id: 'o1' } },
      );
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Ya tienes reciclador asignado' }),
        manager,
      );
    });

    it('400 si el usuario no es operator', async () => {
      usersService.findOneOrFail.mockResolvedValue({
        id: 'c2',
        roles: [ValidRoles.citizen],
        isActive: true,
      });
      await expect(service.assignOperator('p1', 'c2')).rejects.toThrow(
        'El usuario no tiene rol operator',
      );
    });

    it('400 si el operador está inactivo', async () => {
      usersService.findOneOrFail.mockResolvedValue({
        id: 'o1',
        roles: [ValidRoles.operator],
        isActive: false,
      });
      await expect(service.assignOperator('p1', 'o1')).rejects.toThrow(
        'El operador está inactivo',
      );
    });

    it.each([PickupStatus.DELIVERED, PickupStatus.CANCELLED])(
      '400 si la recolección está %s',
      async (status) => {
        pickupRepository.findOne.mockResolvedValue(makePickup({ status }));
        await expect(service.assignOperator('p1', 'o1')).rejects.toBeInstanceOf(
          BadRequestException,
        );
        expect(usersService.findOneOrFail).not.toHaveBeenCalled();
      },
    );
  });
});
