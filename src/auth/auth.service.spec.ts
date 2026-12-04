import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity.js';
import { AuthService } from './auth.service.js';

/** 👤 Santiago — AuthService (logout). */
describe('AuthService', () => {
  let service: AuthService;
  const repo = { increment: vi.fn() };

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
});
