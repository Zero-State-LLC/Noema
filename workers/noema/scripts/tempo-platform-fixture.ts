/** Private offline bundle only. Never referenced by wrangler or production routing. */
import worker from '../src/index';
import { NoemaWorldDO } from '../src/world-do';
import { applyWorldCommand } from '../src/world-actions';
import { canonicalWorldState } from '../src/canonical-state';
import type { WorldRuntime } from '../src/world-actions';
import { pinPlayerTempo } from '../src/player-tempo';
import { fixtureWorld, WORLD } from '../test/agent-http-world-fixture';

export class TempoPlatformFixtureDO {
  private actual: NoemaWorldDO;
  constructor(private state: DurableObjectState, env: any) {
    this.actual = new NoemaWorldDO(state, env);
  }
  async alarm() {
    const started = Date.now();
    const before: any = await this.state.storage.get('world');
    await this.actual.alarm();
    const after: any = await this.state.storage.get('world');
    const receipts: any[] = await this.state.storage.get('fixture_alarm_receipts') || [];
    receipts.push({ started, finished: Date.now(), before_cycle: before?.cycle,
      after_cycle: after?.cycle, before_sequence: before?.sequence, after_sequence: after?.sequence });
    await this.state.storage.put('fixture_alarm_receipts', receipts.slice(-8));
  }
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    return this.actual.webSocketMessage(ws, message);
  }
  async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    if (path === '/__tempo_seed') {
      const actors: any[] = await request.json();
      const world = fixtureWorld();
      for (const actor of actors) {
        const result = await applyWorldCommand(world, actor, {
          request_id: `seed.${actor.player_id}`, command: 'ENTER_WORLD', arguments: {},
        }, async () => true);
        if (!result.ok) throw Error('fixture entry failed');
      }
      const pin = pinPlayerTempo(world, { mode: 'OBSERVED_LIVE', now: Date.now(), reason: 'offline platform fixture' });
      if (!pin.ok) throw Error('fixture pin failed');
      await this.state.storage.put({ world, world_meta: { status: 'ACTIVE',
        genesis_id: 'genesis.tempo-platform', config_frozen: true, settlement_health: 'HEALTHY',
        revision: 0, writer_generation: 'do.1' } });
      return Response.json(world);
    }
    if (path === '/__tempo_probe') {
      const world = await this.state.storage.get<WorldRuntime>('world');
      return Response.json({ world, canonical: world ? canonicalWorldState(world) : null,
        meta: await this.state.storage.get('world_meta'),
        alarms: await this.state.storage.get('fixture_alarm_receipts') || [],
        next_alarm: await this.state.storage.getAlarm(),
      });
    }
    return this.actual.fetch(request);
  }
}
export default {
  fetch(request: Request, env: any) {
    if (new URL(request.url).pathname.startsWith('/__tempo_')) {
      return env.WORLD_DO.get(env.WORLD_DO.idFromName(WORLD)).fetch(request);
    }
    return worker.fetch(request, env);
  },
};
