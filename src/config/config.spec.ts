import { ConfigService } from '@nestjs/config';
import { HealthController } from '../health/health.controller.js';
import { typeOrmConfigFactory } from './database.config.js';
import { validateEnv } from './env.validation.js';

/** Configuración: variables de entorno, conexión a Postgres y /health. */
const env = {
  DB_HOST: 'localhost',
  DB_PORT: '5434',
  DB_NAME: 'ecopunto',
  DB_USERNAME: 'postgres',
  DB_PASSWORD: 'postgres',
  JWT_SECRET: 'un-secreto-de-16-o-mas',
};

describe('validateEnv', () => {
  it('convierte los números y pone los valores por defecto', () => {
    const v = validateEnv(env);
    expect(v.DB_PORT).toBe(5434);
    expect(v.PORT).toBe(4100);
    expect(v.NODE_ENV).toBe('development');
  });

  it('explica qué variable está mal', () => {
    expect(() => validateEnv({ ...env, JWT_SECRET: 'corto' })).toThrow(
      /JWT_SECRET debe tener mínimo 16 caracteres/,
    );
    expect(() => validateEnv({ ...env, DB_HOST: undefined })).toThrow(
      /DB_HOST/,
    );
  });
});

describe('typeOrmConfigFactory', () => {
  const config = (vars: Record<string, string>) =>
    ({ get: (k: string) => vars[k] }) as unknown as ConfigService;

  it('en local: sin SSL y synchronize según DB_SYNC', () => {
    const opts = typeOrmConfigFactory(config({ ...env, DB_SYNC: 'true' }));
    expect(opts).toMatchObject({
      type: 'postgres',
      port: 5434,
      synchronize: true,
      ssl: false,
    });
  });

  it('en la nube: SSL activado', () => {
    const opts = typeOrmConfigFactory(config({ ...env, DB_SSL: 'true' }));
    expect(opts).toMatchObject({
      synchronize: false,
      ssl: { rejectUnauthorized: false },
    });
  });
});

describe('HealthController', () => {
  it('reporta la base de datos arriba o caída', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([1])
      .mockRejectedValueOnce(new Error('x'));
    const controller = new HealthController({ query } as never);
    await expect(controller.check()).resolves.toMatchObject({
      status: 'ok',
      database: 'up',
    });
    await expect(controller.check()).resolves.toMatchObject({
      database: 'down',
    });
  });
});
