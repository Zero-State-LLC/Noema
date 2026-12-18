import { isolatedLedgerEventId } from "./test-world";
import type { CommandResult } from "./types";

type Row = NonNullable<CommandResult["events"]>[number];

type Office = {
  office_id?: string;
  institution_id?: string;
  authority_profile?: string;
  status?: string;
  display_name?: string;
  holder_player_id?: string;
};

export type ServiceOrganization = {
  org_id: string;
  name: string;
  status?: string;
  charter?: string;
  creator_id?: string;
  offices?: Record<string, Office>;
};

export type MutualEvidence = {
  service_version?: "coop/1";
  handover_version?: "handover/1";
  /** Private, from the latest successful SUPPLY receipt in this world's store. */
  mutual_delivery?: CommandResult;
  /** Independent exact settlement row for the receipt's transfer, without cycle. */
  settled_supply?: Row;
};

export type PublicDelivery = { sequence: number; cycle: number; units: 3 };

function matches(value: unknown, fields: Record<string, unknown>): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const o = value as Record<string, unknown>;
  return Object.keys(o).length === Object.keys(fields).length && Object.keys(fields).every(
    k => Object.hasOwn(o, k) && (typeof fields[k] === "object" ? matches(o[k], fields[k] as Record<string, unknown>)
      : fields[k] === o[k]));
}

function mutualProfile(input: MutualEvidence & { world_id: string }) {
  return input.world_id === "test.hosted-canonical.ewm-cutover" &&
    input.service_version === "coop/1" && input.handover_version === "handover/1";
}

// This single-service trial reports a receipt, never an increment. Delivery
// remains observable after the live event window rolls over, including replay.
export function mutualDelivery(input: MutualEvidence & {
  world_id: string; cycle: number; sequence: number; settlement_pending?: boolean;
  organizations?: ServiceOrganization[];
  events: Array<{ sequence: number; cycle?: number; event_type: string; payload?: Record<string, unknown> }>;
}): PublicDelivery | undefined {
  if (!mutualProfile(input) || input.settlement_pending !== false ||
      !Number.isSafeInteger(input.sequence) || !Number.isSafeInteger(input.cycle)) return;
  const receipt = input.mutual_delivery;
  const view = receipt?.observation;
  const operator = receipt?.provenance?.player_id;
  if (receipt?.ok !== true || receipt.settled !== true || receipt.error || !Array.isArray(receipt.events) ||
      receipt.events.length !== 2 || !input.settled_supply || !view || !operator || view.player_id !== operator ||
      typeof receipt.request_id !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(receipt.request_id) ||
      view.location?.room_id !== "room.civic-exchange" || !Array.isArray(view.organizations)) return;
  const { sequence, cycle } = view;
  if (!Number.isSafeInteger(sequence) || sequence < 2 || sequence > input.sequence ||
      !Number.isSafeInteger(cycle) || cycle < 0 || cycle > input.cycle) return;
  const selected = input.organizations?.filter(o => o.name === "Maintenance Mutual");
  if (selected?.length !== 1) return;
  const org = selected[0];
  const founder = org.creator_id;
  if (!founder || founder === operator || org.status !== "ACTIVE" ||
      !/^org\.maintenance-mutual\.[0-9a-f]{8}$/.test(org.org_id) ||
      input.organizations?.filter(o => o.org_id === org.org_id).length !== 1 ||
      org.charter !== "Supply three materials to the founder for maintenance fuel.") return;
  const [office] = Object.values(org.offices || {});
  if (!office?.office_id || Object.keys(org.offices!).length !== 1 ||
      org.offices?.[office.office_id] !== office || office.institution_id !== org.org_id ||
      office.status !== "OCCUPIED" || office.holder_player_id !== operator ||
      office.display_name !== "Works" || office.authority_profile !== "OPERATE_RESOURCE_ACCOUNT") return;
  const historical = view.organizations.filter(o => o?.org_id === org.org_id);
  const issued = historical[0];
  const grant = issued?.offices?.[0];
  if (historical.length !== 1 || issued.status !== "ACTIVE" || issued.creator_id !== founder ||
      issued.charter !== org.charter || issued.name !== org.name || issued.my_role !== "member" ||
      issued.treasury?.storage !== 0 || !Array.isArray(issued.members) ||
      !issued.members.some(m => m?.agent_id === founder && m.role === "founder") ||
      !issued.members.some(m => m?.agent_id === operator && m.role === "member") ||
      !grant || issued.offices?.length !== 1 || grant.status !== office.status ||
      grant.display_name !== office.display_name || grant.office_id !== office.office_id ||
      grant.authority_profile !== office.authority_profile || grant.holder_player_id !== operator) return;
  const payment = {
    event_id: isolatedLedgerEventId(input.world_id, sequence - 1), event_type: "BUDGET_CONSUMED",
    sequence: sequence - 1, payload: { player_id: operator, reason: "SUPPLY", cost_paid: { compute: 1 } },
  };
  const delivery = {
    event_id: isolatedLedgerEventId(input.world_id, sequence), event_type: "RESOURCE_TRANSFER", sequence,
    payload: { transfer_id: "supply." + receipt.request_id, from_id: org.org_id, to_id: founder,
      resource: "storage", amount: 3 },
  };
  if (!matches(receipt.events[0], payment) || !matches(receipt.events[1], delivery) ||
      !matches(input.settled_supply, delivery)) return;
  // If the delivery is still in view, detect conflicting or duplicated evidence.
  let last = 0;
  for (const event of input.events) {
    if (!Number.isSafeInteger(event.sequence) || event.sequence <= last || event.sequence > input.sequence) return;
    last = event.sequence;
    const row = event.sequence === sequence ? delivery : event.sequence === sequence - 1 ? payment : undefined;
    if (row && (event.event_type !== row.event_type || event.cycle !== cycle ||
        !matches(event.payload, row.payload))) return;
    if (event.sequence !== sequence && event.payload?.transfer_id === delivery.payload.transfer_id) return;
  }
  return { sequence, cycle, units: 3 };
}
