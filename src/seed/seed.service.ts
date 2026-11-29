import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { DataSource, EntityManager } from 'typeorm';
import { Address } from '../addresses/entities/address.entity.js';
import { CollectionPoint } from '../collection-points/entities/collection-point.entity.js';
import { User } from '../users/entities/user.entity.js';
import { WasteCategory } from '../waste-categories/entities/waste-category.entity.js';
import {
  SEED_PASSWORD,
  seedCamilaAddresses,
  seedCategories,
  seedCollectionPoints,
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
}
