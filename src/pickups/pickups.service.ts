import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { AddressesService } from '../addresses/addresses.service.js';
import { PaginationInput, skipOf } from '../common/dto/pagination.dto.js';
import {
  IPaginated,
  paginate,
} from '../common/interfaces/paginated.interface.js';
import { NotificationType } from '../notifications/enums/notification-type.enum.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { EcoPointsService } from '../rewards/eco-points.service.js';
import { EcoPointTransactionType } from '../rewards/enums/rewards.enums.js';
import { User } from '../users/entities/user.entity.js';
import { ValidRoles } from '../users/enums/valid-roles.enum.js';
import { UsersService } from '../users/users.service.js';
import { WasteCategoriesService } from '../waste-categories/waste-categories.service.js';
import {
  CreatePickupInput,
  PickupsFilterInput,
  UpdatePickupInput,
  UpdatePickupStatusInput,
} from './dto/pickup.inputs.js';
import { PickupStatusLog } from './entities/pickup-status-log.entity.js';
import { Pickup } from './entities/pickup.entity.js';
import { PICKUP_TRANSITIONS, PickupStatus } from './enums/pickup.enums.js';

// maximo de dias hacia adelante para agendar
export const MAX_DAYS_AHEAD = 14;

// zona horaria de cali: "hoy" se calcula aqui, no en UTC
const TIME_ZONE = 'America/Bogota';

// texto de la notificacion al ciudadano por cada estado
const STATUS_MESSAGES: Record<
  PickupStatus,
  (p: Pickup) => { title: string; body: string }
> = {
  [PickupStatus.SCHEDULED]: (p) => ({
    title: 'Recolección agendada',
    body: `Te visitaremos el ${p.scheduledDate} entre ${p.timeSlot}.`,
  }),
  [PickupStatus.ON_THE_WAY]: (p) => ({
    title: 'Tu reciclador va en camino',
    body: `Llegará entre ${p.timeSlot}.`,
  }),
  [PickupStatus.PICKED_UP]: () => ({
    title: 'Recogimos tus residuos',
    body: 'Los llevaremos a un operador autorizado.',
  }),
  [PickupStatus.DELIVERED]: (p) => ({
    title: 'Tus residuos llegaron a un operador autorizado',
    body: `Ganaste +${p.pointsAwarded} EcoPuntos. ¡Gracias por reciclar!`,
  }),
  [PickupStatus.CANCELLED]: (p) => ({
    title: 'Recolección cancelada',
    body: `La recolección del ${p.scheduledDate} fue cancelada.`,
  }),
};

