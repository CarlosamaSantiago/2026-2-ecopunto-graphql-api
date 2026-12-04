import { User } from '../users/entities/user.entity.js';
import { PickupStatus } from './enums/pickup.enums.js';
import { PickupsResolver } from './pickups.resolver.js';
import { PickupsService } from './pickups.service.js';

describe('PickupsResolver', () => {
  const service = {
    create: vi.fn().mockResolvedValue('create'),
    findAll: vi.fn().mockResolvedValue('findAll'),
    findOne: vi.fn().mockResolvedValue('findOne'),
    update: vi.fn().mockResolvedValue('update'),
    remove: vi.fn().mockResolvedValue('remove'),
    updateStatus: vi.fn().mockResolvedValue('status'),
    assignOperator: vi.fn().mockResolvedValue('assign'),
  };
  const resolver = new PickupsResolver(service as unknown as PickupsService);
  const user = { id: 'c1' } as User;

  it('delega cada operación al service con el usuario actual', async () => {
    await expect(resolver.createPickup({} as never, user)).resolves.toBe(
      'create',
    );
    const pagination = { page: 1, limit: 10 };
    await expect(resolver.pickups(user, {}, pagination)).resolves.toBe(
      'findAll',
    );
    expect(service.findAll).toHaveBeenCalledWith({}, pagination, user);
    await expect(resolver.pickup('p1', user)).resolves.toBe('findOne');
    await expect(resolver.updatePickup('p1', {}, user)).resolves.toBe('update');
    await expect(resolver.removePickup('p1', user)).resolves.toBe('remove');
    const input = { status: PickupStatus.ON_THE_WAY };
    await expect(resolver.updatePickupStatus('p1', input, user)).resolves.toBe(
      'status',
    );
    await expect(resolver.assignPickupOperator('p1', 'o1')).resolves.toBe(
      'assign',
    );
    expect(service.assignOperator).toHaveBeenCalledWith('p1', 'o1');
  });
});
