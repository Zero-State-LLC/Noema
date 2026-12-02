/**
 * Wave 6 / S26 — #778 (R4 S0) & #782 (R4 S4) security and dev-tool isolation proofs.
 *
 * - Hosted Agent text-input parser and structured command boundary reject control
 *   characters, null bytes, oversized inputs, prototype-pollution keys, and malformed
 *   command syntax fail-closed without mutating world state (#778).
 * - Dev alias/macro utilities are strictly isolated from hosted production execution
 *   paths, and partial-macro failures halt without mutating subsequent steps (#782).
 *
 * Local reducer/parser evidence only (zero production mutations).
 */
import { describe, expect, it } from "vitest";
import {
  MAX_TEXT_COMMAND_LENGTH,
  enrichEntity,
  hasPrototypePollutionKey,
  normalizeStructuredCommand,
  parseHumanCommand,
} from "../src/actions";
import {
  applyAliasCommand,
  expandAliases,
  isReservedAliasName,
  macroStepsFromLine,
  parseAliasCommand,
} from "../src/command-aliases";
import type { CommandEnvelope, PlayerPrincipal } from "../src/types";
import { applyWorldCommand, type WorldRuntime } from "../src/world-actions";

const agent: PlayerPrincipal = {
  player_id: "player.s26-agent",
  agent_id: "agent.s26-agent",
  session_id: "sess.s26",
  controller_id: "ctrl.s26-agent",
  controller_type: "agent",
  scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
  protocol_version: "1",
  authentication_context: "test",
};

function makeWorld(): WorldRuntime {
  return {
    world_id: "test.hosted-canonical.s26",
    world_name: "Security Reach",
    cycle: 0,
    sequence: 0,
    entry_room_id: "room.hub",
    rooms: {
      "room.hub": {
        room_id: "room.hub",
        name: "Grid Anchor",
        description: "Central relay anchor.",
        exits: [{ direction: "east", to_room_id: "room.east" }],
        entities: [
          enrichEntity({ entity_id: "entity.relay-a", label: "relay-a", entity_type: "INFRASTRUCTURE", condition: 50 }),
          enrichEntity({ entity_id: "entity.relay-b", label: "relay-b", entity_type: "INFRASTRUCTURE", condition: 60 }),
        ],
      },
      "room.east": {
        room_id: "room.east",
        name: "East Line",
        description: "Outer conduit.",
        exits: [{ direction: "west", to_room_id: "room.hub" }],
        entities: [],
      },
    },
    players: {},
    trades: {},
    messages: [],
    organizations: {},
    seen_idempotency: {},
    unsettled: [],
  };
}

function worldSnapshot(w: WorldRuntime) {
  return structuredClone({
    cycle: w.cycle,
    sequence: w.sequence,
    rooms: w.rooms,
    players: w.players,
    trades: w.trades,
    messages: w.messages,
    organizations: w.organizations,
    unsettled: w.unsettled,
  });
}

