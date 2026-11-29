import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity.js';
import { AddressesService } from './addresses.service.js';
import { Address } from './entities/address.entity.js';

describe('AddressesService', () => {
  let service: AddressesService;

  const user = { id: 'u1' } as User;
  const home = () =>
    ({ id: 'a1', label: 'Casa', line: 'Cl. 1', isDefault: true }) as Address;
  const work = () =>
    ({
      id: 'a2',
      label: 'Trabajo',
      line: 'Cl. 2',
      isDefault: false,
    }) as Address;

  const manager = {
    count: vi.fn(),
    create: vi.fn((_e: unknown, data: object) => data),
    save: vi.fn((data: object) => Promise.resolve({ id: 'new', ...data })),
    update: vi.fn(),
    remove: vi.fn(),
    findOne: vi.fn(),
  };
  const repo = {
    find: vi.fn(),
    findOne: vi.fn(),
    manager: {
      transaction: vi.fn((work: (m: typeof manager) => unknown) =>
        work(manager),
      ),
    },
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        AddressesService,
        { provide: getRepositoryToken(Address), useValue: repo },
      ],
    }).compile();
    service = moduleRef.get(AddressesService);
  });

  it('findMine filtra por usuario, predeterminada primero', async () => {
    repo.find.mockResolvedValue([home()]);
    await service.findMine(user);
    expect(repo.find).toHaveBeenCalledWith({
      where: { user: { id: 'u1' } },
      order: { isDefault: 'DESC', createdAt: 'DESC' },
    });
  });

  describe('findOneOwned', () => {
    it('devuelve la dirección del dueño', async () => {
      repo.findOne.mockResolvedValue(home());
      await expect(service.findOneOwned('a1', user)).resolves.toMatchObject({
        id: 'a1',
      });
      expect(repo.findOne).toHaveBeenCalledWith({
        where: { id: 'a1', user: { id: 'u1' } },
      });
    });

    it('404 si es de otro usuario o no existe', async () => {
      repo.findOne.mockResolvedValue(null);
      await expect(service.findOneOwned('a1', user)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('create', () => {
    const dto = { label: 'Casa', line: 'Cl. 13 # 66-40' };

    it('la primera dirección queda predeterminada', async () => {
      manager.count.mockResolvedValue(0);
      const res = await service.create(dto, user);
      expect(res.isDefault).toBe(true);
      expect(manager.update).toHaveBeenCalled(); // limpia otras default
    });

    it('las siguientes no, salvo que se pida', async () => {
      manager.count.mockResolvedValue(2);
      const res = await service.create(dto, user);
      expect(res.isDefault).toBe(false);
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('isDefault=true quita la predeterminada anterior', async () => {
      manager.count.mockResolvedValue(2);
      const res = await service.create({ ...dto, isDefault: true }, user);
      expect(res.isDefault).toBe(true);
      expect(manager.update).toHaveBeenCalledWith(
        Address,
        { user: { id: 'u1' }, isDefault: true },
        { isDefault: false },
      );
    });
  });

  describe('update', () => {
    it('edita campos', async () => {
      repo.findOne.mockResolvedValue(work());
      const res = await service.update('a2', { label: 'Oficina' }, user);
      expect(res.label).toBe('Oficina');
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('volverla predeterminada limpia las demás', async () => {
      repo.findOne.mockResolvedValue(work());
      await service.update('a2', { isDefault: true }, user);
      expect(manager.update).toHaveBeenCalled();
    });
  });

  describe('setDefault', () => {
    it('si ya es predeterminada no hace nada', async () => {
      repo.findOne.mockResolvedValue(home());
      await service.setDefault('a1', user);
      expect(repo.manager.transaction).not.toHaveBeenCalled();
    });

    it('marca la nueva y limpia la anterior', async () => {
      repo.findOne.mockResolvedValue(work());
      const res = await service.setDefault('a2', user);
      expect(res.isDefault).toBe(true);
      expect(manager.update).toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('borrar una no predeterminada no reasigna y devuelve la borrada', async () => {
      repo.findOne.mockResolvedValue(work());
      await expect(service.remove('a2', user)).resolves.toMatchObject({
        id: 'a2',
      });
      expect(manager.remove).toHaveBeenCalled();
      expect(manager.findOne).not.toHaveBeenCalled();
    });

    it('borrar la predeterminada pasa el default a la más reciente', async () => {
      repo.findOne.mockResolvedValue(home());
      manager.findOne.mockResolvedValue(work());
      await service.remove('a1', user);
      expect(manager.update).toHaveBeenCalledWith(
        Address,
        { id: 'a2' },
        { isDefault: true },
      );
    });

    it('borrar la última no falla', async () => {
      repo.findOne.mockResolvedValue(home());
      manager.findOne.mockResolvedValue(null);
      await service.remove('a1', user);
      expect(manager.update).not.toHaveBeenCalled();
    });
  });
});
