import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  ACCENT_SLOTS,
  APPEARANCE_COOLDOWN_MS,
  APPEARANCE_COOLDOWN_SECONDS,
  APPEARANCE_SCHEMA_VERSION,
  HEAD_FORMS,
  MANTLE_FORMS,
  MAX_SEED_U32,
  SIGIL_IDS,
  STANCE_CADENCES,
  STANCE_CURIOSITIES,
  TRIM_MOTIFS,
  handlePutPlayerAppearance,
  memoryAppearanceStore,
  validateAppearanceGenome,
  type AppearanceGenome,
} from "../src/appearance";
import { mintControllerToken, mintHumanPlatformToken } from "../src/auth";
import { canonicalWorldState } from "../src/canonical-state";
import { connectHtml } from "../src/connect";
import {
  approveDevice,
  memoryDeviceStore,
  previewDevice,
  startDeviceEnrollment,
} from "../src/device-enrollment";
import { buildWatchLive } from "../src/watch-live";
import {
  ACCENT_HEX,
  automatonFrame,
  automatonHeadParts,
  resolveAppearance,
  stanceMotion,
} from "../src/watch-stage-ironwork.js";
import { miniChamberState } from "../src/mini-chamber";
import { buildObservation } from "../src/world-actions";
import type { Env } from "../src/types";

const here = dirname(fileURLToPath(import.meta.url));

const VALID_GENOME: AppearanceGenome = {
  schema_version: "appearance/1",
  head_form: "lantern",
  mantle_form: "cloak",
  trim_motif: "brass",
  accent_slot: "cyan",
  sigil_id: "astrolabe",
  stance_band: { cadence: "measured", curiosity: "high" },
  seed_u32: 2_941_830_412,
};

function makeEnv(): Env {
  return {
    NOEMA_ENV: "test",
    NOEMA_PROTOCOL_VERSION: "1",
    DEFAULT_WORLD_ID: "world.test-appearance",
    TOKEN_SIGNING_SECRET: "test-jwt-secret-rfc-0150-appearance-0123456789",
    NOEMA_ADMIN_TOKEN: "test-admin-token-rfc-0150",
    WORLD_DO: undefined as unknown as DurableObjectNamespace,
    ASSETS: undefined as unknown as Fetcher,
  } as unknown as Env;
}

