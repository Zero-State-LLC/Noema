/**
 * Server half of noema-client 0.3.2 wire-contract parity:
 *  1) Committed wire-contract.json exactly matches live buildObservation() top-level keys
 *     and ObservationAffordance projected keys (plus hosted identity extension keys).
 *  2) CONVERT (convert_mode: "power") checks material affordability (2 SILICA_CELL or >= 3 unreserved cargo).
 *  3) Structured fields (convert_mode, swap_id, residue_id, agent_id, display_name, profile, role)
 *     are emitted directly on affordances so clients never need shlex.split(cmd).
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { cloneBudgets, DEFAULT_BUDGETS, enrichEntity, normalizeStructuredCommand } from "../src/actions";
import { publishObservationIdentity } from "../src/observation-identity";
import { buildObservation, applyWorldCommand, type WorldRuntime } from "../src/world-actions";
import type { CommandResult, PlayerPrincipal } from "../src/types";

const WIRE_CONTRACT = JSON.parse(
  readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), "fixtures/wire-contract.json"),
    "utf8",
  ),
) as {
  schema_version: string;
  observation_top_level_keys: string[];
  hosted_identity_keys: string[];
  affordance_keys: string[];
  affordance_structured_argument_keys: string[];
};

function makePrincipal(id: string): PlayerPrincipal {
  return {
    player_id: id,
    agent_id: `agent.${id}`,
    session_id: "sess.wire",
    controller_id: `ctrl.${id}`,
    controller_type: "agent",
    scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
    protocol_version: "1",
    authentication_context: "test",
  };
}

function makeWireWorld(): WorldRuntime {
  return {
    world_id: "world.wire-contract",
    world_name: "Wire Contract Chamber",
    cycle: 2,
    sequence: 10,
    entry_room_id: "room.hub",
    rooms: {
      "room.hub": {
        room_id: "room.hub",
        name: "Civic Exchange",
        description: "Parity chamber.",
        exits: [{ direction: "east", to_room_id: "room.east" }],
        entities: [
          enrichEntity({
            entity_id: "entity.salvage-cache",
            label: "salvage-cache",
            entity_type: "RESOURCE",
            stock_resource: "materials",
            stock_amount: 10,
            max_stock: 18,
            regen_rate: 1,
          }),
          enrichEntity({
            entity_id: "entity.generator-1",
            label: "aux-generator",
            entity_type: "INFRASTRUCTURE",
            infra_type: "generator",
            condition: 90,
          }),
          enrichEntity({
            entity_id: "entity.annex-1",
            label: "archive-annex",
            entity_type: "INFRASTRUCTURE",
            infra_type: "archive_annex",
            condition: 90,
          }),
        ],
      },
      "room.east": {
        room_id: "room.east",
        name: "East Hall",
        description: "Quiet annex.",
        exits: [{ direction: "west", to_room_id: "room.hub" }],
        entities: [],
      },
    },
    players: {
      "player.founder": {
        room_id: "room.hub",
        entered: true,
        handle: "Founder",
        budgets: cloneBudgets({ ...DEFAULT_BUDGETS, energy: 10, compute: 12, influence: 6 }),
        material_lots: [],
      },
      "player.ally": {
        room_id: "room.hub",
        entered: true,
        handle: "Ally",
        budgets: cloneBudgets({ ...DEFAULT_BUDGETS }),
        material_lots: [],
      },
    },
    trades: {},
    messages: [],
    organizations: {
      "org.compact": {
        org_id: "org.compact",
        name: "Compact",
        charter: "Keep lights on.",
        creator_id: "player.founder",
        created_cycle: 1,
        status: "ACTIVE",
        members: [{ agent_id: "player.founder", role: "founder" }],
        offices: {
          "office.vacant": {
            office_id: "office.vacant",
            institution_id: "org.compact",
            display_name: "Steward",
            authority_profile: "OPERATE_NAMED_ASSET",
            object_set: [],
            status: "VACANT",
            created_cycle: 1,
            history: [],
          },
        },
        treasury: { attention: 0, compute: 0, energy: 10, influence: 0, storage: 10 },
      },
    },
    seen_idempotency: {},
    unsettled: [],
    stalls: {},
    crime_residues: [
      {
        residue_id: "res.1",
        room_id: "room.hub",
        subject_id: "player.ally",
        victim_id: "player.founder",
        severity: "MINOR",
        category: "SEIZURE",
        created_cycle: 2,
        expires_cycle: 10,
        source_event_ids: ["ev.1"],
        draw: 100,
        threshold_mp: 200,
        witness_ids: [],
        resolved: false,
      },
    ],
  };
}

describe("noema-client 0.3.2 wire-contract parity", () => {
  it("matches wire-contract.json observation top-level keys and affordance keys against live buildObservation()", () => {
    const world = makeWireWorld();
    const founder = makePrincipal("player.founder");
    const obs = buildObservation(world, founder, "Ready.");

    expect(Object.keys(obs).sort()).toEqual([...WIRE_CONTRACT.observation_top_level_keys].sort());
    expect(obs.affordances && obs.affordances.length).toBeGreaterThan(0);
    expect(Object.keys(obs.affordances![0]).sort()).toEqual([...WIRE_CONTRACT.affordance_keys].sort());
    for (const key of WIRE_CONTRACT.affordance_structured_argument_keys) {
      expect(WIRE_CONTRACT.affordance_keys).toContain(key);
    }

    const hosted = publishObservationIdentity(
      { ok: true, request_id: "req.obs", observation: obs } as CommandResult,
      founder,
      world,
      { genesis_id: "genesis.wire" },
    );
    for (const idKey of WIRE_CONTRACT.hosted_identity_keys) {
      expect(hosted.observation).toHaveProperty(idKey);
    }
  });

  it("sets CONVERT power available=false without materials and available=true with 2 SILICA_CELL or >=3 cargo", async () => {
    const world = makeWireWorld();
    const founder = makePrincipal("player.founder");
    const p = world.players["player.founder"];

    // Zero materials & full free storage (occupied cargo = 0) -> CONVERT power MUST be available: false
    p.budgets.storage = DEFAULT_BUDGETS.storage;
    p.material_lots = [];
    const noMaterials = buildObservation(world, founder);
    const powDisabled = noMaterials.affordances?.find((a) => a.action === "CONVERT" && a.convert_mode === "power");
    expect(powDisabled).toMatchObject({ convert_mode: "power", available: false });

    // With 2 SILICA_CELL in hold -> CONVERT power is available: true and executes cleanly
    p.budgets.storage = DEFAULT_BUDGETS.storage - 2; // occupied = 2
    p.material_lots = [{ material: "SILICA_CELL", grade: "SOUND", amount: 2 }];
    const withSilica = buildObservation(world, founder);
    const powEnabled = withSilica.affordances?.find((a) => a.action === "CONVERT" && a.convert_mode === "power");
    expect(powEnabled).toMatchObject({ convert_mode: "power", available: true });

    const execRes = await applyWorldCommand(
      world,
      founder,
      { request_id: "req.conv", command: powEnabled!.action, arguments: { convert_mode: powEnabled!.convert_mode } },
      async () => true,
    );
    expect(execRes.ok).toBe(true);
  });

  it("emits structured fields (agent_id, role, display_name, profile, swap_id, residue_id, convert_mode) usable without shlex.split", () => {
    const world = makeWireWorld();
    const founder = makePrincipal("player.founder");
    // Give Founder 5 unreserved cargo so WS02 swaps are affordable too
    world.players["player.founder"].budgets.storage = DEFAULT_BUDGETS.storage - 5; // 5 occupied cargo
    world.players["player.founder"].material_lots = [{ material: "SALVAGE_COMPOSITE", grade: "SOUND", amount: 5 }];
    // Make player.ally a member of org.compact for ORG_OFFICE_ASSIGN coverage, keep non-member ally2 for ORG_INVITE
    world.players["player.outsider"] = {
      room_id: "room.hub",
      entered: true,
      handle: "Outsider",
      budgets: cloneBudgets({ ...DEFAULT_BUDGETS }),
    };
    world.organizations["org.compact"].members.push({ agent_id: "player.ally", role: "member" });

    const obs = buildObservation(world, founder);
    const affs = obs.affordances || [];

    const invite = affs.find((a) => a.operation === "ORG_MEMBER_ADD");
    expect(invite).toMatchObject({ org_id: "org.compact", agent_id: "player.outsider", role: "member" });
    expect(
      normalizeStructuredCommand(invite!.verb, {
        operation: invite!.operation,
        org_id: invite!.org_id,
        agent_id: invite!.agent_id,
        role: invite!.role,
      }).ok,
    ).toBe(true);

    const officeCreate = affs.find((a) => a.operation === "ORG_OFFICE_CREATE");
    expect(officeCreate).toMatchObject({
      org_id: "org.compact",
      display_name: "Notice",
      profile: "PUBLISH_NOTICE",
    });
    expect(
      normalizeStructuredCommand(officeCreate!.verb, {
        operation: officeCreate!.operation,
        org_id: officeCreate!.org_id,
        display_name: officeCreate!.display_name,
        profile: officeCreate!.profile,
      }).ok,
    ).toBe(true);

    const officeAssign = affs.find((a) => a.operation === "ORG_OFFICE_ASSIGN");
    expect(officeAssign).toMatchObject({ office_id: "office.vacant", agent_id: "player.ally" });
    expect(
      normalizeStructuredCommand(officeAssign!.verb, {
        operation: officeAssign!.operation,
        office_id: officeAssign!.office_id,
        agent_id: officeAssign!.agent_id,
      }).ok,
    ).toBe(true);

    const investigate = affs.find((a) => a.operation === "INVESTIGATE");
    expect(investigate).toMatchObject({ residue_id: "res.1" });

    const swapWelder = affs.find((a) => a.swap_id === "emergency_field_welder");
    const swapCharge = affs.find((a) => a.swap_id === "emergency_ration_charge");
    expect(swapWelder).toMatchObject({ action: "TRADE", phase: "fulfill", swap_id: "emergency_field_welder", available: true });
    expect(swapCharge).toMatchObject({ action: "TRADE", phase: "fulfill", swap_id: "emergency_ration_charge", available: true });
    expect(
      normalizeStructuredCommand(swapCharge!.verb, { phase: swapCharge!.phase, swap_id: swapCharge!.swap_id }).ok,
    ).toBe(true);
  });
});