// misma logica del api REST; el admin puede editar y borrar las de cualquiera
@Injectable()
export class PickupsService {
  constructor(
    @InjectRepository(Pickup)
    private readonly pickupRepository: Repository<Pickup>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly addressesService: AddressesService,
    private readonly categoriesService: WasteCategoriesService,
    private readonly usersService: UsersService,
    private readonly ecoPointsService: EcoPointsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async create(input: CreatePickupInput, user: User): Promise<Pickup> {
    this.assertValidDate(input.scheduledDate);

    const categoryIds = input.items.map((i) => i.categoryId);
    if (new Set(categoryIds).size !== categoryIds.length) {
      throw new BadRequestException(
        'No repitas una categoría: indica una sola cantidad por tipo de residuo',
      );
    }

    const address = await this.addressesService.findOneOwned(
      input.addressId,
      user,
    );
    const categories = await this.categoriesService.findByIds(categoryIds);
    const byId = new Map(categories.map((c) => [c.id, c]));

    const id = await this.dataSource.transaction(async (m) => {
      const pickup = m.create(Pickup, {
        user: { id: user.id },
        address,
        addressLine: address.line,
        scheduledDate: input.scheduledDate,
        timeSlot: input.timeSlot,
        notes: input.notes ?? null,
        status: PickupStatus.SCHEDULED,
        items: input.items.map((i) => ({
          category: byId.get(i.categoryId),
          quantity: i.quantity,
        })),
        statusHistory: [
          {
            status: PickupStatus.SCHEDULED,
            note: 'Recolección agendada',
            changedBy: { id: user.id },
          },
        ],
      });
      const saved = await m.save(pickup);
      await this.notifyStatus(saved, user.id, m);
      return saved.id;
    });

    return this.loadOrFail(id);
  }

  async findAll(
    { status }: PickupsFilterInput,
    pagination: PaginationInput,
    user: User,
  ): Promise<IPaginated<Pickup>> {
    const { page, limit } = pagination;
    const base = status ? { status } : {};
    let where;
    if (this.isAdmin(user)) {
      where = base;
    } else if (user.roles.includes(ValidRoles.operator)) {
      // el operador ve las que tiene asignadas (y las suyas como ciudadano)
      where = [
        { ...base, operator: { id: user.id } },
        { ...base, user: { id: user.id } },
      ];
    } else {
      where = { ...base, user: { id: user.id } };
    }

    const [data, total] = await this.pickupRepository.findAndCount({
      where,
      // admin y operador necesitan saber de quien es cada recoleccion
      relations: { operator: true, user: true },
      order: { scheduledDate: 'DESC', createdAt: 'DESC' },
      skip: skipOf(pagination),
      take: limit,
    });
    return paginate(data, total, page, limit);
  }

  // incluye statusHistory ordenado por fecha (pantalla de seguimiento)
  async findOne(id: string, user: User): Promise<Pickup> {
    const pickup = await this.loadOrFail(id);
    const canSee =
      this.isAdmin(user) ||
      pickup.user.id === user.id ||
      pickup.operator?.id === user.id;
    // 404 (y no 403) para no revelar que la recoleccion existe
    if (!canSee) throw new NotFoundException(`Recolección ${id} no encontrada`);
    return pickup;
  }

  // solo mientras esta agendada (todavia no ha salido el reciclador)
  async update(
    id: string,
    input: UpdatePickupInput,
    user: User,
  ): Promise<Pickup> {
    const pickup = await this.loadOrFail(id);
    const isOwner = pickup.user.id === user.id;
    if (!isOwner && !this.isAdmin(user)) {
      throw new NotFoundException(`Recolección ${id} no encontrada`);
    }
    if (pickup.status !== PickupStatus.SCHEDULED) {
      throw new BadRequestException(
        'Solo se puede modificar una recolección que aún no ha salido',
      );
    }
    if (input.scheduledDate) this.assertValidDate(input.scheduledDate);

    const changes: Partial<
      Pick<Pickup, 'scheduledDate' | 'timeSlot' | 'notes'>
    > = {};
    if (input.scheduledDate) changes.scheduledDate = input.scheduledDate;
    if (input.timeSlot) changes.timeSlot = input.timeSlot;
    if (input.notes !== undefined) changes.notes = input.notes;
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('No enviaste ningún cambio');
    }

    await this.dataSource.transaction(async (m) => {
      await m.update(Pickup, { id }, changes);
      const updated = Object.assign(new Pickup(), pickup, changes);
      await this.notificationsService.notify(
        {
          userId: pickup.user.id,
          type: NotificationType.PICKUP_STATUS,
          title: isOwner
            ? 'Recolección reagendada'
            : 'El administrador modificó tu recolección',
          body: `Te visitaremos el ${updated.scheduledDate} entre ${updated.timeSlot}.`,
          referenceId: id,
        },
        m,
      );
    });
    return this.loadOrFail(id);
  }

  // el dueno solo borra si esta agendada o cancelada, el admin siempre
  async remove(id: string, user: User): Promise<Pickup> {
    const pickup = await this.loadOrFail(id);
    if (!this.isAdmin(user)) {
      if (pickup.user.id !== user.id) {
        throw new NotFoundException(`Recolección ${id} no encontrada`);
      }
      if (
        pickup.status !== PickupStatus.SCHEDULED &&
        pickup.status !== PickupStatus.CANCELLED
      ) {
        throw new BadRequestException(
          'Solo puedes eliminar una recolección agendada o cancelada',
        );
      }
    }
    const removed = Object.assign(new Pickup(), pickup);
    // items y statusHistory se borran en cascada (onDelete: 'CASCADE')
    await this.pickupRepository.delete({ id });
    return removed;
  }

  async updateStatus(
    id: string,
    input: UpdatePickupStatusInput,
    actor: User,
  ): Promise<Pickup> {
    const pickup = await this.loadOrFail(id);
    if (!this.isAdmin(actor) && pickup.operator?.id !== actor.id) {
      throw new ForbiddenException(
        'Solo el operador asignado puede actualizar esta recolección',
      );
    }
    return this.changeStatus(pickup, input.status, actor, input.note);
  }