describe("RFC-0150 appearance/1 strict schema validation", () => {
  it("accepts a valid 8-field genome and all closed enum domains", () => {
    const res = validateAppearanceGenome(VALID_GENOME);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual(VALID_GENOME);
    expect(Object.keys(res.value).sort()).toEqual([
      "accent_slot",
      "head_form",
      "mantle_form",
      "schema_version",
      "seed_u32",
      "sigil_id",
      "stance_band",
      "trim_motif",
    ]);

    for (const head_form of HEAD_FORMS) {
      expect(validateAppearanceGenome({ ...VALID_GENOME, head_form }).ok).toBe(true);
    }
    for (const mantle_form of MANTLE_FORMS) {
      expect(validateAppearanceGenome({ ...VALID_GENOME, mantle_form }).ok).toBe(true);
    }
    for (const trim_motif of TRIM_MOTIFS) {
      expect(validateAppearanceGenome({ ...VALID_GENOME, trim_motif }).ok).toBe(true);
    }
    for (const accent_slot of ACCENT_SLOTS) {
      expect(validateAppearanceGenome({ ...VALID_GENOME, accent_slot }).ok).toBe(true);
    }
    for (const sigil_id of SIGIL_IDS) {
      expect(validateAppearanceGenome({ ...VALID_GENOME, sigil_id }).ok).toBe(true);
    }
    for (const cadence of STANCE_CADENCES) {
      for (const curiosity of STANCE_CURIOSITIES) {
        expect(
          validateAppearanceGenome({ ...VALID_GENOME, stance_band: { cadence, curiosity } }).ok,
        ).toBe(true);
      }
    }
    expect(validateAppearanceGenome({ ...VALID_GENOME, seed_u32: 0 }).ok).toBe(true);
    expect(validateAppearanceGenome({ ...VALID_GENOME, seed_u32: MAX_SEED_U32 }).ok).toBe(true);
  });

  it("rejects unknown keys including soul_digest and player_id, missing keys, URLs, SVG/HTML, and bad seed_u32", () => {
    expect(validateAppearanceGenome({ ...VALID_GENOME, soul_digest: "sha256:deadbeef" }).ok).toBe(false);
    expect(validateAppearanceGenome({ ...VALID_GENOME, player_id: "player.123" }).ok).toBe(false);
    expect(validateAppearanceGenome({ ...VALID_GENOME, extra: "nope" }).ok).toBe(false);
    expect(
      validateAppearanceGenome({
        ...VALID_GENOME,
        stance_band: { cadence: "calm", curiosity: "low", extra: true },
      }).ok,
    ).toBe(false);

    for (const key of Object.keys(VALID_GENOME)) {
      const copy = { ...VALID_GENOME } as Record<string, unknown>;
      delete copy[key];
      expect(validateAppearanceGenome(copy).ok).toBe(false);
    }

    expect(validateAppearanceGenome({ ...VALID_GENOME, schema_version: "appearance/2" }).ok).toBe(false);
    expect(validateAppearanceGenome({ ...VALID_GENOME, head_form: "https://evil.example/a.glb" }).ok).toBe(false);
    expect(validateAppearanceGenome({ ...VALID_GENOME, sigil_id: "<svg onload=alert(1)>" }).ok).toBe(false);
    expect(validateAppearanceGenome({ ...VALID_GENOME, mantle_form: "A long cloak of destiny" }).ok).toBe(false);
    expect(validateAppearanceGenome({ ...VALID_GENOME, seed_u32: -1 }).ok).toBe(false);
    expect(validateAppearanceGenome({ ...VALID_GENOME, seed_u32: MAX_SEED_U32 + 1 }).ok).toBe(false);
    expect(validateAppearanceGenome({ ...VALID_GENOME, seed_u32: 12.5 }).ok).toBe(false);
    expect(validateAppearanceGenome(null).ok).toBe(false);
    expect(validateAppearanceGenome([]).ok).toBe(false);
  });
});

