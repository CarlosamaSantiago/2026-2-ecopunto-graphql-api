import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { DataSource, EntityManager } from 'typeorm';
import { Address } from '../addresses/entities/address.entity.js';
import { CollectionPoint } from '../collection-points/entities/collection-point.entity.js';
import { Notification } from '../notifications/entities/notification.entity.js';
import { NotificationType } from '../notifications/enums/notification-type.enum.js';
import { Pickup } from '../pickups/entities/pickup.entity.js';
import {
  PickupQuantity,
  PickupStatus,
  TimeSlot,
} from '../pickups/enums/pickup.enums.js';
import { addDays, todayInCali } from '../pickups/pickups.service.js';
import { EcoPointTransaction } from '../rewards/entities/eco-point-transaction.entity.js';
import { Reward } from '../rewards/entities/reward.entity.js';
import { EcoPointTransactionType } from '../rewards/enums/rewards.enums.js';
import { User } from '../users/entities/user.entity.js';
import { WasteCategory } from '../waste-categories/entities/waste-category.entity.js';
import {
  SEED_FALLBACK_ADDRESS_LINE,
  SEED_PASSWORD,
  SEED_WELCOME_BONUS,
  seedCamilaAddresses,
  seedCategories,
  seedCollectionPoints,
  seedRewards,
  seedUsers,
} from './data/seed.data.js';

/**
 * 👤 Dueño: Santiago (cada quien agrega el seed de SUS módulos).
 *
 * Borra TODO y vuelve a cargar los datos iniciales. Idempotente: se puede
 * correr las veces que quieran.
 */
