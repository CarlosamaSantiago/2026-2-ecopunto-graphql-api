import { BadRequestException, NotFoundException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { User } from './entities/user.entity.js';
import { ValidRoles } from './enums/valid-roles.enum.js';
import { UsersService } from './users.service.js';

/** 👤 Santiago — UsersService: lista y administración de usuarios. */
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
    create: vi.fn((data: Partial<User>) => ({ ...data }) as User),
    save: vi.fn((user: User) => Promise.resolve(user)),
    increment: vi.fn(),
  };

  const admin = { id: 'admin-1', roles: [ValidRoles.admin] } as User;
  const makeUser = (overrides: Partial<User> = {}) =>
    ({
      id: 'u1',
      fullName: 'Camila Rodríguez',
      email: 'camila@ecopunto.co',
      phone: null,
      roles: [ValidRoles.citizen],
      isActive: true,
      ...overrides,
    }) as User;
  const pgDuplicate = Object.assign(new Error('duplicate'), { code: '23505' });

  /** Guarda la contraseña tal como llegó a save() (luego el service la borra del objeto). */
  const captureSavedPassword = () => {
    const captured: { password?: string } = {};
    repo.save.mockImplementationOnce((user: User) => {
      captured.password = user.password;
      return Promise.resolve(user);
    });
    return captured;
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

  describe('create', () => {
    it('guarda la contraseña hasheada y no la devuelve', async () => {
      const saved = captureSavedPassword();
      const res = await service.create({
        fullName: 'Nuevo Operador',
        email: 'nuevo@ecopunto.co',
        password: 'Abc12345',
        roles: [ValidRoles.operator],
      });

      expect(saved.password).not.toBe('Abc12345');
      expect(bcrypt.compareSync('Abc12345', saved.password!)).toBe(true);
      expect(res.password).toBeUndefined();
      expect(res.roles).toEqual([ValidRoles.operator]);
    });

    it('correo repetido -> 400 con mensaje claro', async () => {
      repo.save.mockRejectedValueOnce(pgDuplicate);
      await expect(
        service.create({
          fullName: 'Otra Camila',
          email: 'camila@ecopunto.co',
          password: 'Abc12345',
          roles: [ValidRoles.citizen],
        }),
      ).rejects.toThrow('Ya existe una cuenta con ese correo');
    });

    it('otros errores de la BD se propagan tal cual', async () => {
      repo.save.mockRejectedValueOnce(new Error('se cayó la BD'));
      await expect(
        service.create({
          fullName: 'Alguien',
          email: 'a@a.co',
          password: 'Abc12345',
          roles: [ValidRoles.citizen],
        }),
      ).rejects.toThrow('se cayó la BD');
    });
  });

  describe('update', () => {
    it('cambia roles y cierra las sesiones del usuario', async () => {
      repo.findOneBy.mockResolvedValue(makeUser());

      const res = await service.update(
        'u1',
        { roles: [ValidRoles.citizen, ValidRoles.operator] },
        admin,
      );

      expect(res.roles).toEqual([ValidRoles.citizen, ValidRoles.operator]);
      expect(repo.increment).toHaveBeenCalledWith(
        { id: 'u1' },
        'tokenVersion',
        1,
      );
    });

    it('cambiar solo el nombre no cierra sesiones', async () => {
      repo.findOneBy.mockResolvedValue(makeUser());

      const res = await service.update('u1', { fullName: 'Camila R.' }, admin);

      expect(res.fullName).toBe('Camila R.');
      expect(repo.increment).not.toHaveBeenCalled();
    });

    it('una contraseña nueva se guarda hasheada y cierra sesiones', async () => {
      repo.findOneBy.mockResolvedValue(makeUser());
      const saved = captureSavedPassword();

      const res = await service.update('u1', { password: 'Nueva1234' }, admin);

      expect(bcrypt.compareSync('Nueva1234', saved.password!)).toBe(true);
      expect(res.password).toBeUndefined();
      expect(repo.increment).toHaveBeenCalled();
    });

    it('un admin no puede quitarse su propio rol admin', async () => {
      repo.findOneBy.mockResolvedValue(
        makeUser({ id: admin.id, roles: [ValidRoles.admin] }),
      );

      await expect(
        service.update(admin.id, { roles: [ValidRoles.citizen] }, admin),
      ).rejects.toThrow(BadRequestException);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('un admin sí puede cambiar otros datos de su cuenta', async () => {
      repo.findOneBy.mockResolvedValue(
        makeUser({ id: admin.id, roles: [ValidRoles.admin] }),
      );
      const res = await service.update(admin.id, { fullName: 'Jefe' }, admin);
      expect(res.fullName).toBe('Jefe');
    });

    it('404 si el usuario no existe', async () => {
      repo.findOneBy.mockResolvedValue(null);
      await expect(
        service.update('x', { fullName: 'Nadie' }, admin),
      ).rejects.toThrow(NotFoundException);
    });

    it('correo repetido al editar -> 400', async () => {
      repo.findOneBy.mockResolvedValue(makeUser());
      repo.save.mockRejectedValueOnce(pgDuplicate);
      await expect(
        service.update('u1', { email: 'admin@ecopunto.co' }, admin),
      ).rejects.toThrow('Ya existe una cuenta con ese correo');
    });
  });

  describe('remove', () => {
    it('desactiva (soft delete) y cierra sus sesiones', async () => {
      repo.findOneBy.mockResolvedValue(makeUser());

      const res = await service.remove('u1', admin);

      expect(res.isActive).toBe(false);
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'u1', isActive: false }),
      );
      expect(repo.increment).toHaveBeenCalledWith(
        { id: 'u1' },
        'tokenVersion',
        1,
      );
    });

    it('un admin no puede eliminarse a sí mismo', async () => {
      await expect(service.remove(admin.id, admin)).rejects.toThrow(
        BadRequestException,
      );
      expect(repo.findOneBy).not.toHaveBeenCalled();
    });

    it('404 si el usuario no existe', async () => {
      repo.findOneBy.mockResolvedValue(null);
      await expect(service.remove('x', admin)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('updateProfile', () => {
    it('cambia nombre y teléfono, sin espacios sobrantes', async () => {
      repo.findOneBy.mockResolvedValue(makeUser());

      const res = await service.updateProfile(makeUser(), {
        fullName: '  Camila Rodríguez P.  ',
        phone: ' 3001234567 ',
      });

      expect(res.fullName).toBe('Camila Rodríguez P.');
      expect(res.phone).toBe('3001234567');
    });

    it('un teléfono vacío lo borra', async () => {
      repo.findOneBy.mockResolvedValue(makeUser({ phone: '3001234567' }));
      const res = await service.updateProfile(makeUser(), { phone: '  ' });
      expect(res.phone).toBeNull();
    });

    it('lo que no viene no se toca', async () => {
      repo.findOneBy.mockResolvedValue(makeUser({ phone: '3001234567' }));
      const res = await service.updateProfile(makeUser(), {});
      expect(res).toMatchObject({
        fullName: 'Camila Rodríguez',
        phone: '3001234567',
      });
    });
  });
});