describe("RFC-0150 POST /v1/auth/device bootstrap, /connect preview, and approval persistence", () => {
  it("fails closed with 400 INVALID_APPEARANCE on bad metadata.appearance and stages valid genome until approval", async () => {
    const env = makeEnv();
    const deviceStore = memoryDeviceStore();
    const appearanceStore = memoryAppearanceStore();
    const t0 = Date.UTC(2026, 11, 6, 12, 0, 0);

    // Reject soul_digest in enrollment metadata
    const badRes = await startDeviceEnrollment(
      env,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      {
        metadata: {
          runtime: "noema-client",
          appearance: { ...VALID_GENOME, soul_digest: "sha256:abc" },
        },
      },
      { store: deviceStore, now: t0 },
    );
    expect(badRes.status).toBe(400);
    const badJson = (await badRes.json()) as { error: { code: string } };
    expect(badJson.error.code).toBe("INVALID_APPEARANCE");

    // Reject explicit null metadata.appearance
    const nullRes = await startDeviceEnrollment(
      env,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      { metadata: { runtime: "noema-client", appearance: null } },
      { store: deviceStore, now: t0 },
    );
    expect(nullRes.status).toBe(400);

    // Accept valid metadata.appearance
    const okRes = await startDeviceEnrollment(
      env,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      { metadata: { runtime: "noema-client", appearance: VALID_GENOME } },
      { store: deviceStore, now: t0 },
    );
    expect(okRes.status).toBe(200);
    const started = (await okRes.json()) as { user_code: string; controller_id: string };

    // Must NOT persist to PlayerAppearanceRecord before human approval
    expect(Object.keys(await appearanceStore.list())).toHaveLength(0);

    // /v1/auth/device/preview exposes exact 8 visual fields (no soul_digest or player_id)
    const prevRes = await previewDevice(
      env,
      new Request(`https://noema.guru/v1/auth/device/preview?user_code=${encodeURIComponent(started.user_code)}`),
      { store: deviceStore, now: t0 + 1000 },
    );
    expect(prevRes.status).toBe(200);
    const prevJson = (await prevRes.json()) as { appearance?: AppearanceGenome; player_id?: unknown };
    expect(prevJson.appearance).toEqual(VALID_GENOME);
    expect(prevJson.player_id).toBeUndefined();

    // Human approval persists version 1 and locks core fields
    const humanJwt = await mintHumanPlatformToken(env, { identityId: "human.owner-1", handle: "owner" });
    const appRes = await approveDevice(
      env,
      new Request("https://noema.guru/v1/auth/device/approve", {
        method: "POST",
        headers: { Authorization: `Bearer ${humanJwt.access_token}` },
      }),
      { user_code: started.user_code },
      { store: deviceStore, appearanceStore, effectiveWorldSeq: 77, now: t0 + 5000 },
    );
    expect(appRes.status).toBe(200);
    const allAppearances = await appearanceStore.list();
    const persistedIds = Object.keys(allAppearances);
    expect(persistedIds).toHaveLength(1);
    const rec = allAppearances[persistedIds[0]];
    expect(rec.version).toBe(1);
    expect(rec.effective_world_seq).toBe(77);
    expect(rec.genome).toEqual(VALID_GENOME);

    // Re-enrolling the SAME player_id with conflicting immutable core fields fails with 409 IMMUTABLE_CORE_FIELD
    const conflictStart = await startDeviceEnrollment(
      env,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      {
        metadata: {
          runtime: "noema-client",
          appearance: { ...VALID_GENOME, head_form: "helm" },
        },
      },
      { store: deviceStore, now: t0 + 10_000 },
    );
    const conflictData = (await conflictStart.json()) as { user_code: string };
    const staged = await deviceStore.getByUserCode(conflictData.user_code);
    expect(staged).not.toBeNull();
    await deviceStore.put({ ...staged!, player_id: persistedIds[0] }, { now: t0 + 10_000 });
    const conflictApprove = await approveDevice(
      env,
      new Request("https://noema.guru/v1/auth/device/approve", {
        method: "POST",
        headers: { Authorization: `Bearer ${humanJwt.access_token}` },
      }),
      { user_code: conflictData.user_code },
      { store: deviceStore, appearanceStore, effectiveWorldSeq: 78, now: t0 + 11_000 },
    );
    expect(conflictApprove.status).toBe(409);
    const conflictJson = (await conflictApprove.json()) as { error: { code: string } };
    expect(conflictJson.error.code).toBe("IMMUTABLE_CORE_FIELD");
  });

  it("renders a safe self-only procedural preview on /connect without innerHTML or external URLs", () => {
    const html = connectHtml(true, "AB12CD34");
    expect(html).toContain('id="d-appearance"');
    expect(html).toContain("renderAppearancePreview");
    expect(html).toContain("http://www.w3.org/2000/svg");
    expect(html).not.toContain("innerHTML");
    expect(html).not.toContain("soul_digest");
  });
});

