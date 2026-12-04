import { User } from '../users/entities/user.entity.js';
import { EcoPointsService } from './eco-points.service.js';
import { RewardsResolver } from './rewards.resolver.js';
import { RewardsService } from './rewards.service.js';

describe('RewardsResolver', () => {
  const rewards = {
    findAll: vi.fn().mockResolvedValue('findAll'),
    getSummary: vi.fn().mockResolvedValue('summary'),
    findMyRedemptions: vi.fn().mockResolvedValue('mine'),
    redeem: vi.fn().mockResolvedValue('redeem'),
    create: vi.fn().mockResolvedValue('create'),
    update: vi.fn().mockResolvedValue('update'),
    remove: vi.fn().mockResolvedValue('remove'),
  };
  const ecoPoints = { findTransactions: vi.fn().mockResolvedValue('history') };
  const resolver = new RewardsResolver(
    rewards as unknown as RewardsService,
    ecoPoints as unknown as EcoPointsService,
  );
  const user = { id: 'c1' } as User;

  it('delega cada operación al service', async () => {
    await expect(resolver.rewards()).resolves.toBe('findAll');
    await expect(resolver.myRewardsSummary(user)).resolves.toBe('summary');
    const pagination = { page: 1, limit: 10 };
    await expect(resolver.myPointTransactions(user, pagination)).resolves.toBe(
      'history',
    );
    await expect(resolver.myRedemptions(user)).resolves.toBe('mine');
    await expect(resolver.redeemReward('r1', user)).resolves.toBe('redeem');
    await expect(resolver.createReward({} as never)).resolves.toBe('create');
    await expect(resolver.updateReward('r1', {})).resolves.toBe('update');
    await expect(resolver.removeReward('r1')).resolves.toBe('remove');
  });
});
