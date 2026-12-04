import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PaginationInput } from '../common/dto/pagination.dto.js';
import { User } from '../users/entities/user.entity.js';
import { EcoPointsService } from './eco-points.service.js';
import { EcoPointTransaction } from './entities/eco-point-transaction.entity.js';
import { EcoPointTransactionType } from './enums/rewards.enums.js';

// pruebas del libro contable de ecopuntos
describe('EcoPointsService', () => {
  let service: EcoPointsService;

  // entitymanager falso: findOne devuelve el usuario con su saldo
  const manager = {
    findOne: vi.fn(),
    update: vi.fn(),
    create: vi.fn((_entity: unknown, data: object) => data),
    save: vi.fn((data: object) => Promise.resolve({ id: 'tx-1', ...data })),
    transaction: vi.fn(),
  };
  const txRepository = {
    findAndCount: vi.fn(),
    manager,
  };

  // movimiento de ejemplo
  const input = {
    userId: 'u1',
    amount: 50,
    type: EcoPointTransactionType.PICKUP,
    description: 'Recolección a domicilio · Pilas',
    referenceId: 'p1',
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    manager.transaction.mockImplementation((work: (m: unknown) => unknown) =>
      work(manager),
    );
    const moduleRef = await Test.createTestingModule({
      providers: [
        EcoPointsService,
        {
          provide: getRepositoryToken(EcoPointTransaction),
          useValue: txRepository,
        },
      ],
    }).compile();
    service = moduleRef.get(EcoPointsService);
  });

  describe('award', () => {
    it('suma puntos, actualiza el saldo y registra la transacción', async () => {
      manager.findOne.mockResolvedValue({ id: 'u1', ecoPoints: 100 });

      const tx = await service.award(input);

      expect(manager.transaction).toHaveBeenCalled();
      expect(manager.findOne).toHaveBeenCalledWith(User, {
        where: { id: 'u1' },
        lock: { mode: 'pessimistic_write' },
      });
      expect(manager.update).toHaveBeenCalledWith(
        User,
        { id: 'u1' },
        { ecoPoints: 150 },
      );
      expect(tx).toMatchObject({
        amount: 50,
        type: EcoPointTransactionType.PICKUP,
        referenceId: 'p1',
      });
    });

    it('usa el EntityManager de quien llama (no abre otra transacción)', async () => {
      manager.findOne.mockResolvedValue({ id: 'u1', ecoPoints: 0 });
      await service.award(
        { ...input, referenceId: undefined },
        manager as never,
      );
      expect(manager.transaction).not.toHaveBeenCalled();
      expect(manager.create).toHaveBeenCalledWith(
        EcoPointTransaction,
        expect.objectContaining({ referenceId: null }),
      );
    });

    it.each([0, -10, 2.5])(
      'rechaza cantidades no válidas (%s)',
      async (amount) => {
        await expect(
          service.award({ ...input, amount }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('404 si el usuario no existe', async () => {
      manager.findOne.mockResolvedValue(null);
      await expect(service.award(input)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('spend', () => {
    it('descuenta puntos y guarda el movimiento en negativo', async () => {
      manager.findOne.mockResolvedValue({ id: 'u1', ecoPoints: 600 });
      const tx = await service.spend({
        ...input,
        amount: 500,
        type: EcoPointTransactionType.REDEMPTION,
      });
      expect(manager.update).toHaveBeenCalledWith(
        User,
        { id: 'u1' },
        { ecoPoints: 100 },
      );
      expect(tx.amount).toBe(-500);
    });

    it('permite gastar exactamente todo el saldo', async () => {
      manager.findOne.mockResolvedValue({ id: 'u1', ecoPoints: 500 });
      await service.spend({ ...input, amount: 500 });
      expect(manager.update).toHaveBeenCalledWith(
        User,
        { id: 'u1' },
        { ecoPoints: 0 },
      );
    });

    it('400 si el saldo no alcanza y no toca nada', async () => {
      manager.findOne.mockResolvedValue({ id: 'u1', ecoPoints: 100 });
      await expect(
        service.spend({ ...input, amount: 500 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(manager.update).not.toHaveBeenCalled();
      expect(manager.save).not.toHaveBeenCalled();
    });
  });

  describe('findTransactions', () => {
    it('pagina y ordena del más reciente al más viejo', async () => {
      txRepository.findAndCount.mockResolvedValue([[{ id: 'tx-1' }], 11]);
      const res = await service.findTransactions(
        { id: 'u1' } as User,
        {
          page: 2,
          limit: 5,
        } as never,
      );
      expect(txRepository.findAndCount).toHaveBeenCalledWith({
        where: { user: { id: 'u1' } },
        order: { createdAt: 'DESC' },
        skip: 5,
        take: 5,
      });
      expect(res.meta).toEqual({ total: 11, page: 2, limit: 5, totalPages: 3 });
    });

    it('usa página 1 y límite 10 por defecto', async () => {
      txRepository.findAndCount.mockResolvedValue([[], 0]);
      const res = await service.findTransactions(
        { id: 'u1' } as User,
        new PaginationInput(),
      );
      expect(res.meta).toEqual({ total: 0, page: 1, limit: 10, totalPages: 1 });
    });
  });

  describe('getLevel', () => {
    it.each([
      [0, 'Semilla', 'Brote', 300],
      [299, 'Semilla', 'Brote', 1],
      [300, 'Brote', 'Guardián verde', 700],
      [1250, 'Guardián verde', 'Héroe del planeta', 250],
      [2000, 'Héroe del planeta', null, 0],
    ])('%i puntos -> %s', (points, name, next, pointsToNext) => {
      expect(service.getLevel(points)).toEqual({ name, next, pointsToNext });
    });
  });
});
