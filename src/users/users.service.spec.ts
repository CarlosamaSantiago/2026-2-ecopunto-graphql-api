import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { User } from './entities/user.entity.js';
import { ValidRoles } from './enums/valid-roles.enum.js';
import { UsersService } from './users.service.js';

/** 👤 Santiago — UsersService (lista de usuarios). */
describe('UsersService', () => {
  let service: UsersService;

  // QueryBuilder falso: cada método devuelve el mismo objeto para poder encadenar
  const qb = {
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    getManyAndCount: vi.fn(),
  };
  const repo = {
    createQueryBuilder: vi.fn(() => qb),
    findOneBy: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(User), useValue: repo },
      ],
    }).compile();
    service = module.get(UsersService);
  });

  describe('findAll', () => {
    it('pagina y devuelve meta con el total de páginas', async () => {
      const users = [{ id: 'u1' }, { id: 'u2' }] as User[];
      qb.getManyAndCount.mockResolvedValue([users, 12]);

      const res = await service.findAll({}, { page: 2, limit: 5 });

      expect(qb.skip).toHaveBeenCalledWith(5);
      expect(qb.take).toHaveBeenCalledWith(5);
      expect(qb.andWhere).not.toHaveBeenCalled();
      expect(res).toEqual({
        data: users,
        meta: { total: 12, page: 2, limit: 5, totalPages: 3 },
      });
    });

    it('filtra por rol con ANY (roles es un array)', async () => {
      qb.getManyAndCount.mockResolvedValue([[], 0]);

      await service.findAll(
        { role: ValidRoles.operator },
        { page: 1, limit: 10 },
      );

      expect(qb.andWhere).toHaveBeenCalledWith(':role = ANY(user.roles)', {
        role: ValidRoles.operator,
      });
    });

    it('busca por nombre o correo, sin espacios sobrantes', async () => {
      qb.getManyAndCount.mockResolvedValue([[], 0]);

      await service.findAll({ search: '  camila ' }, { page: 1, limit: 10 });

      expect(qb.andWhere).toHaveBeenCalledWith(
        '(user.fullName ILIKE :search OR user.email ILIKE :search)',
        { search: '%camila%' },
      );
    });

    it('una búsqueda vacía no filtra', async () => {
      qb.getManyAndCount.mockResolvedValue([[], 0]);

      const res = await service.findAll(
        { search: '   ' },
        { page: 1, limit: 10 },
      );

      expect(qb.andWhere).not.toHaveBeenCalled();
      expect(res.meta.totalPages).toBe(1);
    });
  });

  describe('findOneOrFail', () => {
    it('devuelve el usuario si existe', async () => {
      repo.findOneBy.mockResolvedValue({ id: 'u1' });
      await expect(service.findOneOrFail('u1')).resolves.toEqual({ id: 'u1' });
    });

    it('404 si no existe', async () => {
      repo.findOneBy.mockResolvedValue(null);
      await expect(service.findOneOrFail('x')).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