@Injectable()
export class SeedService {
  private readonly logger = new Logger(SeedService.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async run() {
    await this.dataSource.transaction(async (manager) => {
      await this.truncateAll(manager);
      const users = await this.seedUsers(manager);
      const categories = await this.seedCategories(manager);

      // ANTES de los datos demo de pickups: usan la dirección de Camila
      await this.seedCollectionPoints(manager, categories, users);
      await this.seedAddresses(manager, users);
      // TODO(María José): await this.seedRewards(manager) + pickups/notificaciones demo
      await this.seedRewards(manager);
      await this.seedPickupsDemo(manager, users, categories);
    });

    this.logger.log('Seed ejecutado ✅');
    return {
      message: 'Seed ejecutado',
      credentials: seedUsers.map((u) => ({
        email: u.email,
        password: SEED_PASSWORD,
        roles: u.roles,
      })),
    };
  }

  private async truncateAll(manager: EntityManager) {
    const tables = this.dataSource.entityMetadatas
      .map((m) => `"${m.tableName}"`)
      .join(', ');
    await manager.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
  }

  private async seedUsers(manager: EntityManager) {
    const hash = bcrypt.hashSync(SEED_PASSWORD, 10);
    const users = seedUsers.map((u) =>
      manager.create(User, { ...u, password: hash }),
    );
    return manager.save(users);
  }

  private async seedCategories(manager: EntityManager) {
    const categories = seedCategories.map((c) =>
      manager.create(WasteCategory, c),
    );
    return manager.save(categories);
  }

  // ---------- 👤 Joshua: puntos de recolección y direcciones ----------

  private seedCollectionPoints(
    manager: EntityManager,
    categories: WasteCategory[],
    users: User[],
  ) {
    const points = seedCollectionPoints.map(
      ({ categories: slugs, operatorEmail, ...data }) =>
        manager.create(CollectionPoint, {
          ...data,
          categories: categories.filter((c) => slugs.includes(c.slug)),
          operator: operatorEmail
            ? users.find((u) => u.email === operatorEmail)
            : null,
        }),
    );
    return manager.save(points);
  }

  private seedAddresses(manager: EntityManager, users: User[]) {
    const camila = users.find((u) => u.email === 'camila@ecopunto.co')!;
    return manager.save(
      seedCamilaAddresses.map((a) =>
        manager.create(Address, { ...a, user: camila }),
      ),
    );
  }

  // recompensas, recolecciones y notificaciones de prueba

  private seedRewards(manager: EntityManager) {
    return manager.save(seedRewards.map((r) => manager.create(Reward, r)));
  }

  // camila: una recoleccion entregada hace 3 dias y otra agendada en 2 dias
  // con el operador asignado, para mostrar los estados en vivo
  private async seedPickupsDemo(
    manager: EntityManager,
    users: User[],
    categories: WasteCategory[],
  ) {
    const camila = users.find((u) => u.email === 'camila@ecopunto.co')!;
    const operator = users.find((u) => u.email === 'operador@ecopunto.co')!;
    const cat = (slug: string) => categories.find((c) => c.slug === slug)!;

    const address = await manager.findOne(Address, {
      where: { user: { id: camila.id } },
      order: { isDefault: 'DESC' },
    });
    const addressLine = address?.line ?? SEED_FALLBACK_ADDRESS_LINE;
    const today = todayInCali();
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

    // 1) recoleccion entregada
    const deliveredItems = [cat('pilas'), cat('aceite')];
    const points = deliveredItems.reduce((s, c) => s + c.pointsReward, 0);
    const delivered = await manager.save(
      manager.create(Pickup, {
        user: camila,
        address,
        addressLine,
        operator,
        scheduledDate: addDays(today, -3),
        timeSlot: TimeSlot.MORNING_LATE,
        status: PickupStatus.DELIVERED,
        pointsAwarded: points,
        items: [
          { category: cat('pilas'), quantity: PickupQuantity.ONE_BAG },
          { category: cat('aceite'), quantity: PickupQuantity.TWO_THREE_BAGS },
        ],
        statusHistory: [
          {
            status: PickupStatus.SCHEDULED,
            note: 'Recolección agendada',
            changedBy: camila,
            createdAt: daysAgo(5),
          },
          {
            status: PickupStatus.ON_THE_WAY,
            changedBy: operator,
            createdAt: daysAgo(3),
          },
          {
            status: PickupStatus.PICKED_UP,
            changedBy: operator,
            createdAt: daysAgo(3),
          },
          {
            status: PickupStatus.DELIVERED,
            note: 'Entregado en EcoAcopio San Fernando',
            changedBy: operator,
            createdAt: daysAgo(3),
          },
        ],
      }),
    );

    // 2) recoleccion agendada y asignada
    const scheduled = await manager.save(
      manager.create(Pickup, {
        user: camila,
        address,
        addressLine,
        operator,
        scheduledDate: addDays(today, 2),
        timeSlot: TimeSlot.AFTERNOON_EARLY,
        notes: 'Dejar en portería, preguntar por Camila',
        status: PickupStatus.SCHEDULED,
        items: [
          { category: cat('electronicos'), quantity: PickupQuantity.ONE_BAG },
        ],
        statusHistory: [
          {
            status: PickupStatus.SCHEDULED,
            note: 'Recolección agendada',
            changedBy: camila,
          },
        ],
      }),
    );

    // 3) los puntos del usuario = suma de sus movimientos
    await manager.save([
      manager.create(EcoPointTransaction, {
        user: camila,
        amount: SEED_WELCOME_BONUS,
        type: EcoPointTransactionType.ADJUSTMENT,
        description: 'Bono de bienvenida EcoPunto',
        createdAt: daysAgo(10),
      }),
      manager.create(EcoPointTransaction, {
        user: camila,
        amount: points,
        type: EcoPointTransactionType.PICKUP,
        description: 'Recolección a domicilio · Pilas, Aceite de cocina usado',
        referenceId: delivered.id,
        createdAt: daysAgo(3),
      }),
    ]);
    await manager.update(
      User,
      { id: camila.id },
      { ecoPoints: SEED_WELCOME_BONUS + points },
    );

    // 4) notificaciones de la campana
    const notify = (
      type: NotificationType,
      title: string,
      body: string,
      referenceId: string | null,
      isRead = false,
    ) =>
      manager.create(Notification, {
        user: camila,
        type,
        title,
        body,
        referenceId,
        isRead,
      });
    await manager.save([
      notify(
        NotificationType.SYSTEM,
        '¡Bienvenida a EcoPunto!',
        `Te regalamos ${SEED_WELCOME_BONUS} EcoPuntos para empezar.`,
        null,
        true,
      ),
      notify(
        NotificationType.POINTS,
        'Tus residuos llegaron a un operador autorizado',
        `Ganaste +${points} EcoPuntos. ¡Gracias por reciclar!`,
        delivered.id,
        true,
      ),
      notify(
        NotificationType.PICKUP_STATUS,
        'Ya tienes reciclador asignado',
        `${operator.fullName} hará tu recolección del ${scheduled.scheduledDate}.`,
        scheduled.id,
      ),
    ]);

    this.logger.log(
      `Demo de Camila: 2 recolecciones, ${SEED_WELCOME_BONUS + points} EcoPuntos`,
    );
  }
}
