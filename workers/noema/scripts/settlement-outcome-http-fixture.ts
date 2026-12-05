/** Test bundle only. Synthetic economics are not a full gameplay setup. */
import worker from '../src/index';
import { NoemaWorldDO } from '../src/world-do';
import { applyWorldCommand } from '../src/world-actions';
import { fixtureWorld, WORLD } from '../test/agent-http-world-fixture';

export class SettlementOutcomeFixtureDO {
  private actual: NoemaWorldDO;

  constructor(private state: DurableObjectState, env: any) {
    this.actual = new NoemaWorldDO(state, env);
  }

  async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    if (path === '/__settlement_seed') {
      const actors: any[] = await request.json();
      const world: any = fixtureWorld();
      world.cycle = 20;
      for (const principal of actors) {
        const result = await applyWorldCommand(world, principal, {
          request_id: `seed.${principal.player_id}`,
          command: 'ENTER_WORLD',
          arguments: {},
        }, async () => true);
        if (!result.ok) throw Error('synthetic entry failed');
      }
      const [poster, a, b] = actors;
      world.organizations['org.http-outcome'] = {
        org_id: 'org.http-outcome', name: 'HTTP outcome',
        charter: 'Synthetic local acceptance', status: 'ACTIVE',
        creator_id: poster.player_id,
        members: [{ agent_id: poster.player_id, role: 'founder' }],
        created_cycle: 1,
        treasury: { attention: 0, compute: 0, energy: 20, influence: 0, storage: 60 },
        offices: {},
      };
      world.players[poster.player_id].budgets.compute = 20;
      for (const principal of [a, b]) {
        const player = world.players[principal.player_id];
        player.budgets.storage = 12;
        player.budgets.energy = 10;
        player.material_lots = [{ material: 'FERROUS_ORE', grade: 'SOUND', amount: 4 }];
      }
      const post = await applyWorldCommand(world, poster, {
        request_id: 'seed.post', command: 'COMMIT',
        arguments: {
          operation: 'CONTRACT_POST', org_id: 'org.http-outcome',
          contract_kind: 'DELIVER_LOT', target_material: 'FERROUS_ORE', target_count: 2,
          reward_resource: 'energy', reward_amount: 6,
        },
      }, async () => true);
      if (!post.ok) throw Error('synthetic contract failed');
      await this.state.storage.put({
        world,
        world_meta: {
          status: 'ACTIVE', genesis_id: 'genesis.http-outcome',
          config_frozen: true, settlement_health: 'HEALTHY',
        },
      });
      return Response.json(world);
    }
    if (path === '/__settlement_meta') {
      return Response.json(await this.state.storage.get('world_meta'));
    }
    if (path === '/__settlement_snapshot') {
      return Response.json(await this.state.storage.get('world'));
    }
    return this.actual.fetch(request);
  }
}

export default {
  fetch(request: Request, env: any) {
    if (new URL(request.url).pathname.startsWith('/__settlement_')) {
      return env.WORLD_DO.get(env.WORLD_DO.idFromName(WORLD)).fetch(request);
    }
    return worker.fetch(request, env);
  },
};
