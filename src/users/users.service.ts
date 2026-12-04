import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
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

  /** [admin] Crea un usuario con los roles que elija. La contraseña se guarda hasheada. */
  async create(input: CreateUserInput): Promise<User> {
    const { password, ...data } = input;
    const user = this.userRepository.create({
      ...data,
      password: bcrypt.hashSync(password, 10),
    });
    await this.saveOrConflict(user);
    delete user.password;
    return user;
  }

  /**
   * [admin] Modifica cualquier usuario (incluye roles y contraseña).
   * - Un admin no puede quitarse su propio rol admin (el sistema podría quedar sin admins).
   * - Si cambian los roles o la contraseña, se cierran sus sesiones (tokenVersion + 1)
   *   para que el próximo token ya traiga los datos nuevos.
   */
  async update(id: string, input: UpdateUserInput, actor: User): Promise<User> {
    const user = await this.findOneOrFail(id);

    if (
      input.roles &&
      actor.id === user.id &&
      !input.roles.includes(ValidRoles.admin)
    ) {
      throw new BadRequestException(
        'No puedes quitarte tu propio rol de admin',
      );
    }

    const { password, ...data } = input;
    const closeSessions = Boolean(input.roles || password);
    Object.assign(user, data);
    if (password) user.password = bcrypt.hashSync(password, 10);

    await this.saveOrConflict(user);
    if (closeSessions) {
      await this.userRepository.increment({ id }, 'tokenVersion', 1);
    }
    delete user.password;
    return user;
  }

  /** [admin] Soft delete: isActive = false (no puede iniciar sesión, sus datos se conservan). */
  async remove(id: string, actor: User): Promise<User> {
    if (actor.id === id) {
      throw new BadRequestException('No puedes eliminar tu propia cuenta');
    }
    const user = await this.findOneOrFail(id);
    user.isActive = false;
    await this.userRepository.save(user);
    // sus tokens dejan de servir de inmediato
    await this.userRepository.increment({ id }, 'tokenVersion', 1);
    return user;
  }

  /** El usuario autenticado edita su nombre y teléfono (no sus roles ni su correo). */
  async updateProfile(user: User, input: UpdateProfileInput): Promise<User> {
    const current = await this.findOneOrFail(user.id);
    if (input.fullName !== undefined) current.fullName = input.fullName.trim();
    if (input.phone !== undefined) current.phone = input.phone.trim() || null;
    return this.userRepository.save(current);
  }

  /** Guarda y traduce el error de correo repetido de Postgres a un 400 entendible. */
  private async saveOrConflict(user: User): Promise<void> {
    try {
      await this.userRepository.save(user);
    } catch (error: unknown) {
      if ((error as { code?: string }).code === PG_UNIQUE_VIOLATION) {
        throw new BadRequestException('Ya existe una cuenta con ese correo');
      }
      throw error;
    }
  }
}
