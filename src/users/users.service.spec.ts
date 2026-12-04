import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AuthService } from '../auth/auth.service.js';
import { User } from './entities/user.entity.js';
import { ValidRoles } from './enums/valid-roles.enum.js';
import { UsersService } from './users.service.js';

/** 👤 Santiago (lista) y Joshua (crear, modificar, eliminar y perfil) — UsersService. */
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
    create: vi.fn((data: object) => ({ id: 'new', ...data })),
    save: vi.fn((u: object) => Promise.resolve(u)),
    update: vi.fn(),
    increment: vi.fn(),
  };
  const authService = { hashPassword: vi.fn((p: string) => `hash:${p}`) };
  const admin = { id: 'a1', roles: [ValidRoles.admin] } as User;
  const camila = () =>
    ({
      id: 'c1',
      fullName: 'Camila',
      email: 'camila@ecopunto.co',
      roles: [ValidRoles.citizen],
      isActive: true,
    }) as User;

  beforeEach(async () => {
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(User), useValue: repo },
        { provide: AuthService, useValue: authService },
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

  describe('create', () => {
    const input = {
      fullName: 'Nuevo',
      email: 'nuevo@ecopunto.co',
      password: 'Abc12345',
      roles: [ValidRoles.operator, ValidRoles.operator],
    };

    it('guarda la contraseña hasheada y sin roles repetidos', async () => {
      repo.findOneBy.mockResolvedValue({ id: 'new' });
      await service.create(input);
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          password: 'hash:Abc12345',
          roles: [ValidRoles.operator],
        }),
      );
    });

    it('correo repetido -> 409', async () => {
      repo.save.mockRejectedValueOnce({ code: '23505' });
      await expect(service.create(input)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('otros errores de BD se propagan', async () => {
      repo.save.mockRejectedValueOnce(new Error('boom'));
      await expect(service.create(input)).rejects.toThrow('boom');
    });
  });

  describe('update', () => {
    it('cambia roles de otro usuario y cierra sus sesiones', async () => {
      repo.findOneBy.mockResolvedValue(camila());
      await service.update('c1', { roles: [ValidRoles.operator] }, admin);
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ roles: [ValidRoles.operator] }),
      );
      expect(repo.increment).toHaveBeenCalledWith(
        { id: 'c1' },
        'tokenVersion',
        1,
      );
    });

    it('cambiar solo el nombre no cierra sesiones', async () => {
      repo.findOneBy.mockResolvedValue(camila());
      await service.update('c1', { fullName: 'Camila R.' }, admin);
      expect(repo.increment).not.toHaveBeenCalled();
    });

    it('nueva contraseña se hashea', async () => {
      repo.findOneBy.mockResolvedValue(camila());
      await service.update('c1', { password: 'Nueva1234' }, admin);
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ password: 'hash:Nueva1234' }),
      );
    });

    it('un admin no puede quitarse su propio rol admin', async () => {
      repo.findOneBy.mockResolvedValue({ ...admin });
      await expect(
        service.update('a1', { roles: [ValidRoles.citizen] }, admin),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('remove', () => {
    it('desactiva y cierra sesiones', async () => {
      repo.findOneBy.mockResolvedValue(camila());
      await service.remove('c1', admin);
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ isActive: false }),
      );
      expect(repo.increment).toHaveBeenCalled();
    });

    it('no puede eliminarse a sí mismo', async () => {
      await expect(service.remove('a1', admin)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('updateProfile', () => {
    it('recorta y guarda nombre y teléfono (vacío -> null)', async () => {
      repo.findOneBy.mockResolvedValue(camila());
      await service.updateProfile(camila(), {
        fullName: '  Camila Ruiz ',
        phone: '  ',
      });
      expect(repo.update).toHaveBeenCalledWith(
        { id: 'c1' },
        { fullName: 'Camila Ruiz', phone: null },
      );
    });

    it('sin cambios no escribe', async () => {
      repo.findOneBy.mockResolvedValue(camila());
      await service.updateProfile(camila(), {});
      expect(repo.update).not.toHaveBeenCalled();
    });
  });
});
