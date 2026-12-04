import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity.js';
import { Notification } from './entities/notification.entity.js';
import { NotificationType } from './enums/notification-type.enum.js';
import { NotificationsService } from './notifications.service.js';

describe('NotificationsService', () => {
  let service: NotificationsService;
  const user = { id: 'u1' } as User;

  const repo = {
    create: vi.fn((data: object) => data),
    save: vi.fn((data: object) => Promise.resolve({ id: 'n1', ...data })),
    find: vi.fn(),
    findOne: vi.fn(),
    count: vi.fn(),
    update: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: getRepositoryToken(Notification), useValue: repo },
      ],
    }).compile();
    service = moduleRef.get(NotificationsService);
  });

  describe('notify', () => {
    const input = {
      userId: 'u1',
      type: NotificationType.PICKUP_STATUS,
      title: 'Tu reciclador va en camino',
      body: 'Llegará entre 10:00 y 12:00',
      referenceId: 'p1',
    };

    it('crea la notificación con el repositorio propio', async () => {
      const n = await service.notify(input);
      expect(repo.create).toHaveBeenCalledWith({
        user: { id: 'u1' },
        type: NotificationType.PICKUP_STATUS,
        title: input.title,
        body: input.body,
        referenceId: 'p1',
      });
      expect(n.id).toBe('n1');
    });

    it('usa el EntityManager de la transacción si se lo pasan', async () => {
      const txRepo = {
        create: vi.fn((d: object) => d),
        save: vi.fn((d: object) => Promise.resolve(d)),
      };
      const manager = { getRepository: vi.fn(() => txRepo) };
      await service.notify(
        { ...input, referenceId: undefined },
        manager as never,
      );
      expect(manager.getRepository).toHaveBeenCalledWith(Notification);
      expect(txRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ referenceId: null }),
      );
      expect(repo.save).not.toHaveBeenCalled();
    });
  });

  it('findMine trae las del usuario, más recientes primero', async () => {
    repo.find.mockResolvedValue([{ id: 'n1' }]);
    await expect(service.findMine(user)).resolves.toEqual([{ id: 'n1' }]);
    expect(repo.find).toHaveBeenCalledWith({
      where: { user: { id: 'u1' } },
      order: { createdAt: 'DESC' },
      take: 100,
    });
  });

  it('countUnread cuenta solo las no leídas', async () => {
    repo.count.mockResolvedValue(3);
    await expect(service.countUnread(user)).resolves.toBe(3);
    expect(repo.count).toHaveBeenCalledWith({
      where: { user: { id: 'u1' }, isRead: false },
    });
  });

  describe('markAsRead', () => {
    it('marca como leída', async () => {
      repo.findOne.mockResolvedValue({ id: 'n1', isRead: false });
      const n = await service.markAsRead('n1', user);
      expect(n.isRead).toBe(true);
      expect(repo.save).toHaveBeenCalled();
    });

    it('si ya estaba leída no vuelve a guardar', async () => {
      repo.findOne.mockResolvedValue({ id: 'n1', isRead: true });
      await service.markAsRead('n1', user);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('404 si no existe o es de otro usuario', async () => {
      repo.findOne.mockResolvedValue(null);
      await expect(service.markAsRead('n9', user)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(repo.findOne).toHaveBeenCalledWith({
        where: { id: 'n9', user: { id: 'u1' } },
      });
    });
  });

  it('markAllAsRead devuelve cuántas se actualizaron', async () => {
    repo.update.mockResolvedValue({ affected: 4 });
    await expect(service.markAllAsRead(user)).resolves.toBe(4);
    repo.update.mockResolvedValue({});
    await expect(service.markAllAsRead(user)).resolves.toBe(0);
  });
});
