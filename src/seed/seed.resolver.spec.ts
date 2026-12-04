import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SeedResolver } from './seed.resolver.js';
import { SeedService } from './seed.service.js';

describe('SeedResolver', () => {
  const seed = {
    run: vi.fn().mockResolvedValue({
      message: 'Seed ejecutado',
      credentials: [
        { email: 'admin@ecopunto.co', password: 'Ecopunto123' },
        { email: 'camila@ecopunto.co', password: 'Ecopunto123' },
      ],
    }),
  };
  const resolver = (enabled: string) =>
    new SeedResolver(
      seed as unknown as SeedService,
      { get: () => enabled } as unknown as ConfigService,
    );

  it('con SEED_ENABLED=true corre el seed y lista los usuarios', async () => {
    await expect(resolver('true').executeSeed()).resolves.toBe(
      'Seed ejecutado. Usuarios: admin@ecopunto.co, camila@ecopunto.co (clave Ecopunto123)',
    );
  });

  it('deshabilitado -> 403', async () => {
    await expect(resolver('false').executeSeed()).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