  async assignOperator(id: string, operatorId: string): Promise<Pickup> {
    const pickup = await this.loadOrFail(id);
    if (
      pickup.status === PickupStatus.DELIVERED ||
      pickup.status === PickupStatus.CANCELLED
    ) {
      throw new BadRequestException(
        'No se puede asignar operador a una recolección finalizada',
      );
    }

    const operator = await this.usersService.findOneOrFail(operatorId);
    if (!operator.roles.includes(ValidRoles.operator)) {
      throw new BadRequestException('El usuario no tiene rol operator');
    }
    if (!operator.isActive) {
      throw new BadRequestException('El operador está inactivo');
    }

    await this.dataSource.transaction(async (m) => {
      await m.update(Pickup, { id }, { operator: { id: operator.id } });
      await this.notificationsService.notify(
        {
          userId: pickup.user.id,
          type: NotificationType.PICKUP_STATUS,
          title: 'Ya tienes reciclador asignado',
          body: `${operator.fullName} hará tu recolección del ${pickup.scheduledDate}.`,
          referenceId: id,
        },
        m,
      );
    });
    return this.loadOrFail(id);
  }

  // dice si se puede pasar de un estado a otro
  canTransition(from: PickupStatus, to: PickupStatus): boolean {
    return PICKUP_TRANSITIONS[from].includes(to);
  }

  // unico lugar donde cambia el estado: valida, da puntos, guarda historial y notifica
  private async changeStatus(
    pickup: Pickup,
    to: PickupStatus,
    actor: User,
    note?: string,
  ): Promise<Pickup> {
    if (!this.canTransition(pickup.status, to)) {
      throw new BadRequestException(
        `No se puede pasar de ${pickup.status} a ${to}`,
      );
    }

    await this.dataSource.transaction(async (m) => {
      const changes: { status: PickupStatus; pointsAwarded?: number } = {
        status: to,
      };

      if (to === PickupStatus.DELIVERED) {
        const points = pickup.items.reduce(
          (sum, item) => sum + item.category.pointsReward,
          0,
        );
        changes.pointsAwarded = points;
        if (points > 0) {
          const names = pickup.items.map((i) => i.category.name).join(', ');
          await this.ecoPointsService.award(
            {
              userId: pickup.user.id,
              amount: points,
              type: EcoPointTransactionType.PICKUP,
              description: `Recolección a domicilio · ${names}`,
              referenceId: pickup.id,
            },
            m,
          );
        }
      }

      await m.update(Pickup, { id: pickup.id }, changes);
      await m.save(
        m.create(PickupStatusLog, {
          pickup: { id: pickup.id },
          status: to,
          note: note ?? null,
          changedBy: { id: actor.id },
        }),
      );
      await this.notifyStatus(
        Object.assign(new Pickup(), pickup, changes),
        pickup.user.id,
        m,
      );
    });

    return this.loadOrFail(pickup.id);
  }

  private notifyStatus(pickup: Pickup, userId: string, m: EntityManager) {
    const { title, body } = STATUS_MESSAGES[pickup.status](pickup);
    return this.notificationsService.notify(
      {
        userId,
        type:
          pickup.status === PickupStatus.DELIVERED
            ? NotificationType.POINTS
            : NotificationType.PICKUP_STATUS,
        title,
        body,
        referenceId: pickup.id,
      },
      m,
    );
  }

  private async loadOrFail(id: string): Promise<Pickup> {
    const pickup = await this.pickupRepository.findOne({
      where: { id },
      relations: { user: true, operator: true, statusHistory: true },
      order: { statusHistory: { createdAt: 'ASC' } },
    });
    if (!pickup) throw new NotFoundException(`Recolección ${id} no encontrada`);
    return pickup;
  }

  private isAdmin(user: User) {
    return user.roles.includes(ValidRoles.admin);
  }

  // hoy (hora de cali) <= fecha <= hoy + 14 dias, fechas como YYYY-MM-DD
  private assertValidDate(date: string) {
    const today = todayInCali();
    const max = addDays(today, MAX_DAYS_AHEAD);
    if (date < today) {
      throw new BadRequestException('La fecha no puede estar en el pasado');
    }
    if (date > max) {
      throw new BadRequestException(
        `Solo se puede agendar con máximo ${MAX_DAYS_AHEAD} días de anticipación`,
      );
    }
  }
}

// fecha de hoy en cali como YYYY-MM-DD
export function todayInCali(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

// suma dias a una fecha YYYY-MM-DD
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
