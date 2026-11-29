import { WasteCategoriesResolver } from './waste-categories.resolver.js';
import { WasteCategoriesService } from './waste-categories.service.js';

describe('WasteCategoriesResolver', () => {
  const service = {
    findAll: vi.fn().mockResolvedValue('findAll'),
    findOne: vi.fn().mockResolvedValue('findOne'),
    create: vi.fn().mockResolvedValue('create'),
    update: vi.fn().mockResolvedValue('update'),
    remove: vi.fn().mockResolvedValue('remove'),
  };
  const resolver = new WasteCategoriesResolver(
    service as unknown as WasteCategoriesService,
  );

  it('delega cada operación al service', async () => {
    await expect(resolver.wasteCategories()).resolves.toBe('findAll');
    await expect(resolver.wasteCategory('pilas')).resolves.toBe('findOne');
    await expect(resolver.createWasteCategory({} as never)).resolves.toBe(
      'create',
    );
    await expect(
      resolver.updateWasteCategory('c1', { name: 'X' }),
    ).resolves.toBe('update');
    expect(service.update).toHaveBeenCalledWith('c1', { name: 'X' });
    await expect(resolver.removeWasteCategory('c1')).resolves.toBe('remove');
  });
});
