import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { randomInt } from 'node:crypto';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { DropOff } from '../collection-points/entities/drop-off.entity.js';
import { NotificationType } from '../notifications/enums/notification-type.enum.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { Pickup } from '../pickups/entities/pickup.entity.js';
import { PickupStatus } from '../pickups/enums/pickup.enums.js';
import { User } from '../users/entities/user.entity.js';
import {
  CreateRewardInput,
  RewardsSummary,
  UpdateRewardInput,
} from './dto/reward.inputs.js';
import { EcoPointsService } from './eco-points.service.js';
import { Redemption } from './entities/redemption.entity.js';
import { Reward } from './entities/reward.entity.js';
import {
  BAGS_PER_PICKUP_QUANTITY,
  EcoPointTransactionType,
  REDEMPTION_CODE_ALPHABET,
  UNITS_PER_BAG,
  WATER_LITERS_PER_OIL_LITER,
} from './enums/rewards.enums.js';

// genera un codigo tipo ECO-7F3K-91QZ
export function generateRedemptionCode(): string {
  const block = () =>
    Array.from(
      { length: 4 },
      () =>
        REDEMPTION_CODE_ALPHABET[randomInt(REDEMPTION_CODE_ALPHABET.length)],
    ).join('');
  return `ECO-${block()}-${block()}`;
}

@Injectable()
export class RewardsService {
  constructor(
    @InjectRepository(Reward)
    private readonly rewardRepository: Repository<Reward>,
    @InjectRepository(Redemption)
    private readonly redemptionRepository: Repository<Redemption>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly ecoPointsService: EcoPointsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  // catalogo activo, ordenado por costo
  findAll(): Promise<Reward[]> {
    return this.rewardRepository.find({
      where: { isActive: true },
      order: { cost: 'ASC' },
    });
  }

  create(input: CreateRewardInput): Promise<Reward> {
    return this.rewardRepository.save(this.rewardRepository.create(input));
  }

  async update(id: string, input: UpdateRewardInput): Promise<Reward> {
    const reward = await this.rewardRepository.preload(
      Object.assign({ id }, input),
    );
    if (!reward) throw new NotFoundException(`Cupón ${id} no encontrado`);
    return this.rewardRepository.save(reward);
  }

  // soft delete: los canjes viejos siguen apuntando al cupon
  async remove(id: string): Promise<Reward> {
    const reward = await this.rewardRepository.findOneBy({ id });
    if (!reward) throw new NotFoundException(`Cupón ${id} no encontrado`);
    reward.isActive = false;
    return this.rewardRepository.save(reward);
  }

  // canjear: valida stock y saldo, descuenta puntos y genera el codigo
  async redeem(rewardId: string, user: User): Promise<Redemption> {
    return this.dataSource.transaction(async (m) => {
      // bloqueo para que dos personas no se lleven la ultima unidad
      const reward = await m.findOne(Reward, {
        where: { id: rewardId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!reward || !reward.isActive) {
        throw new NotFoundException(`Cupón ${rewardId} no encontrado`);
      }
      const hasStock = reward.stock !== null && reward.stock !== undefined;
      if (hasStock && reward.stock! <= 0) {
        throw new BadRequestException('Este cupón está agotado');
      }

      const redemption = await m.save(
        m.create(Redemption, {
          user: { id: user.id },
          reward,
          cost: reward.cost,
          code: await this.uniqueCode(m),
        }),
      );

      await this.ecoPointsService.spend(
        {
          userId: user.id,
          amount: reward.cost,
          type: EcoPointTransactionType.REDEMPTION,
          description: `Canje · ${reward.title}`,
          referenceId: redemption.id,
        },
        m,
      );

      if (hasStock) {
        await m.update(Reward, { id: reward.id }, { stock: reward.stock! - 1 });
      }

      await this.notificationsService.notify(
        {
          userId: user.id,
          type: NotificationType.REWARD,
          title: 'Canjeaste tu cupón',
          body: `${reward.title}: muestra el código ${redemption.code} en el comercio.`,
          referenceId: redemption.id,
        },
        m,
      );

      return redemption;
    });
  }

  findMyRedemptions(user: User): Promise<Redemption[]> {
    return this.redemptionRepository.find({
      where: { user: { id: user.id } },
      order: { createdAt: 'DESC' },
    });
  }

  // saldo + nivel + impacto (pickups DELIVERED + drop-offs) + contadores del perfil
  async getSummary(user: User): Promise<RewardsSummary> {
    const [fresh, pickups, dropOffs, coupons] = await Promise.all([
      this.dataSource.getRepository(User).findOne({
        where: { id: user.id },
        select: { id: true, ecoPoints: true },
      }),
      this.dataSource.getRepository(Pickup).find({
        where: { user: { id: user.id }, status: PickupStatus.DELIVERED },
      }),
      this.dataSource.getRepository(DropOff).find({
        where: { user: { id: user.id } },
        relations: { point: true },
      }),
      this.redemptionRepository.count({ where: { user: { id: user.id } } }),
    ]);

    const totals: Record<string, number> = {};
    const add = (slug: string, qty: number) => {
      totals[slug] = (totals[slug] ?? 0) + qty;
    };
    for (const pickup of pickups) {
      for (const item of pickup.items) {
        const bags = BAGS_PER_PICKUP_QUANTITY[item.quantity] ?? 1;
        add(
          item.category.slug,
          bags * (UNITS_PER_BAG[item.category.slug] ?? 1),
        );
      }
    }
    for (const dropOff of dropOffs) {
      add(dropOff.category.slug, Number(dropOff.quantity));
    }

    const oilLiters = Math.round(totals['aceite'] ?? 0);
    const ecoPoints = fresh?.ecoPoints ?? user.ecoPoints;

    return {
      ecoPoints,
      level: this.ecoPointsService.getLevel(ecoPoints),
      impact: {
        batteries: Math.round(totals['pilas'] ?? 0),
        oilLiters,
        electronics: Math.round(totals['electronicos'] ?? 0),
        waterProtectedLiters: oilLiters * WATER_LITERS_PER_OIL_LITER,
      },
      stats: {
        pickups: pickups.length,
        pointsVisited: new Set(dropOffs.map((d) => d.point?.id)).size,
        coupons,
      },
    };
  }

  // reintenta si (muy rara vez) el codigo ya existe
  private async uniqueCode(m: EntityManager, attempts = 5): Promise<string> {
    for (let i = 0; i < attempts; i++) {
      const code = generateRedemptionCode();
      if (!(await m.exists(Redemption, { where: { code } }))) return code;
    }
    throw new ConflictException(
      'No se pudo generar el código, intenta de nuevo',
    );
  }
}
