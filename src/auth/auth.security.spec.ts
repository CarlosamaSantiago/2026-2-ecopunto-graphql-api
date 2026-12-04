import {
  ExecutionContext,
  ForbiddenException,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants.js';
import { GqlExecutionContext } from '@nestjs/graphql';
import { User } from '../users/entities/user.entity.js';
import { ValidRoles } from '../users/enums/valid-roles.enum.js';
import { AuthResolver } from './auth.resolver.js';
import { AuthService } from './auth.service.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { GqlAuthGuard } from './guards/gql-auth.guard.js';
import { UserRoleGuard } from './guards/user-role.guard.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';

/** 👤 Joshua — JWT, guards y decorador de usuario actual. */

// contexto GraphQL falso con el usuario que dejó passport en req.user
const contextWith = (user?: Partial<User>) => {
  const req = { user };
  vi.spyOn(GqlExecutionContext, 'create').mockReturnValue({
    getContext: () => ({ req }),
  } as unknown as GqlExecutionContext);
  return {
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
};

afterEach(() => vi.restoreAllMocks());

describe('JwtStrategy', () => {
  const repo = { findOne: vi.fn() };
  const config = { getOrThrow: () => 'secreto-de-prueba-123' };
  const strategy = new JwtStrategy(
    repo as never,
    config as unknown as ConfigService,
  );
  const payload = {
    id: 'u1',
    email: 'a@a.co',
    fullName: 'A',
    roles: [],
    tv: 2,
    purpose: 'access',
  } as never;

  it('devuelve el usuario sin tokenVersion si todo cuadra', async () => {
    repo.findOne.mockResolvedValue({
      id: 'u1',
      isActive: true,
      tokenVersion: 2,
    });
    const user = await strategy.validate(payload);
    expect(user).toEqual({ id: 'u1', isActive: true });
  });

  it('rechaza otro propósito, usuario inexistente, inactivo o sesión cerrada', async () => {
    await expect(
      strategy.validate({ ...(payload as object), purpose: '2fa' } as never),
    ).rejects.toThrow('Token no válido para esta operación');

    repo.findOne.mockResolvedValueOnce(null);
    await expect(strategy.validate(payload)).rejects.toThrow('Token no válido');

    repo.findOne.mockResolvedValueOnce({ isActive: false, tokenVersion: 2 });
    await expect(strategy.validate(payload)).rejects.toThrow(
      'Usuario inactivo',
    );

    // hizo logout: tokenVersion subió a 3
    repo.findOne.mockResolvedValueOnce({ isActive: true, tokenVersion: 3 });
    await expect(strategy.validate(payload)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});

describe('UserRoleGuard', () => {
  const reflector = { getAllAndOverride: vi.fn() };
  const guard = new UserRoleGuard(reflector as unknown as Reflector);

  it('sin roles exigidos deja pasar', () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);
    expect(guard.canActivate(contextWith())).toBe(true);
    reflector.getAllAndOverride.mockReturnValue([]);
    expect(guard.canActivate(contextWith())).toBe(true);
  });

  it('deja pasar si tiene uno de los roles; 403 si no; 401 sin usuario', () => {
    reflector.getAllAndOverride.mockReturnValue([ValidRoles.admin]);
    expect(guard.canActivate(contextWith({ roles: [ValidRoles.admin] }))).toBe(
      true,
    );
    expect(() =>
      guard.canActivate(contextWith({ roles: [ValidRoles.citizen] })),
    ).toThrow(ForbiddenException);
    expect(() => guard.canActivate(contextWith())).toThrow(
      UnauthorizedException,
    );
  });
});

describe('GqlAuthGuard', () => {
  it('lee la petición del contexto de GraphQL', () => {
    const ctx = contextWith({ id: 'u1' });
    expect(new GqlAuthGuard().getRequest(ctx)).toEqual({ user: { id: 'u1' } });
  });
});

describe('@CurrentUser', () => {
  // saca la función interna del decorador de parámetro
  const factory = (() => {
    class Probe {
      handler(@CurrentUser() _u: unknown) {}
    }
    const meta = Reflect.getMetadata(ROUTE_ARGS_METADATA, Probe, 'handler');
    return (
      Object.values(meta)[0] as {
        factory: (d: unknown, c: ExecutionContext) => unknown;
      }
    ).factory;
  })();

  it('devuelve el usuario o uno de sus campos', () => {
    const user = { id: 'u1', email: 'a@a.co' };
    expect(factory(undefined, contextWith(user))).toEqual(user);
    expect(factory('email', contextWith(user))).toBe('a@a.co');
  });

  it('sin usuario avisa que falta @Auth()', () => {
    expect(() => factory(undefined, contextWith())).toThrow(
      InternalServerErrorException,
    );
  });
});

describe('AuthResolver', () => {
  const service = {
    register: vi.fn().mockResolvedValue('register'),
    login: vi.fn().mockResolvedValue('login'),
    logout: vi.fn().mockResolvedValue(true),
  };
  const resolver = new AuthResolver(service as unknown as AuthService);

  it('delega en AuthService y me devuelve el usuario actual', async () => {
    const user = { id: 'u1' } as User;
    await expect(resolver.register({} as never)).resolves.toBe('register');
    await expect(resolver.login({} as never)).resolves.toBe('login');
    await expect(resolver.logout(user)).resolves.toBe(true);
    expect(resolver.me(user)).toBe(user);
  });
});
