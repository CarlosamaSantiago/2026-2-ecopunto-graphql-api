import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { PaginationInput, skipOf } from '../common/dto/pagination.dto.js';
import {
  IPaginated,
  paginate,
} from '../common/interfaces/paginated.interface.js';
import { User } from '../users/entities/user.entity.js';
import { EcoLevel } from './dto/reward.inputs.js';
import { EcoPointTransaction } from './entities/eco-point-transaction.entity.js';
import { ECO_LEVELS, EcoPointTransactionType } from './enums/rewards.enums.js';

// datos de un movimiento de puntos (amount siempre positivo)
export interface AwardPointsInput {
  userId: string;
  amount: number;
  type: EcoPointTransactionType;
  description: string;
  referenceId?: string;
}

// unico lugar donde se mueven ecopuntos (lo usan pickups, puntos y rewards)
@Injectable()
export class EcoPointsService {
  constructor(
    @InjectRepository(EcoPointTransaction)
    private readonly txRepository: Repository<EcoPointTransaction>,
  ) {}

  // suma puntos
  async award(
    input: AwardPointsInput,
    manager?: EntityManager,
  ): Promise<EcoPointTransaction> {
    this.assertPositive(input.amount);
    return this.inTransaction(manager, (m) =>
      this.move(m, input, input.amount),
    );
  }

  // resta puntos, 400 si no alcanza el saldo
  async spend(
    input: AwardPointsInput,
    manager?: EntityManager,
  ): Promise<EcoPointTransaction> {
    this.assertPositive(input.amount);
    return this.inTransaction(manager, (m) =>
      this.move(m, input, -input.amount),
    );
  }

  // historial de movimientos, el mas reciente primero
  async findTransactions(
    user: User,
    pagination: PaginationInput,
  ): Promise<IPaginated<EcoPointTransaction>> {
    const { page, limit } = pagination;
    const [data, total] = await this.txRepository.findAndCount({
      where: { user: { id: user.id } },
      order: { createdAt: 'DESC' },
      skip: skipOf(pagination),
      take: limit,
    });
    return paginate(data, total, page, limit);
  }

  // nivel actual y cuanto falta para el siguiente
  getLevel(points: number): EcoLevel {
    const index = ECO_LEVELS.findLastIndex((l) => points >= l.minPoints);
    const current = ECO_LEVELS[Math.max(index, 0)];
    const next = ECO_LEVELS[index + 1] ?? null;
    return {
      name: current.name,
      next: next?.name ?? null,
      pointsToNext: next ? next.minPoints - points : 0,
    };
  }

  // la cantidad tiene que ser un entero mayor que 0
  private assertPositive(amount: number) {
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new BadRequestException(
        'La cantidad de EcoPuntos debe ser un entero positivo',
      );
    }
  }

  // usa la transaccion de quien llama o abre una nueva
  private inTransaction<T>(
    manager: EntityManager | undefined,
    work: (m: EntityManager) => Promise<T>,
  ): Promise<T> {
    return manager
      ? work(manager)
      : this.txRepository.manager.transaction(work);
  }

  // cambia el saldo y guarda el movimiento en el libro contable
  private async move(
    m: EntityManager,
    input: AwardPointsInput,
    delta: number,
  ): Promise<EcoPointTransaction> {
    // bloquea la fila del usuario para que dos canjes no gasten el mismo saldo
    const user = await m.findOne(User, {
      where: { id: input.userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!user) throw new NotFoundException(`Usuario ${input.userId} no existe`);

    // no puede quedar en negativo
    if (user.ecoPoints + delta < 0) {
      throw new BadRequestException(
        `EcoPuntos insuficientes: tienes ${user.ecoPoints} y necesitas ${-delta}`,
      );
    }

    // nuevo saldo
    await m.update(
      User,
      { id: user.id },
      { ecoPoints: user.ecoPoints + delta },
    );

    // movimiento (+ si gana, - si gasta)
    const tx = m.create(EcoPointTransaction, {
      user: { id: user.id },
      amount: delta,
      type: input.type,
      description: input.description,
      referenceId: input.referenceId ?? null,
    });
    return m.save(tx);
  }
}
