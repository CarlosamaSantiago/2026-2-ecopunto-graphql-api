import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { User } from '../users/entities/user.entity.js';
import { AuthService } from './auth.service.js';

/** 👤 Santiago (logout) y Joshua (registro y login) — AuthService. */
describe('AuthService', () => {
  let service: AuthService;
  const repo = {
    create: vi.fn((data: object) => ({
      id: 'u1',
      roles: ['citizen'],
      ...data,
    })),
    save: vi.fn(),
    findOne: vi.fn(),
    increment: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: getRepositoryToken(User), useValue: repo },
        { provide: JwtService, useValue: { sign: vi.fn(() => 'jwt') } },
      ],
    }).compile();
    service = module.get(AuthService);
  });

  describe('logout', () => {
    it('sube tokenVersion: todos los tokens anteriores dejan de servir', async () => {
      await expect(service.logout({ id: 'u1' } as User)).resolves.toBe(true);
      expect(repo.increment).toHaveBeenCalledWith(
        { id: 'u1' },
        'tokenVersion',
        1,
      );
    });
  });

  describe('register', () => {
    it('no devuelve la contraseña y firma el token', async () => {
      const res = await service.register({
        fullName: 'Camila',
        email: 'camila@x.co',
        password: 'Abc12345',
      } as never);
      expect(res.token).toBe('jwt');
      expect(res.user.password).toBeUndefined();
    });

    it('correo repetido -> 400; otros errores se propagan', async () => {
      repo.save.mockRejectedValueOnce({ code: '23505' });
      await expect(
        service.register({ email: 'a@b.co', password: 'x' } as never),
      ).rejects.toBeInstanceOf(BadRequestException);
      repo.save.mockRejectedValueOnce(new Error('BD caída'));
      await expect(
        service.register({ email: 'a@b.co', password: 'x' } as never),
      ).rejects.toThrow('BD caída');
    });
  });

  describe('login', () => {
    it('credenciales correctas: correo en minúsculas y sin espacios', async () => {
      repo.findOne.mockResolvedValue({
        id: 'u1',
        roles: ['citizen'],
        isActive: true,
        password: bcrypt.hashSync('Abc12345', 4),
      });
      const res = await service.login({
        email: ' A@B.co ',
        password: 'Abc12345',
      });
      expect(res.token).toBe('jwt');
      expect(res.user.password).toBeUndefined();
      expect(repo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { email: 'a@b.co' } }),
      );
    });

    it('usuario inexistente, contraseña mala o inactivo -> 401', async () => {
      repo.findOne.mockResolvedValue(null);
      await expect(
        service.login({ email: 'a@b.co', password: 'x' }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      repo.findOne.mockResolvedValue({
        isActive: true,
        password: bcrypt.hashSync('y', 4),
      });
      await expect(
        service.login({ email: 'a@b.co', password: 'x' }),
      ).rejects.toThrow('Correo o contraseña incorrectos');
      repo.findOne.mockResolvedValue({
        isActive: false,
        password: bcrypt.hashSync('x', 4),
      });
      await expect(
        service.login({ email: 'a@b.co', password: 'x' }),
      ).rejects.toThrow('Usuario inactivo');
    });
  });
});
