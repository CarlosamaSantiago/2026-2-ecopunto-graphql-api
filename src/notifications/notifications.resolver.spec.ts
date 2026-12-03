import { User } from '../users/entities/user.entity.js';
import { NotificationsResolver } from './notifications.resolver.js';
import { NotificationsService } from './notifications.service.js';

describe('NotificationsResolver', () => {
  const service = {
    findMine: vi.fn().mockResolvedValue('mine'),
    countUnread: vi.fn().mockResolvedValue(2),
    markAsRead: vi.fn().mockResolvedValue('read'),
    markAllAsRead: vi.fn().mockResolvedValue(3),
  };
  const resolver = new NotificationsResolver(
    service as unknown as NotificationsService,
  );
  const user = { id: 'c1' } as User;

  it('delega cada operación al service', async () => {
    await expect(resolver.myNotifications(user)).resolves.toBe('mine');
    await expect(resolver.unreadNotificationsCount(user)).resolves.toBe(2);
    await expect(resolver.markNotificationAsRead('n1', user)).resolves.toBe(
      'read',
    );
    await expect(resolver.markAllNotificationsAsRead(user)).resolves.toBe(3);
  });
});
