import { User } from './entities/user.entity.js';
import { UsersResolver } from './users.resolver.js';
import { UsersService } from './users.service.js';

describe('UsersResolver', () => {
  const service = {
    findAll: vi.fn().mockResolvedValue('findAll'),
    findOneOrFail: vi.fn().mockResolvedValue('findOne'),
    create: vi.fn().mockResolvedValue('create'),
    update: vi.fn().mockResolvedValue('update'),
    remove: vi.fn().mockResolvedValue('remove'),
    updateProfile: vi.fn().mockResolvedValue('profile'),
  };
  const resolver = new UsersResolver(service as unknown as UsersService);
  const actor = { id: 'a1' } as User;

  it('delega cada operación al service', async () => {
    const pagination = { page: 1, limit: 10 };
    await expect(resolver.users({}, pagination)).resolves.toBe('findAll');
    await expect(resolver.user('u1')).resolves.toBe('findOne');
    await expect(resolver.createUser({} as never)).resolves.toBe('create');
    await expect(resolver.updateUser('u1', {}, actor)).resolves.toBe('update');
    expect(service.update).toHaveBeenCalledWith('u1', {}, actor);
    await expect(resolver.removeUser('u1', actor)).resolves.toBe('remove');
    await expect(resolver.updateProfile(actor, {})).resolves.toBe('profile');
  });
});