describe("#778 R4 S0 — parser & command input fail-closed security", () => {
  it("rejects null bytes, ASCII control chars, ANSI escapes, and newlines in text parser", () => {
    const hostileLines = [
      "look\u0000",
      "move\u0000 east",
      "\u0000wait",
      "look\x07",
      "inspect\x1b[31m relay-a",
      "move east\nwait",
      "move east\r\nwait",
      "look\x7f",
      "message peer \x08secret",
    ];
    for (const line of hostileLines) {
      const parsed = parseHumanCommand(line);
      expect(parsed.ok, JSON.stringify(line)).toBe(false);
      if (!parsed.ok) {
        expect(parsed.code).toBe("INVALID_REQUEST");
      }
    }
  });

  it("rejects oversized text inputs fail-closed", () => {
    const oversized = `look ${"x".repeat(MAX_TEXT_COMMAND_LENGTH)}`;
    expect(oversized.length).toBeGreaterThan(MAX_TEXT_COMMAND_LENGTH);
    const parsed = parseHumanCommand(oversized);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.code).toBe("INPUT_TOO_LONG");
    }
  });

  it("rejects prototype-pollution keys in trade resource maps and structured arguments", () => {
    for (const badKey of ["__proto__", "constructor", "prototype"]) {
      const parsed = parseHumanCommand(`trade peer offer=${badKey}:1 want=energy:1`);
      expect(parsed.ok, badKey).toBe(false);

      const pollutedArgs = JSON.parse(`{"direction":"east","${badKey}":{"polluted":true}}`);
      expect(hasPrototypePollutionKey(pollutedArgs)).toBe(true);
      const structured = normalizeStructuredCommand("MOVE", pollutedArgs);
      expect(structured.ok, badKey).toBe(false);
      if (!structured.ok) expect(structured.code).toBe("INVALID_REQUEST");
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("rejects malformed command syntax without mutating world state under hosted admission", async () => {
    const w = makeWorld();
    const entered = await applyWorldCommand(
      w,
      agent,
      { request_id: "enter.1", idempotency_key: "enter.1", command: "ENTER_WORLD", arguments: {} },
      async () => true,
    );
    expect(entered.ok).toBe(true);

    // Pre-parse security rejections must short-circuit before any observation hydration or state mutation.
    const preLookSnapshot = worldSnapshot(w);
    const earlyRejects: CommandEnvelope[] = [
      { request_id: "bad.null", idempotency_key: "bad.null", command: "LOOK\u0000", arguments: {} },
      { request_id: "bad.ctrl", idempotency_key: "bad.ctrl", command: "MOVE\x1b[31m", arguments: { direction: "east" } },
      { request_id: "bad.long", idempotency_key: "bad.long", command: "A".repeat(MAX_TEXT_COMMAND_LENGTH + 10), arguments: {} },
      { request_id: "bad.proto", idempotency_key: "bad.proto", command: "MOVE", arguments: JSON.parse('{"direction":"east","__proto__":{"pwned":true}}') },
      { request_id: "bad.ctor", idempotency_key: "bad.ctor", command: "LOOK", arguments: JSON.parse('{"nested":{"constructor":{"pwned":true}}}') },
    ];
    let settleCalls = 0;
    for (const envl of earlyRejects) {
      const res = await applyWorldCommand(w, agent, envl, async () => {
        settleCalls += 1;
        return true;
      });
      expect(res.ok, envl.request_id).toBe(false);
    }
    expect(worldSnapshot(w)).toEqual(preLookSnapshot);

    // Baseline LOOK hydrates read-only observation caches; malformed commands thereafter must leave world identical.
    expect((await applyWorldCommand(w, agent, { request_id: "look.0", idempotency_key: "look.0", command: "LOOK", arguments: {} }, async () => true)).ok).toBe(true);
    const before = worldSnapshot(w);

    const malformedEnvelopes: CommandEnvelope[] = [
      { request_id: "bad.empty", idempotency_key: "bad.empty", command: "   ", arguments: {} },
      { request_id: "bad.missing", idempotency_key: "bad.missing", command: "MOVE", arguments: {} },
      { request_id: "bad.unknown", idempotency_key: "bad.unknown", command: "FROBNICATE", arguments: {} },
    ];
    for (const envl of malformedEnvelopes) {
      const res = await applyWorldCommand(w, agent, envl, async () => {
        settleCalls += 1;
        return true;
      });
      expect(res.ok, envl.request_id).toBe(false);
    }

    expect(settleCalls).toBe(0);
    expect(worldSnapshot(w)).toEqual(before);
    expect(({} as Record<string, unknown>).pwned).toBeUndefined();
  });
});

describe("#782 R4 S4 — dev alias/macro isolation and partial-failure halt", () => {
  it("isolates alias and macro utilities from hosted production execution paths", async () => {
    const w = makeWorld();
    const enterRes = await applyWorldCommand(
      w,
      agent,
      { request_id: "h.enter", idempotency_key: "h.enter", command: "ENTER_WORLD", arguments: {} },
      async () => true,
    );
    expect(enterRes.ok).toBe(true);

    // Pre-populate alias state to confirm hosted mode never reads or mutates it.
    w.players[agent.player_id].command_aliases = { goeast: "move east" };

    // 1. Hosted mode refuses bare alias/macro command names outright.
    const aliasCmd = await applyWorldCommand(
      w,
      agent,
      { request_id: "h.alias.cmd", idempotency_key: "h.alias.cmd", command: "alias set zz wait", arguments: {} },
      async () => true,
    );
    expect(aliasCmd.ok).toBe(false);
    expect(w.players[agent.player_id].command_aliases?.zz).toBeUndefined();

    const macroCmd = await applyWorldCommand(
      w,
      agent,
      { request_id: "h.macro.cmd", idempotency_key: "h.macro.cmd", command: "do move east; wait", arguments: {} },
      async () => true,
    );
    expect(macroCmd.ok).toBe(false);
    expect(w.players[agent.player_id].room_id).toBe("room.hub");

    // 2. Hosted mode ignores arguments.line alias/macro payloads on structured LOOK.
    const lineAlias = await applyWorldCommand(
      w,
      agent,
      { request_id: "h.line.alias", idempotency_key: "h.line.alias", command: "LOOK", arguments: { line: "alias set zz wait" } },
      async () => true,
    );
    expect(lineAlias.ok).toBe(true);
    expect(w.players[agent.player_id].command_aliases?.zz).toBeUndefined();

    const lineMacro = await applyWorldCommand(
      w,
      agent,
      { request_id: "h.line.macro", idempotency_key: "h.line.macro", command: "LOOK", arguments: { line: "do goeast; wait" } },
      async () => true,
    );
    expect(lineMacro.ok).toBe(true);
    expect(w.players[agent.player_id].room_id).toBe("room.hub");
  });

  it("rejects control chars, oversized lines, and prototype keys in alias/macro helpers", () => {
    for (const key of ["__proto__", "constructor", "prototype", "toString", "hasOwnProperty"]) {
      expect(isReservedAliasName(key), key).toBe(true);
      expect(parseAliasCommand(`alias set ${key} wait`)?.ok, key).toBe(false);
    }
    expect(parseAliasCommand("alias set ok look\u0000")?.ok).toBe(false);
    expect(parseAliasCommand(`alias set ok ${"a".repeat(MAX_TEXT_COMMAND_LENGTH)}`)?.ok).toBe(false);
    expect(macroStepsFromLine("do look; wait\x00").error).toMatch(/control/i);
    expect(macroStepsFromLine(`do look; ${"a".repeat(MAX_TEXT_COMMAND_LENGTH)}`).error).toMatch(/too long/i);

    const applied = applyAliasCommand({}, { ok: true, op: "set", name: "e", expansion: "move east" });
    expect(expandAliases("e", applied.aliases)).toEqual({ line: "move east" });
  });

  it("halts immediately on partial-macro failure without executing or mutating subsequent steps", async () => {
    const w = makeWorld();
    await applyWorldCommand(
      w,
      agent,
      { request_id: "d.enter", idempotency_key: "d.enter", command: "ENTER_WORLD", arguments: {} },
      async () => true,
      { admission: "developer" },
    );

    // Step 1 moves east (room.east), Step 2 fails on nonexistent south exit,
    // Step 3 (move west back to room.hub) must NOT execute or settle.
    let settleCount = 0;
    const partialBlocked = await applyWorldCommand(
      w,
      agent,
      { request_id: "d.macro.1", idempotency_key: "d.macro.1", command: "LOOK", arguments: { line: "do move east; move south; move west" } },
      async () => {
        settleCount += 1;
        return true;
      },
      { admission: "developer" },
    );
    expect(partialBlocked.ok).toBe(false);
    expect(settleCount).toBe(1);
    expect(w.players[agent.player_id].room_id).toBe("room.east");

    // Step 1 moves west (room.hub), Step 2 fails on ambiguous inspect ("relay"),
    // Step 3 (move east) must NOT execute.
    let settleAmbig = 0;
    const partialAmbig = await applyWorldCommand(
      w,
      agent,
      { request_id: "d.macro.2", idempotency_key: "d.macro.2", command: "LOOK", arguments: { line: "do move west; inspect relay; move east" } },
      async () => {
        settleAmbig += 1;
        return true;
      },
      { admission: "developer" },
    );
    expect(partialAmbig.ok).toBe(false);
    expect(partialAmbig.error?.code).toBe("AMBIGUOUS_TARGET");
    expect(settleAmbig).toBe(1);
    expect(w.players[agent.player_id].room_id).toBe("room.hub");
  });
});
