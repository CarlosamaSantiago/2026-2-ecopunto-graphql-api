import { Test } from '@nestjs/testing';
import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import type { GraphQLSchema } from 'graphql';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AddressesResolver } from '../../addresses/addresses.resolver.js';
import { AuthResolver } from '../../auth/auth.resolver.js';
import { CollectionPointsResolver } from '../../collection-points/collection-points.resolver.js';
import { NotificationsResolver } from '../../notifications/notifications.resolver.js';
import { PickupsResolver } from '../../pickups/pickups.resolver.js';
import { RewardsResolver } from '../../rewards/rewards.resolver.js';
import { SeedResolver } from '../../seed/seed.resolver.js';
import { UsersResolver } from '../../users/users.resolver.js';
import { WasteCategoriesResolver } from '../../waste-categories/waste-categories.resolver.js';

/**
 * Arma el schema code-first con todos los resolvers, igual que al arrancar
 * la app, y lo compara con src/schema.gql. Si alguien cambia un resolver o
 * un input y no regenera el schema, esta prueba lo avisa.
 */
describe('schema GraphQL', () => {
  let schema: GraphQLSchema;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [GraphQLSchemaBuilderModule],
    }).compile();
    schema = await moduleRef
      .get(GraphQLSchemaFactory)
      .create([
        AuthResolver,
        UsersResolver,
        WasteCategoriesResolver,
        CollectionPointsResolver,
        AddressesResolver,
        PickupsResolver,
        RewardsResolver,
        NotificationsResolver,
        SeedResolver,
      ]);
  });

  it('expone las operaciones de todos los módulos', () => {
    const queries = Object.keys(schema.getQueryType()!.getFields());
    const mutations = Object.keys(schema.getMutationType()!.getFields());
    expect(queries).toEqual(
      expect.arrayContaining([
        'me',
        'users',
        'pickups',
        'rewards',
        'nearbyCollectionPoints',
      ]),
    );
    expect(mutations).toEqual(
      expect.arrayContaining([
        'login',
        'register',
        'logout',
        'createUser',
        'createPickup',
        'redeemReward',
        'executeSeed',
      ]),
    );
  });

  it('coincide con src/schema.gql (no hay que editarlo a mano)', () => {
    const file = readFileSync(join(process.cwd(), 'src/schema.gql'), 'utf8');
    const enFile = [...file.matchAll(/^(?:type|input|enum) (\w+)/gm)]
      .map((m) => m[1])
      .sort();
    // tipos propios del schema armado (sin los internos __* ni los escalares)
    const armados = Object.values(schema.getTypeMap())
      .filter(
        (t) =>
          !t.name.startsWith('__') && ('getFields' in t || 'getValues' in t),
      )
      .map((t) => t.name)
      .sort();
    expect(armados).toEqual(enFile);
  });
});
