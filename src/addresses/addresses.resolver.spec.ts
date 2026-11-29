import { User } from '../users/entities/user.entity.js';
import { AddressesResolver } from './addresses.resolver.js';
import { AddressesService } from './addresses.service.js';

describe('AddressesResolver', () => {
  const service = {
    findMine: vi.fn().mockResolvedValue('mine'),
    create: vi.fn().mockResolvedValue('create'),
    update: vi.fn().mockResolvedValue('update'),
    setDefault: vi.fn().mockResolvedValue('default'),
    remove: vi.fn().mockResolvedValue('remove'),
  };
  const resolver = new AddressesResolver(
    service as unknown as AddressesService,
  );
  const user = { id: 'u1' } as User;

  it('delega cada operación al service con el usuario actual', async () => {
    await expect(resolver.myAddresses(user)).resolves.toBe('mine');
    const input = { label: 'Casa', line: 'Cl. 1 # 2-3' };
    await expect(resolver.createAddress(input, user)).resolves.toBe('create');
    expect(service.create).toHaveBeenCalledWith(input, user);
    await expect(
      resolver.updateAddress('a1', { label: 'X' }, user),
    ).resolves.toBe('update');
    await expect(resolver.setDefaultAddress('a1', user)).resolves.toBe(
      'default',
    );
    await expect(resolver.removeAddress('a1', user)).resolves.toBe('remove');
    expect(service.remove).toHaveBeenCalledWith('a1', user);
  });
});
