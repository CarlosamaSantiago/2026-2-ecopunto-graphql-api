import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import { PaginationInput } from '../common/dto/pagination.dto.js';
import {
  IPaginated,
  paginate,
} from '../common/interfaces/paginated.interface.js';
import {
  CreateUserInput,
  UpdateProfileInput,
  UpdateUserInput,
  UsersFilterInput,
} from './dto/users.inputs.js';
import { User } from './entities/user.entity.js';
import { ValidRoles } from './enums/valid-roles.enum.js';

const PG_UNIQUE_VIOLATION = '23505';

/** 👤 Dueño: Santiago */
@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly authService: AuthService,
  ) {}

  /**
   * Cualquier usuario autenticado puede ver la lista (enunciado del taller).
   * Filtros opcionales: rol (roles es un array de Postgres → ANY) y búsqueda
   * por nombre o correo sin distinguir mayúsculas (ILIKE).
   */
  async findAll(
    filter: UsersFilterInput,
    pagination: PaginationInput,
  ): Promise<IPaginated<User>> {
    const { page, limit } = pagination;
    const qb = this.userRepository
      .createQueryBuilder('user')
      .orderBy('user.createdAt', 'DESC')
      .addOrderBy('user.email', 'ASC')
      .skip((page - 1) * limit)
      .take(limit);

    if (filter.role) {
      qb.andWhere(':role = ANY(user.roles)', { role: filter.role });
    }
    const search = filter.search?.trim();
    if (search) {
      qb.andWhere('(user.fullName ILIKE :search OR user.email ILIKE :search)', {
        search: `%${search}%`,
      });
    }

    const [data, total] = await qb.getManyAndCount();
    return paginate(data, total, page, limit);
  }

  async findOneOrFail(id: string): Promise<User> {
    const user = await this.userRepository.findOneBy({ id });
    if (!user) throw new NotFoundException(`Usuario ${id} no existe`);
    return user;
  }

  /** [admin] Crea un usuario con los roles que elija. */
  async create(input: CreateUserInput): Promise<User> {
    const { password, ...data } = input;
    const user = this.userRepository.create({
      ...data,
      roles: [...new Set(input.roles)],
      password: this.authService.hashPassword(password),
    });
    await this.saveUnique(user);
    return this.findOneOrFail(user.id);
  }

  /**
   * [admin] Modifica datos, contraseña o roles.
   * - Un admin no puede quitarse su propio rol admin (quedaría sin acceso).
   * - Si cambian los roles o la contraseña de OTRO usuario, se cierran sus
   *   sesiones (tokenVersion + 1) para que el nuevo JWT traiga los cambios.
   */
  async update(id: string, input: UpdateUserInput, actor: User): Promise<User> {
    const user = await this.findOneOrFail(id);
    const { password, roles, ...data } = input;

    if (roles) {
      const unique = [...new Set(roles)];
      if (id === actor.id && !unique.includes(ValidRoles.admin)) {
        throw new BadRequestException(
          'No puedes quitarte tu propio rol de administrador',
        );
      }
      user.roles = unique;
    }
    Object.assign(user, data);
    if (password) user.password = this.authService.hashPassword(password);

    await this.saveUnique(user);
    if (id !== actor.id && (roles || password)) {
      await this.invalidateSessions(id);
    }
    return this.findOneOrFail(id);
  }

  /** [admin] Soft delete (isActive = false) y cierra sus sesiones. */
  async remove(id: string, actor: User): Promise<User> {
    if (id === actor.id) {
      throw new BadRequestException('No puedes eliminar tu propia cuenta');
    }
    const user = await this.findOneOrFail(id);
    user.isActive = false;
    await this.userRepository.save(user);
    await this.invalidateSessions(id);
    return this.findOneOrFail(id);
  }

  /** El propio usuario edita su nombre y teléfono. */
  async updateProfile(user: User, input: UpdateProfileInput): Promise<User> {
    // Tipo explícito: Partial<User> choca con los tipos recursivos de TypeORM.
    const changes: Partial<Pick<User, 'fullName' | 'phone'>> = {};
    if (input.fullName !== undefined) changes.fullName = input.fullName.trim();
    if (input.phone !== undefined) changes.phone = input.phone.trim() || null;

    if (Object.keys(changes).length > 0) {
      await this.userRepository.update({ id: user.id }, changes);
    }
    return this.findOneOrFail(user.id);
  }

  /** Misma técnica del logout: subir tokenVersion invalida todos sus JWT. */
  private async invalidateSessions(id: string) {
    await this.userRepository.increment({ id }, 'tokenVersion', 1);
  }

  private async saveUnique(user: User) {
    try {
      await this.userRepository.save(user);
    } catch (error: unknown) {
      if ((error as { code?: string }).code === PG_UNIQUE_VIOLATION) {
        throw new ConflictException('Ya existe una cuenta con ese correo');
      }
      throw error;
    }
  }
}
