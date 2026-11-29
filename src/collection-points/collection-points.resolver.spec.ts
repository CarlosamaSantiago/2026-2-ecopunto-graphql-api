import { User } from '../users/entities/user.entity.js';
import { CollectionPointsResolver } from './collection-points.resolver.js';
import { CollectionPointsService } from './collection-points.service.js';

describe('CollectionPointsResolver', () => {
  const service = {
    findAll: vi.fn().mockResolvedValue('findAll'),
    findNearby: vi.fn().mockResolvedValue('nearby'),
    findOne: vi.fn().mockResolvedValue('findOne'),
    create: vi.fn().mockResolvedValue('create'),
    update: vi.fn().mockResolvedValue('update'),
    setVerified: vi.fn().mockResolvedValue('verified'),
    remove: vi.fn().mockResolvedValue('remove'),
    registerDropOff: vi.fn().mockResolvedValue('dropOff'),
  };
  const resolver = new CollectionPointsResolver(
    service as unknown as CollectionPointsService,
  );
  const actor = { id: 'o1' } as User;

  it('delega cada operación al service', async () => {
    const pagination = { page: 1, limit: 10 };
    await expect(resolver.collectionPoints({}, pagination)).resolves.toBe(
      'findAll',
    );
    expect(service.findAll).toHaveBeenCalledWith({}, pagination);
    await expect(
      resolver.nearbyCollectionPoints({ lat: 3.4, lng: -76.5 } as never),
    ).resolves.toBe('nearby');
    await expect(resolver.collectionPoint('p1')).resolves.toBe('findOne');
    await expect(resolver.createCollectionPoint({} as never)).resolves.toBe(
      'create',
    );
    await expect(
      resolver.updateCollectionPoint('p1', { name: 'X' }, actor),
    ).resolves.toBe('update');
    expect(service.update).toHaveBeenCalledWith('p1', { name: 'X' }, actor);
    await expect(resolver.setCollectionPointVerified('p1', true)).resolves.toBe(
      'verified',
    );
    await expect(resolver.removeCollectionPoint('p1')).resolves.toBe('remove');
    const input = {
      pointId: 'p1',
      userEmail: 'a@b.co',
      categoryId: 'c1',
      quantity: 1,
    };
    await expect(resolver.registerDropOff(input, actor)).resolves.toBe(
      'dropOff',
    );
    expect(service.registerDropOff).toHaveBeenCalledWith(input, actor);
  });
});
