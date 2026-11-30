import { isWorldSnapshotManifest, loadWorldSnapshot, saveWorldSnapshot } from "../../src/world-storage";

export class World {
  constructor(private state: DurableObjectState) {}
  async fetch(request: Request): Promise<Response> {
    const input = await request.json() as { op: string; world?: unknown; count?: number };
    try {
      if (input.op === "probe") {
        const sizes = [];
        let oversizedError = "";
        for (const bytes of [128 * 1024, 256 * 1024, 1024 * 1024, 4 * 1024 * 1024, 8 * 1024 * 1024, 16 * 1024 * 1024, 32 * 1024 * 1024]) {
          let error = "";
          try { await this.state.storage.put("oversized-probe", "x".repeat(bytes)); }
          catch (caught) { error = String(caught); oversizedError = error; }
          sizes.push({ bytes, error });
        }
        const binarySizes = [];
        for (const bytes of [128 * 1024, 256 * 1024]) {
          const value = new Uint8Array(bytes);
          for (let offset = 0; offset < bytes; offset += 65536) crypto.getRandomValues(value.subarray(offset, offset + 65536));
          let error = "";
          try { await this.state.storage.put("binary-limit-probe", value); }
          catch (caught) { error = String(caught); }
          binarySizes.push({ bytes, error });
        }
        let transactionOversizedError = "";
        await this.state.storage.transaction(async tx => {
          try { await tx.put("oversized-tx-probe", "x".repeat(16 * 1024 * 1024)); }
          catch (error) { transactionOversizedError = String(error); }
          await tx.put("after-oversized-probe", "recovered");
        });
        await this.state.storage.delete(["oversized-probe", "oversized-tx-probe", "binary-limit-probe"]);
        return Response.json({ oversizedError, transactionOversizedError, sizes, binarySizes, recovered: await this.state.storage.get("after-oversized-probe") });
      }
      if (input.op === "keys") {
        const count = input.count!;
        let error = "";
        try {
          await this.state.storage.transaction(async tx => {
            for (let i = 0; i < count; i++) await tx.put(`key-limit:${i}`, i);
          });
        } catch (caught) { error = String(caught); }
        const keys = await this.state.storage.list({ prefix: "key-limit:" });
        for (const key of keys.keys()) await this.state.storage.delete(key);
        return Response.json({ count, persisted: keys.size, error });
      }
      if (input.op === "fail-save") {
        let rejected = "";
        const storage = this.state.storage;
        try {
          await saveWorldSnapshot({
            get: storage.get.bind(storage), put: storage.put.bind(storage), delete: storage.delete.bind(storage),
            transaction: callback => storage.transaction(tx => callback({
              get: tx.get.bind(tx), delete: tx.delete.bind(tx),
              put: async (key, value) => {
                if (key === "world" && isWorldSnapshotManifest(value)) throw new Error("injected snapshot publication failure");
                await tx.put(key, value);
              },
            })),
          }, input.world);
        } catch (error) { rejected = String(error); }
        return Response.json({ rejected, world: await loadWorldSnapshot(storage), keys: [...(await storage.list()).keys()] });
      }
      if (input.op === "save") await saveWorldSnapshot(this.state.storage, input.world);
      const world = await loadWorldSnapshot(this.state.storage);
      const keys = await this.state.storage.list();
      return Response.json({ world, keys: [...keys.keys()], manifest: keys.get("world") });
    } catch (error) {
      return Response.json({ error: String(error), stack: (error as Error).stack }, { status: 500 });
    }
  }
}
export default {
  fetch(request: Request, env: { WORLD: DurableObjectNamespace }) {
    return env.WORLD.get(env.WORLD.idFromName("acceptance")).fetch(request);
  },
};
