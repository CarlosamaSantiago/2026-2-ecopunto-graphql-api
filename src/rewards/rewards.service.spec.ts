import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { DropOff } from '../collection-points/entities/drop-off.entity.js';
import { NotificationType } from '../notifications/enums/notification-type.enum.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { Pickup } from '../pickups/entities/pickup.entity.js';
import { PickupQuantity, PickupStatus } from '../pickups/enums/pickup.enums.js';
import { User } from '../users/entities/user.entity.js';
import { EcoPointsService } from './eco-points.service.js';
import { Redemption } from './entities/redemption.entity.js';
import { Reward } from './entities/reward.entity.js';
import { EcoPointTransactionType } from './enums/rewards.enums.js';
import { generateRedemptionCode, RewardsService } from './rewards.service.js';

describe('RewardsService', () => {
  let service: RewardsService;
  // objetos planos (no instancias) para poder hacer spread sin perder tipos
  const baseUser = { id: 'u1', ecoPoints: 0 };
  const user = baseUser as User;

  const reward = {
    id: 'r1',
    title: '10% en supermercado',
    cost: 500,
    stock: 3 as number | null,
    isActive: true,
  };

  const rewardRepository = {
    find: vi.fn(),
    create: vi.fn((d: object) => d),
    save: vi.fn((d: object) => Promise.resolve({ id: 'r1', ...d })),
    preload: vi.fn(),
    findOneBy: vi.fn(),
  };
  const redemptionRepository = { find: vi.fn(), count: vi.fn() };

  const manager = {
    findOne: vi.fn(),
    create: vi.fn((_e: unknown, d: object) => d),
    save: vi.fn((d: object) => Promise.resolve({ id: 'red-1', ...d })),
    update: vi.fn(),
    exists: vi.fn(),
  };
  const repos = {
    user: { findOne: vi.fn() },
    pickup: { find: vi.fn() },
    dropOff: { find: vi.fn() },
  };
  const dataSource = {
    transaction: vi.fn((work: (m: typeof manager) => unknown) => work(manager)),
    getRepository: vi.fn((entity: unknown) =>
      entity === User
        ? repos.user
        : entity === Pickup
          ? repos.pickup
          : repos.dropOff,
    ),
  };
  const ecoPointsService = {
    spend: vi.fn(),
    getLevel: vi.fn((points: number) => ({ name: `nivel-${points}` })),
  };
  const notificationsService = { notify: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        RewardsService,
        { provide: getRepositoryToken(Reward), useValue: rewardRepository },
        {
          provide: getRepositoryToken(Redemption),
          useValue: redemptionRepository,
        },
        { provide: getDataSourceToken(), useValue: dataSource },
        { provide: EcoPointsService, useValue: ecoPointsService },
        { provide: NotificationsService, useValue: notificationsService },
      ],
    }).compile();
    service = moduleRef.get(RewardsService);
  });

  it('generateRedemptionCode tiene el formato ECO-XXXX-XXXX sin caracteres confusos', () => {
    for (let i = 0; i < 50; i++) {
      expect(generateRedemptionCode()).toMatch(
        /^ECO-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/,
      );
    }
  });

  describe('catálogo y CRUD admin', () => {
    it('findAll: solo activos, del más barato al más caro', async () => {
      rewardRepository.find.mockResolvedValue([reward]);
      await expect(service.findAll()).resolves.toEqual([reward]);
      expect(rewardRepository.find).toHaveBeenCalledWith({
        where: { isActive: true },
        order: { cost: 'ASC' },
      });
    });

    it('create guarda el cupón', async () => {
      const created = await service.create({ title: 'Café', cost: 800 });
      expect(created).toMatchObject({ id: 'r1', title: 'Café' });
    });

    it('update modifica un cupón existente', async () => {
      rewardRepository.preload.mockResolvedValue({ ...reward, cost: 600 });
      const updated = await service.update('r1', { cost: 600 });
      expect(rewardRepository.preload).toHaveBeenCalledWith({
        id: 'r1',
        cost: 600,
      });
      expect(updated.cost).toBe(600);
    });

    it('update 404 si no existe', async () => {
      rewardRepository.preload.mockResolvedValue(undefined);
      await expect(service.update('r9', { cost: 1 })).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('remove hace soft delete (isActive = false)', async () => {
      rewardRepository.findOneBy.mockResolvedValue({ ...reward });
      await service.remove('r1');
      expect(rewardRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'r1', isActive: false }),
      );
    });

    it('remove 404 si no existe', async () => {
      rewardRepository.findOneBy.mockResolvedValue(null);
      await expect(service.remove('r9')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('redeem', () => {
    beforeEach(() => {
      manager.findOne.mockResolvedValue({ ...reward });
      manager.exists.mockResolvedValue(false);
    });

    it('canjea: crea el canje, gasta puntos, descuenta stock y notifica', async () => {
      const redemption = await service.redeem('r1', user);

      expect(manager.findOne).toHaveBeenCalledWith(Reward, {
        where: { id: 'r1' },
        lock: { mode: 'pessimistic_write' },
      });
      expect(redemption).toMatchObject({ id: 'red-1', cost: 500 });
      expect(redemption.code).toMatch(/^ECO-/);
      expect(ecoPointsService.spend).toHaveBeenCalledWith(
        {
          userId: 'u1',
          amount: 500,
          type: EcoPointTransactionType.REDEMPTION,
          description: 'Canje · 10% en supermercado',
          referenceId: 'red-1',
        },
        manager,
      );
      expect(manager.update).toHaveBeenCalledWith(
        Reward,
        { id: 'r1' },
        { stock: 2 },
      );
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          type: NotificationType.REWARD,
          userId: 'u1',
        }),
        manager,
      );
    });

    it('stock ilimitado (null): no toca el stock', async () => {
      manager.findOne.mockResolvedValue({ ...reward, stock: null });
      await service.redeem('r1', user);
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('400 si está agotado', async () => {
      manager.findOne.mockResolvedValue({ ...reward, stock: 0 });
      await expect(service.redeem('r1', user)).rejects.toThrow(
        'Este cupón está agotado',
      );
      expect(ecoPointsService.spend).not.toHaveBeenCalled();
    });

    it('400 si no alcanza el saldo (spend lanza) y no descuenta stock', async () => {
      ecoPointsService.spend.mockRejectedValueOnce(
        new BadRequestException('EcoPuntos insuficientes'),
      );
      await expect(service.redeem('r1', user)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(manager.update).not.toHaveBeenCalled();
      expect(notificationsService.notify).not.toHaveBeenCalled();
    });

    it('404 si no existe o está inactivo', async () => {
      manager.findOne.mockResolvedValue(null);
      await expect(service.redeem('r9', user)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      manager.findOne.mockResolvedValue({ ...reward, isActive: false });
      await expect(service.redeem('r1', user)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('reintenta si el código ya existe', async () => {
      manager.exists.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
      await service.redeem('r1', user);
      expect(manager.exists).toHaveBeenCalledTimes(2);
    });

    it('409 si no logra generar un código único', async () => {
      manager.exists.mockResolvedValue(true);
      await expect(service.redeem('r1', user)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });

  it('findMyRedemptions: las mías, más recientes primero', async () => {
    redemptionRepository.find.mockResolvedValue([]);
    await service.findMyRedemptions(user);
    expect(redemptionRepository.find).toHaveBeenCalledWith({
      where: { user: { id: 'u1' } },
      order: { createdAt: 'DESC' },
    });
  });

  describe('getSummary', () => {
    const cat = (slug: string) => ({ slug });

    it('suma impacto de recolecciones entregadas y drop-offs', async () => {
      repos.user.findOne.mockResolvedValue({ id: 'u1', ecoPoints: 1250 });
      repos.pickup.find.mockResolvedValue([
        {
          items: [
            { category: cat('pilas'), quantity: PickupQuantity.ONE_BAG }, // 20 pilas
            {
              category: cat('aceite'),
              quantity: PickupQuantity.TWO_THREE_BAGS,
            }, // 2.5 L
          ],
        },
        {
          items: [
            {
              category: cat('electronicos'),
              quantity: PickupQuantity.MORE_THAN_THREE,
            }, // 8
            { category: cat('otra'), quantity: 'RARO' }, // categoria nueva: no suma a las 3
          ],
        },
      ]);
      repos.dropOff.find.mockResolvedValue([
        { category: cat('pilas'), quantity: 5, point: { id: 'pt1' } },
        { category: cat('aceite'), quantity: '1.5', point: { id: 'pt1' } },
        { category: cat('electronicos'), quantity: 1, point: { id: 'pt2' } },
      ]);
      redemptionRepository.count.mockResolvedValue(2);

      const summary = await service.getSummary(user);

      expect(repos.pickup.find).toHaveBeenCalledWith({
        where: { user: { id: 'u1' }, status: PickupStatus.DELIVERED },
      });
      expect(summary).toEqual({
        ecoPoints: 1250,
        level: { name: 'nivel-1250' },
        impact: {
          batteries: 25,
          oilLiters: 4,
          electronics: 9,
          waterProtectedLiters: 160_000,
        },
        stats: { pickups: 2, pointsVisited: 2, coupons: 2 },
      });
    });

    it('usuario nuevo: todo en cero', async () => {
      repos.user.findOne.mockResolvedValue(null);
      repos.pickup.find.mockResolvedValue([]);
      repos.dropOff.find.mockResolvedValue([]);
      redemptionRepository.count.mockResolvedValue(0);

      const summary = await service.getSummary({
        ...baseUser,
        ecoPoints: 7,
      } as User);
      expect(summary.ecoPoints).toBe(7);
      expect(summary.impact).toEqual({
        batteries: 0,
        oilLiters: 0,
        electronics: 0,
        waterProtectedLiters: 0,
      });
      expect(summary.stats).toEqual({
        pickups: 0,
        pointsVisited: 0,
        coupons: 0,
      });
    });
  });

  // el resumen tambien consulta las entregas en punto
  it('getRepository se pide para DropOff', async () => {
    repos.user.findOne.mockResolvedValue(null);
    repos.pickup.find.mockResolvedValue([]);
    repos.dropOff.find.mockResolvedValue([]);
    await service.getSummary(user);
    expect(dataSource.getRepository).toHaveBeenCalledWith(DropOff);
  });
});
