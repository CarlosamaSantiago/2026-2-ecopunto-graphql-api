import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, SelectQueryBuilder } from 'typeorm';
import { PaginationInput, skipOf } from '../common/dto/pagination.dto.js';
import {
  IPaginated,
  paginate,
} from '../common/interfaces/paginated.interface.js';
import { haversineSql } from '../common/utils/geo.util.js';
import { NotificationType } from '../notifications/enums/notification-type.enum.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { EcoPointsService } from '../rewards/eco-points.service.js';
import { EcoPointTransactionType } from '../rewards/enums/rewards.enums.js';
import { User } from '../users/entities/user.entity.js';
import { ValidRoles } from '../users/enums/valid-roles.enum.js';
import { UsersService } from '../users/users.service.js';
import { WasteCategoriesService } from '../waste-categories/waste-categories.service.js';
import {
  CollectionPointsFilterInput,
  CreateCollectionPointInput,
  CreateDropOffInput,
  NearbyPointsInput,
  UpdateCollectionPointInput,
} from './dto/collection-point.inputs.js';
import {
  CollectionPoint,
  NearbyCollectionPoint,
  OpeningHour,
} from './entities/collection-point.entity.js';
import { DropOff } from './entities/drop-off.entity.js';

/** Los horarios se guardan en hora de Cali, sin importar dónde corra el server. */
export const POINTS_TIME_ZONE = 'America/Bogota';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Día (0 = domingo) y minutos desde medianoche de `date` en la zona dada. */
export function localDayAndMinutes(date: Date, timeZone = POINTS_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return {
    day: WEEKDAYS.indexOf(get('weekday')),
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  };
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** 👤 Dueño: Joshua (misma lógica que en el repo REST) */
@Injectable()
export class CollectionPointsService {
  constructor(
    @InjectRepository(CollectionPoint)
    private readonly pointRepository: Repository<CollectionPoint>,
    @InjectRepository(DropOff)
    private readonly dropOffRepository: Repository<DropOff>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly ecoPointsService: EcoPointsService,
    private readonly categoriesService: WasteCategoriesService,
    private readonly usersService: UsersService,
    private readonly notificationsService: NotificationsService,
  ) {}

  /** Público. Paginado, filtros por categoría (slug), búsqueda y verificado. */
  async findAll(
    filter: CollectionPointsFilterInput,
    pagination: PaginationInput,
  ): Promise<IPaginated<CollectionPoint>> {
    const { category, search, verified } = filter;
    const { page, limit } = pagination;
    const qb = this.pointRepository
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.categories', 'c')
      .where('p.isActive = true');

    if (category) this.whereAcceptsCategory(qb, category);
    if (search?.trim()) {
      qb.andWhere(
        '(p.name ILIKE :search OR p.neighborhood ILIKE :search OR p.address ILIKE :search)',
        { search: `%${search.trim()}%` },
      );
    }
    if (verified !== undefined) {
      qb.andWhere('p.isVerified = :verified', { verified });
    }

    const [data, total] = await qb
      .orderBy('p.isVerified', 'DESC')
      .addOrderBy('p.name', 'ASC')
      .skip(skipOf(pagination))
      .take(limit)
      .getManyAndCount();
    return paginate(data, total, page, limit);
  }

  /**
   * ⭐ El "recomendador": puntos activos dentro de radiusKm, que reciben la
   * categoría pedida, ordenados por: verificados primero y luego distancia.
   *
   * Dos pasos: (1) en SQL se calculan distancia, filtro y orden y se corta en
   * `limit` (sin joins, para que el LIMIT cuente puntos y no filas); (2) se
   * cargan esos puntos con sus categorías y se respeta el orden del paso 1.
   */
  async findNearby(input: NearbyPointsInput): Promise<NearbyCollectionPoint[]> {
    const { lat, lng, category, radiusKm, limit } = input;
    const distance = haversineSql('p.latitude', 'p.longitude');

    const qb = this.pointRepository
      .createQueryBuilder('p')
      .select('p.id', 'id')
      .addSelect(distance, 'distance')
      .where('p.isActive = true')
      .andWhere(`${distance} <= :radiusKm`)
      .setParameters({ lat, lng, radiusKm });
    if (category) this.whereAcceptsCategory(qb, category);

    const rows = await qb
      .orderBy('p.isVerified', 'DESC')
      .addOrderBy('distance', 'ASC')
      .limit(limit)
      .getRawMany<{ id: string; distance: string | number }>();
    if (rows.length === 0) return [];

    const points = await this.pointRepository.findBy({
      id: In(rows.map((r) => r.id)),
    });
    const byId = new Map(points.map((p) => [p.id, p]));
    const now = new Date();

    return rows
      .filter((r) => byId.has(r.id))
      .map((r) => {
        const point = byId.get(r.id)!;
        return {
          point,
          distanceKm: Math.round(Number(r.distance) * 100) / 100,
          isOpenNow: this.isOpenAt(point, now),
        };
      });
  }

  /** Público: solo puntos activos. */
  async findOne(id: string): Promise<CollectionPoint> {
    const point = await this.pointRepository.findOneBy({ id, isActive: true });
    if (!point)
      throw new NotFoundException('El punto de recolección no existe');
    return point;
  }

  async create(input: CreateCollectionPointInput): Promise<CollectionPoint> {
    const { categoryIds, operatorId, ...data } = input;
    const categories = await this.categoriesService.findByIds(categoryIds);
    const operator = operatorId ? await this.findOperator(operatorId) : null;
    return this.pointRepository.save(
      this.pointRepository.create({ ...data, categories, operator }),
    );
  }

  /** admin: cualquiera. operator: solo si es el operador del punto (si no, 403). */
  async update(
    id: string,
    input: UpdateCollectionPointInput,
    actor: User,
  ): Promise<CollectionPoint> {
    const point = await this.findOneWithOperator(id);
    const isAdmin = actor.roles.includes(ValidRoles.admin);

    if (!isAdmin) {
      this.assertOperatesPoint(point, actor);
      if (input.operatorId !== undefined) {
        throw new ForbiddenException(
          'Solo un administrador puede cambiar el operador del punto',
        );
      }
    }

    const { categoryIds, operatorId, ...data } = input;
    Object.assign(point, data);
    if (categoryIds) {
      point.categories = await this.categoriesService.findByIds(categoryIds);
    }
    if (operatorId) point.operator = await this.findOperator(operatorId);

    await this.pointRepository.save(point);
    return this.findOne(id);
  }

  /** Sello "Operador verificado". Solo admin. */
  async setVerified(id: string, isVerified: boolean): Promise<CollectionPoint> {
    const point = await this.findOne(id);
    point.isVerified = isVerified;
    return this.pointRepository.save(point);
  }

  /** Soft delete (isActive = false). */
  async remove(id: string): Promise<CollectionPoint> {
    const point = await this.findOne(id);
    point.isActive = false;
    return this.pointRepository.save(point);
  }

  /**
   * Registra una entrega en el punto y da EcoPuntos al ciudadano.
   * Todo en una transacción: drop-off + libro contable + notificación.
   */
  async registerDropOff(
    input: CreateDropOffInput,
    actor: User,
  ): Promise<DropOff> {
    const { pointId, ...dto } = input;
    const point = await this.findOneWithOperator(pointId);
    if (!actor.roles.includes(ValidRoles.admin)) {
      this.assertOperatesPoint(point, actor);
    }

    const [category] = await this.categoriesService.findByIds([dto.categoryId]);
    if (!point.categories.some((c) => c.id === category.id)) {
      throw new BadRequestException(
        `El punto "${point.name}" no recibe ${category.name.toLowerCase()}`,
      );
    }

    const email = dto.userEmail.trim().toLowerCase();
    const citizen = await this.userRepository.findOneBy({
      email,
      isActive: true,
    });
    if (!citizen) {
      throw new NotFoundException(
        `No hay un usuario activo con correo ${email}`,
      );
    }

    const points = category.pointsReward;
    return this.dropOffRepository.manager.transaction(async (m) => {
      const dropOff = await m.save(
        m.create(DropOff, {
          user: citizen,
          point,
          category,
          quantity: dto.quantity,
          pointsAwarded: points,
          registeredBy: { id: actor.id },
        }),
      );
      if (points > 0) {
        await this.ecoPointsService.award(
          {
            userId: citizen.id,
            amount: points,
            type: EcoPointTransactionType.DROP_OFF,
            description: `Entrega en punto · ${category.name} · ${point.name}`,
            referenceId: dropOff.id,
          },
          m,
        );
        await this.notificationsService.notify(
          {
            userId: citizen.id,
            type: NotificationType.POINTS,
            title: 'Registramos tu entrega',
            body: `Ganaste +${points} EcoPuntos por entregar ${category.name.toLowerCase()} en ${point.name}.`,
            referenceId: dropOff.id,
          },
          m,
        );
      }
      return dropOff;
    });
  }

  /**
   * Utilidad pura (fácil de testear): ¿está abierto en `date` según openingHours?
   * Las horas se interpretan en hora de Cali. Soporta horarios que pasan la
   * medianoche (ej. 20:00–02:00).
   */
  isOpenAt(point: Pick<CollectionPoint, 'openingHours'>, date: Date): boolean {
    const { day, minutes } = localDayAndMinutes(date);
    const yesterday = (day + 6) % 7;
    return (point.openingHours ?? []).some((h: OpeningHour) => {
      const opens = toMinutes(h.opens);
      const closes = toMinutes(h.closes);
      if (opens < closes) {
        return h.day === day && minutes >= opens && minutes < closes;
      }
      // Pasa la medianoche: abierto desde `opens` hoy o hasta `closes` mañana.
      return (
        (h.day === day && minutes >= opens) ||
        (h.day === yesterday && minutes < closes)
      );
    });
  }

  // ---------------------------------------------------------------------------

  /** Puntos que reciben la categoría (slug) sin recortar el join de categorías. */
  private whereAcceptsCategory(
    qb: SelectQueryBuilder<CollectionPoint>,
    slug: string,
  ) {
    qb.andWhere(
      `EXISTS (SELECT 1 FROM collection_point_categories cpc
        JOIN waste_categories wc ON wc.id = cpc."wasteCategoriesId"
        WHERE cpc."collectionPointsId" = p.id AND wc.slug = :categorySlug AND wc."isActive" = true)`,
      { categorySlug: slug.toLowerCase() },
    );
  }

  private async findOneWithOperator(id: string): Promise<CollectionPoint> {
    const point = await this.pointRepository.findOne({
      where: { id, isActive: true },
      relations: { operator: true },
    });
    if (!point)
      throw new NotFoundException('El punto de recolección no existe');
    return point;
  }

  private assertOperatesPoint(point: CollectionPoint, actor: User) {
    if (point.operator?.id !== actor.id) {
      throw new ForbiddenException('Solo puedes gestionar el punto que operas');
    }
  }

  private async findOperator(id: string): Promise<User> {
    const user = await this.usersService.findOneOrFail(id);
    if (!user.roles.includes(ValidRoles.operator)) {
      throw new BadRequestException(
        `${user.fullName} no tiene el rol de operador`,
      );
    }
    return user;
  }
}