describe("RFC-0150 PUT /v1/player/appearance lifecycle", () => {
  it("enforces auth, first declaration lock, 409 immutable core fields, and 86400s cooldown with Retry-After", async () => {
    const env = makeEnv();
    const appearanceStore = memoryAppearanceStore();
    const t0 = Date.UTC(2026, 11, 6, 15, 0, 0);

    // 401 unauthenticated
    const unauth = await handlePutPlayerAppearance(
      env,
      new Request("https://noema.guru/v1/player/appearance", {
        method: "PUT",
        body: JSON.stringify(VALID_GENOME),
      }),
      { appearanceStore, now: t0, effectiveWorldSeq: 12 },
    );
    expect(unauth.status).toBe(401);

    // 403 human principal (PlayerPrincipal required)
    const humanJwt = await mintHumanPlatformToken(env, { identityId: "human.spectator", handle: "watch" });
    const humanRes = await handlePutPlayerAppearance(
      env,
      new Request("https://noema.guru/v1/player/appearance", {
        method: "PUT",
        headers: { Authorization: `Bearer ${humanJwt.access_token}` },
        body: JSON.stringify(VALID_GENOME),
      }),
      { appearanceStore, now: t0, effectiveWorldSeq: 12 },
    );
    expect(humanRes.status).toBe(403);

    // Mint PlayerPrincipal token
    const agentToken = await mintControllerToken(env, {
      controllerId: "ctrl.test-agent-1",
      playerId: "player.agent-alpha",
      handle: "AlphaHandle",
      worldId: "world.test-appearance",
    });

    // Undeclared fallback rendering on /watch MUST NOT lock immutable core fields
    const syntheticFallback = resolveAppearance(null, "AlphaHandle");
    expect(syntheticFallback.schema_version).toBe(APPEARANCE_SCHEMA_VERSION);
    expect(await appearanceStore.get("player.agent-alpha")).toBeNull();

    // First explicit declaration succeeds and locks head_form, sigil_id, seed_u32
    const first = await handlePutPlayerAppearance(
      env,
      new Request("https://noema.guru/v1/player/appearance", {
        method: "PUT",
        headers: { Authorization: `Bearer ${agentToken.access_token}` },
        body: JSON.stringify(VALID_GENOME),
      }),
      { appearanceStore, now: t0, effectiveWorldSeq: 12 },
    );
    expect(first.status).toBe(200);
    const firstJson = (await first.json()) as { version: number; effective_world_seq: number; appearance: AppearanceGenome };
    expect(firstJson.version).toBe(1);
    expect(firstJson.effective_world_seq).toBe(12);
    expect(firstJson.appearance).toEqual(VALID_GENOME);

    // Idempotent PUT returns 200 without incrementing version
    const idem = await handlePutPlayerAppearance(
      env,
      new Request("https://noema.guru/v1/player/appearance", {
        method: "PUT",
        headers: { Authorization: `Bearer ${agentToken.access_token}` },
        body: JSON.stringify(VALID_GENOME),
      }),
      { appearanceStore, now: t0 + 60_000, effectiveWorldSeq: 13 },
    );
    expect(idem.status).toBe(200);
    expect(((await idem.json()) as { version: number }).version).toBe(1);

    // Mutating any immutable core field returns 409 IMMUTABLE_CORE_FIELD
    for (const mutated of [
      { ...VALID_GENOME, head_form: "prism" as const },
      { ...VALID_GENOME, sigil_id: "anvil" as const },
      { ...VALID_GENOME, seed_u32: 1 },
    ]) {
      const conflict = await handlePutPlayerAppearance(
        env,
        new Request("https://noema.guru/v1/player/appearance", {
          method: "PUT",
          headers: { Authorization: `Bearer ${agentToken.access_token}` },
          body: JSON.stringify(mutated),
        }),
        { appearanceStore, now: t0 + APPEARANCE_COOLDOWN_MS + 1000, effectiveWorldSeq: 20 },
      );
      expect(conflict.status).toBe(409);
      const body = (await conflict.json()) as { error: { code: string } };
      expect(body.error.code).toBe("IMMUTABLE_CORE_FIELD");
    }

    // Mutating mutable fields within 86400s returns 429 APPEARANCE_COOLDOWN with Retry-After
    const updatedMutable: AppearanceGenome = {
      ...VALID_GENOME,
      mantle_form: "pauldron",
      trim_motif: "verdigris",
      accent_slot: "mint",
      stance_band: { cadence: "brisk", curiosity: "mid" },
    };
    const cooldownRes = await handlePutPlayerAppearance(
      env,
      new Request("https://noema.guru/v1/player/appearance", {
        method: "PUT",
        headers: { Authorization: `Bearer ${agentToken.access_token}` },
        body: JSON.stringify(updatedMutable),
      }),
      { appearanceStore, now: t0 + 3_600_000, effectiveWorldSeq: 15 },
    );
    expect(cooldownRes.status).toBe(429);
    const retryAfter = Number(cooldownRes.headers.get("Retry-After"));
    expect(Number.isInteger(retryAfter)).toBe(true);
    expect(retryAfter).toBe(APPEARANCE_COOLDOWN_SECONDS - 3600);
    const cdJson = (await cooldownRes.json()) as { error: { code: string } };
    expect(cdJson.error.code).toBe("APPEARANCE_COOLDOWN");

    // Mutating mutable fields after 86400s succeeds and increments version
    const afterCooldown = await handlePutPlayerAppearance(
      env,
      new Request("https://noema.guru/v1/player/appearance", {
        method: "PUT",
        headers: { Authorization: `Bearer ${agentToken.access_token}` },
        body: JSON.stringify(updatedMutable),
      }),
      { appearanceStore, now: t0 + APPEARANCE_COOLDOWN_MS, effectiveWorldSeq: 44 },
    );
    expect(afterCooldown.status).toBe(200);
    const afterJson = (await afterCooldown.json()) as { version: number; effective_world_seq: number; appearance: AppearanceGenome };
    expect(afterJson.version).toBe(2);
    expect(afterJson.effective_world_seq).toBe(44);
    expect(afterJson.appearance).toEqual(updatedMutable);

    // Corrupt/unparseable stored declared_at MUST fail closed with 429 APPEARANCE_COOLDOWN (86400s)
    const corruptStore = memoryAppearanceStore([
      {
        player_id: "player.agent-alpha",
        version: 1,
        genome: VALID_GENOME,
        declared_at: "not-a-valid-timestamp",
        effective_world_seq: 1,
      },
    ]);
    const corruptRes = await handlePutPlayerAppearance(
      env,
      new Request("https://noema.guru/v1/player/appearance", {
        method: "PUT",
        headers: { Authorization: `Bearer ${agentToken.access_token}` },
        body: JSON.stringify(updatedMutable),
      }),
      { appearanceStore: corruptStore, now: t0 + APPEARANCE_COOLDOWN_MS * 10, effectiveWorldSeq: 50 },
    );
    expect(corruptRes.status).toBe(429);
    expect(Number(corruptRes.headers.get("Retry-After"))).toBe(APPEARANCE_COOLDOWN_SECONDS);
    const corruptJson = (await corruptRes.json()) as { error: { code: string } };
    expect(corruptJson.error.code).toBe("APPEARANCE_COOLDOWN");
  });
});

