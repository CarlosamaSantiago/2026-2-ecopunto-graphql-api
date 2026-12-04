import {
  Injectable,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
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

  /** [admin] Hashear password con AuthService.hashPassword o bcryptjs. */
  create(_input: CreateUserInput): Promise<User> {
    throw new NotImplementedException('TODO(Santiago)');
  }

  /** [admin] No permitir que un admin se quite su propio rol admin. */
  update(_id: string, _input: UpdateUserInput, _actor: User): Promise<User> {
    throw new NotImplementedException('TODO(Santiago)');
  }

  /** [admin] Soft delete: isActive = false. */
  remove(_id: string, _actor: User): Promise<User> {
    throw new NotImplementedException('TODO(Santiago)');
  }

  updateProfile(_user: User, _input: UpdateProfileInput): Promise<User> {
    throw new NotImplementedException('TODO(Santiago)');
  }
}
