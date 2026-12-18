import { type WorldRuntime } from "./runtime";
export function cooperativeService(w: WorldRuntime): boolean {
  return w.world_id === "test.hosted-canonical.ewm-cutover" && w.service_version === "coop/1";
}