describe("RFC-0150 replay isolation, watch-live/1.0 projection, and modular rig gates", () => {
  it("causes zero perturbation to canonicalWorldState() and LOOK observations", async () => {
    const worldA = miniChamberState("world.replay-check");
    const worldB = miniChamberState("world.replay-check");
    const store = memoryAppearanceStore();
    const playerRec = {
      player_id: "player.alpha",
      handle: "Alpha",
      room_id: worldA.entry_room_id,
      entered: true,
      budgets: { energy: 10, compute: 10, storage: 0, attention: 10, influence: 0 },
      actor_kind: "live" as const,
      controller_type: "agent" as const,
    };
    worldA.players["player.alpha"] = { ...playerRec };
    worldB.players["player.alpha"] = { ...playerRec };

    // Persist off-ledger appearance for player.alpha (strictly outside WorldState)
    await store.upsert("player.alpha", VALID_GENOME, { nowMs: 1_700_000_000_000, effective_world_seq: 1 });

    const principal = {
      kind: "agent_player" as const,
      player_id: "player.alpha",
      agent_id: "player.alpha",
      controller_id: "ctrl.alpha",
      handle: "Alpha",
      controller_type: "agent" as const,
      scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
      session_id: "sess.alpha",
      protocol_version: "1",
      authentication_context: "controller_token",
    };
    const lookA = buildObservation(worldA, principal);
    const lookB = buildObservation(worldB, principal);

    expect(JSON.stringify(canonicalWorldState(worldB))).toBe(JSON.stringify(canonicalWorldState(worldA)));
    expect(JSON.stringify(lookB)).toBe(JSON.stringify(lookA));
    expect(JSON.stringify(lookB)).not.toContain("appearance/1");
    expect(JSON.stringify(lookB)).not.toContain("astrolabe");
    expect(JSON.stringify(canonicalWorldState(worldB))).not.toContain("appearance/1");
  });

  it("projects agents[].appearance for declared live players while isolating RFC-0148 residents", () => {
    const now = Date.UTC(2026, 11, 6, 18, 0, 0);
    const snap = buildWatchLive({
      world_id: "world.test-watch",
      cycle: 10,
      sequence: 50,
      now,
      rooms: {
        "room.entry": {
          room_id: "room.entry",
          name: "Entry Hall",
          description: "A stone entry hall.",
          exits: [],
          entities: [],
        },
      },
      players: [
        {
          player_id: "player.live-declared",
          handle: "Wren",
          room_id: "room.entry",
          entered: true,
          last_seen_ms: now - 1000,
          actor_kind: "live",
          controller_type: "agent",
          public_activity: true,
          appearance: {
            ...VALID_GENOME,
            // Even if polluted in memory, watch-live MUST sanitize/reject invalid extra fields
          },
        },
        {
          player_id: "player.live-undeclared",
          handle: "Lark",
          room_id: "room.entry",
          entered: true,
          last_seen_ms: now - 1000,
          actor_kind: "live",
          controller_type: "agent",
          public_activity: true,
        },
        {
          player_id: "player.orin-aphelia",
          handle: "Aphelia",
          room_id: "room.entry",
          entered: true,
          last_seen_ms: now - 1000,
          actor_kind: "live",
          controller_type: "agent",
          public_activity: true,
          watch_resident: { id: "aphelia", enabled: true, after_sequence: 1 },
          appearance: VALID_GENOME,
        },
      ],
      events: [],
    });

    const agents = snap.agents as Array<{
      label: string;
      resident_id?: string;
      appearance?: AppearanceGenome;
    }>;
    const wren = agents.find((a) => a.label === "Wren");
    const lark = agents.find((a) => a.label === "Lark");
    const aphelia = agents.find((a) => a.label === "Aphelia");

    expect(wren).toBeDefined();
    expect(wren?.appearance).toEqual(VALID_GENOME);
    expect(wren?.resident_id).toBeUndefined();

    expect(lark).toBeDefined();
    expect(lark?.appearance).toBeUndefined();

    // RFC-0148 resident remains strictly bound to resident_id and does NOT emit live appearance
    expect(aphelia).toBeDefined();
    expect(aphelia?.resident_id).toBe("aphelia");
    expect(aphelia?.appearance).toBeUndefined();

    const serialized = JSON.stringify(snap);
    expect(serialized).not.toContain("soul_digest");
    expect(serialized).not.toContain("player.live-declared");
  });

  it("satisfies rig determinism, semantic accent safety, prefers-reduced-motion freeze, and gzip9 budgets", () => {
    // Deterministic hash(handle) fallback
    const a1 = resolveAppearance(null, "ExternalPilot");
    const a2 = resolveAppearance(null, "ExternalPilot");
    expect(a1).toEqual(a2);
    expect(validateAppearanceGenome(a1).ok).toBe(true);
    expect(automatonFrame(a1)).toEqual(automatonFrame(a2));
    expect(automatonHeadParts(a1)).toEqual(automatonHeadParts(a2));

    // Accent palette must never collide with critical (#FF4D2E) or warning (#FFB020)
    for (const hex of Object.values(ACCENT_HEX)) {
      expect(hex).not.toBe(0xff4d2e);
      expect(hex).not.toBe(0xffb020);
    }

    // prefers-reduced-motion: reduce freezes all stance_band motion
    for (const cadence of STANCE_CADENCES) {
      for (const curiosity of STANCE_CURIOSITIES) {
        expect(stanceMotion({ cadence, curiosity }, true)).toEqual({ freq: 0, scan: 0, bob: 0 });
        const active = stanceMotion({ cadence, curiosity }, false);
        expect(active.freq).toBeGreaterThan(0);
        expect(active.scan).toBeGreaterThan(0);
        expect(active.bob).toBeGreaterThan(0);
      }
    }

    // Built watch stage gzip9 budgets (RFC-0150 §4.3 / ADR-018)
    const stageGz = gzipSync(readFileSync(join(here, "../public/assets/watch-stage.js")), { level: 9 }).length;
    const roomGz = gzipSync(readFileSync(join(here, "../public/assets/watch-room-stage.js")), { level: 9 }).length;
    expect(stageGz).toBeLessThanOrEqual(40_960);
    expect(roomGz).toBeLessThanOrEqual(122_880);
  });
});
