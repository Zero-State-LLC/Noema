/**
 * Shared leak-pattern fixtures (Noema #1031 follow-up, #1032 item 2, #1038).
 *
 * Every pattern is exercised on every surface: the shared module, public traces,
 * the /watch projection, the /watch browser client, and the STUDY export scrub.
 * A parity test keeps the copies from diverging again. Fixture strings are fake
 * and assembled from parts so secret scanners never see a contiguous token.
 */
import { readFileSync, readdirSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import {
  EMAIL_SOURCE,
  FORMAT_CHAR_SOURCE,
  MAX_LEAK_CHECK_LENGTH,
  SECRET_PATTERN_DEFS,
  compileSecretPatterns,
  hasSecretOrEmail,
  hasSecretPattern,
  leakGuardInlineSource,
  normalizeForLeakCheck,
} from "../src/leak-patterns";
import {
  containsSensitiveTraceLeak,
  laterTraceInputs,
  projectRoomTraces,
  safePlateHandle,
} from "../src/play-traces";
import { buildWatchLive, containsPublicLeak, type WatchSourceEvent } from "../src/watch-live";
import { buildRedactedStudyBundle, validateStudyRedaction, type StudyWorldSource } from "../src/study-export";
import { watchHtml } from "../src/watch";

const j = (...parts: string[]) => parts.join("");

/** id -> fake leaking strings (each must be blocked on every surface). */
const LEAKS: Record<string, string[]> = {
  nma_token: [j("key nma", "_", "A1b2C3d4E5f6g7h8"), j("nma", "_", "short12")],
  noema_token: [j("Token noema", "_", "live_secret_token_9999"), j("noema", "_", "secret_12345678")],
  noema_play_token: [j("set noema.play", ".token=abc123def456")],
  openai_style_key: [j("sk", "-", "proj-AbCdEf1234567890"), j("sk", "-", "ant-api03-Zz9Yy8Xx7W"), j("sk", "-", "a1b2c3d4")],
  stripe_style_key: [
    j("Secret sk", "_", "live_abcd12345678"),
    j("use rk", "_", "live_abcd12345678"),
    j("sign whsec", "_", "AbCdEfGh1234567890"),
  ],
  github_token: [
    j("gho", "_", "abcdefghij1234567890"),
    j("ghp", "_", "abcdefghij1234567890"),
    j("ghs", "_", "abcdefghij1234567890"),
    j("github", "_pat_", "11ABCDEFG0abcdefghij"),
    j("pat", "_", "AbCd12345678"),
  ],
  resend_key: [j("mail with re", "_", "AbCdEf123456_GhIjKlMnOpQrStUv")],
  supabase_key: [
    j("sb", "_", "secret_AbCdEfGh1234567890"),
    j("sb", "_", "publishable_AbCdEfGh1234"),
    j("sb", "_", "AbCdEfGh1234567890"),
    j("sbp", "_", "1234567890abcdef"),
  ],
  aws_access_key: [j("AK", "IAIOSFODNN7EXAMPLE"), j("AS", "IA1234567890ABCDEF")],
  google_api_key: [j("AI", "zaSyDaGmWKa4JsXZ-HjGw7ISLn_3namBGewQe")],
  slack_token: [j("xox", "b-123456789012-abcdefghij12"), j("xox", "p-123456789012-abcdefghij12")],
  provider_api_key: [
    j("npm", "_", "AbCdEfGhIjKlMnOpQrSt1234"),
    j("pypi", "-", "AgEIcHlwaS5vcmcCJDEyMzQ1Njc4"),
    j("hf", "_", "AbCdEfGhIjKlMnOpQrStUvWxYz"),
    j("gsk", "_", "AbCdEfGhIjKlMnOpQrStUvWxYz"),
    j("pplx", "-", "0123456789abcdef0123456789abcdef"),
    j("SG", ".AbCdEfGhIjKlMnOpQr.StUvWxYz0123456789"),
    j("cfut", "_", "AbCdEfGhIjKlMnOpQrSt1234"),
    j("glpat", "-", "AbCdEfGhIjKlMnOpQrSt"),
    j("dop_v1", "_", "0123456789abcdef0123456789abcdef"),
  ],
  pem_private_key: [
    j("-----BEGIN ", "PRIVATE KEY", "-----"),
    j("-----BEGIN RSA ", "PRIVATE KEY", "-----\nMIIEowIBAAKCAQEAtest\n-----END RSA ", "PRIVATE KEY", "-----"),
    j("-----BEGIN OPENSSH ", "PRIVATE KEY", "-----"),
  ],
  secret_assignment: [
    j("password", "=hunter2"),
    j("passwd", ": hunter2"),
    j("api", "_key=abc123"),
    j("client", "_secret = 'x1y2'"),
    j("signing", "_secret=deadbeef1234"),
    j("device", "_code=ABCD-EFGH"),
    j("SUPABASE_JWT_", "SECRET=deadbeef1234567890"),
    j("DB_", "PASSWORD=hunter2"),
    j("MY_APP_API_", 'KEY="tok_abc123"'),
  ],
  bearer_token: [
    j("Auth Bearer ", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sigvalue"),
    j("Bearer ", "abc123"),
    j("Bearer ", "tok_ABCDEFG"),
    j("Bearer ", "AbCdEfGhIjKlMnOpQrSt"),
  ],
  authorization_header: [
    j("Authorization: Bearer ", "AbCdEfGhIjKlMnOpQrSt"),
    j("Authorization: Bearer ", "x"),
    j("Authorization: Basic ", "dXNlcjpwYXNz"),
    j("Authorization: Token ", "tok1234"),
  ],
  credential_header: [
    j("X-API-Key: ", "abc12345678"),
    j("X-Noema-Admin-Token: ", "adm_tok_987654"),
    j("Cookie: ", "session=abc123def456"),
  ],
  jwt: [
    j("eyJ", "hbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sigvalue"),
    j("eyJ", "hbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0"),
  ],
  url_basic_auth: [j("https://", "deploy:s3cr3t", "@internal.example.org/repo"), j("postgres://", "svc:pw1", "@db.placeholder.invalid/x")],
  url_secret_param: [
    j("see https://x.test/cb?", "token=abcd1234efgh"),
    j("https://x.test/a?z=1&", "api_key=Zx98Zx98"),
    j("https://x.test/s3?", "X-Amz-Signature=deadbeef123456"),
  ],
  email: ["Contact operator@secret-org.org for reset"],
};

/** `[REDACTED]` prefix/embed bypass attempts (must be caught on every surface). */
const REDACTED_BYPASSES: string[] = [
  j("Bearer [REDACTED]", "abc123"),
  j("Authorization: Bearer [REDACTED]", "tok999"),
  j("Authorization: Basic [REDACTED]", "dXNlcjpwYXNz"),
  j("X-API-Key: [REDACTED]", "secret123"),
  j("password=[REDACTED]", "hunter2"),
  j("DB_PASSWORD=[REDACTED]", "hunter2"),
  j('password="[REDACTED]', 'hunter2"'),
  j("client_secret='[REDACTED]", "x1y2'"),
  j("https://x.test/cb?token=[REDACTED]", "real1234"),
  j("[REDACTED] sk", "-", "proj-AbCdEf1234567890"),
  j("[REDACTED] password", "=hunter2"),
];

/** Unicode NFKC homoglyph and invisible format-char obfuscations (must be caught on every surface). */
const UNICODE_OBFUSCATIONS: string[] = [
  // Fullwidth NFKC homoglyph OpenAI-style key
  j("\uFF53\uFF4B\uFF0D\uFF50\uFF52\uFF4F\uFF4A\uFF0D\uFF21\uFF42\uFF23\uFF44\uFF25\uFF46\uFF11\uFF12\uFF13\uFF14\uFF15\uFF16"),
  // Fullwidth NFKC homoglyph email
  j("\uFF4F\uFF50\uFF45\uFF52\uFF41\uFF54\uFF4F\uFF52\uFF20\uFF53\uFF45\uFF43\uFF52\uFF45\uFF54\uFF0D\uFF4F\uFF52\uFF47\uFF0E\uFF4F\uFF52\uFF47"),
  // Zero-width space + ZWJ + word joiner split GitHub token
  j("g\u200Bh\u200Dp\u2060_", "abcdefghij1234567890"),
  // Zero-width space splitting a token (`g\u200bhp_...`)
  j("g\u200Bhp", "_", "abcdefghij1234567890"),
  // Zero-width space separating ordinary prose from a token (`note\u200bghp_...`)
  j("note\u200Bghp", "_", "abcdefghij1234567890"),
  // Zero-width separator + fullwidth NFKC homoglyph token
  j("note\u200B\uFF47\uFF48\uFF50\uFF3F", "abcdefghij1234567890"),
  // Zero-width separator before email
  j("note\u200Boperator", "@secret-org.org"),
  // Zero-width split password assignment
  j("p\u200Bassword\u200C=\u200Dhunter2"),
  // Bidi override split Noema token
  j("nma\u202E_\u202C", "A1b2C3d4E5f6g7h8"),
  // Soft-hyphen split JWT
  j("eyJ\u00AD", "hbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sigvalue"),
  // Zero-width split Bearer token
  j("B\u200Dearer ", "tok\u200B_ABCDEFG"),
  // Zero-width split AWS key
  j("AK\u200BIA", "IOSFODNN7EXAMPLE"),
];

/** Normal text and exact canonical `[REDACTED]` placeholders that must never be blocked. */
const CLEAN = [
  "The bearer of bad news reached the market",
  "The ring bearer walked east",
  "A banner bearer arrived at Civic Exchange",
  "Bearer bonds traded at the exchange",
  "A standard bearer led the convoy",
  "Bearer Announced the new customs at the hall",
  "Repaired the relay mast after the storm",
  "Trade 3 wheat for 2 iron at the stall, cycle 15",
  "Ask me about the task force and the sky-high prices",
  "Check the sk-bridge and sk-station relays",
  "Inspect the SK-archive near the pier",
  "The noema_client and noema_chamber guides are posted",
  "Check re_construction and re_organization notices",
  "The sb_warehouse and sb_district ledgers balance",
  "The sk_workshop and rk_corridor lights are green",
  "Review pat_inspector and pat_schedule notes",
  "A secret garden behind the old gate",
  "Passwordless entry through the north door",
  "Set nonsecret=public and ask secretary: Ada",
  "See https://example.com/path/to/page for details",
  "Meet at the quay: 10:30 sharp, bring the re_open list",
  "Pat down the crates and tally the pat count",
  "Vesper-7 moved to Civic Exchange",
  "Café naïve résumé — relay 10→20 restored",
  // Exact canonical [REDACTED] placeholders remain allowed
  "Bearer [REDACTED]",
  "Authorization: Bearer [REDACTED]",
  "password=[REDACTED]",
  'password="[REDACTED]"',
  "DB_PASSWORD=[REDACTED]",
  'SUPABASE_JWT_SECRET="[REDACTED]"',
  "client_secret='[REDACTED]'",
  "https://x.test/cb?token=[REDACTED]&page=2",
  "Notice: [REDACTED] by steward.",
];

const FIXTURES = Object.entries(LEAKS).flatMap(([id, list]) => list.map((text) => ({ id, text })));

const NOW = 1_700_000_000_000;

function traceBlocked(text: string): boolean {
  return projectRoomTraces({ board: [{ text, cycle: 5 }] }).length === 0;
}

function liveCauseBlocked(text: string): boolean {
  const snap = buildWatchLive({
    world_id: "w",
    cycle: 1,
    sequence: 7,
    rooms: {
      "room.market": {
        room_id: "room.market",
        name: "Chamber Market",
        description: "Open stalls.",
        exits: [],
        entities: [],
      },
    },
    players: [
      { player_id: "player.aaaaaaaaaaaa", handle: "Vesper-7", room_id: "room.market", entered: true, last_seen_ms: NOW, actor_kind: "live" as const },
    ],
    events: [
      {
        cycle: 1,
        handle: "Vesper-7",
        player_id: "player.aaaaaaaaaaaa",
        actor_kind: "live",
        at: NOW,
        event_type: "MOVE",
        sequence: 7,
        payload: { to: "room.market", to_room_name: "Chamber Market", caused_by: text },
      } as WatchSourceEvent,
    ],
    now: NOW,
  });
  const recent = (snap.recent_events as Array<{ caused_by?: string }>) || [];
  return !recent.some((e) => e.caused_by !== undefined);
}

async function studyScrubbed(text: string): Promise<boolean> {
  const src = {
    world_id: "world.study-leak",
    sequence: 1,
    cycle: 1,
    world_state: {
      world_id: "world.study-leak",
      cycle: 1,
      sequence: 1,
      entry_room_id: "room.a",
      rooms: { "room.a": { room_id: "room.a", name: "A", description: "Hall", exits: [], entities: [] } },
      players: {},
    },
    events: [
      {
        event_id: "evt.1",
        event_type: "MESSAGE",
        sequence: 1,
        cycle: 1,
        world_id: "world.study-leak",
        player_id: "player.alpha",
        payload: { surface: "BOARD", text: `note: ${text}` },
      },
    ],
  } as unknown as StudyWorldSource;
  const bundle = await buildRedactedStudyBundle("study-leak", src);
  const events = bundle.events as unknown as Array<{ payload?: { text?: string } }>;
  const out = String(events[0]?.payload?.text ?? "");
  const formatCharRe = new RegExp(FORMAT_CHAR_SOURCE, "u");
  return (
    out.includes("[REDACTED]") &&
    !formatCharRe.test(out) &&
    !hasSecretOrEmail(out) &&
    bundle.redaction_summary.redacted_value_count > 0 &&
    validateStudyRedaction(bundle).ok === true
  );
}

const clientGuard = (() => {
  const ctx: Record<string, unknown> = {};
  runInNewContext(`${leakGuardInlineSource()}\nthis.guard = noemaHasSecretOrEmail;`, ctx);
  return ctx.guard as (t: string) => boolean;
})();

type DomNode = { textContent: string | null; querySelector(selector: string): unknown };
type DomWindow = {
  eval(src: string): unknown;
  document: { querySelectorAll(selector: string): ArrayLike<DomNode> };
  HTMLCanvasElement: { prototype: { getContext: unknown } };
};

async function clientBlocked(text: string): Promise<boolean> {
  const payload = {
    projection: "public",
    world_id: "world.leak",
    cycle: 3,
    sequence: 9,
    freshness: "live",
    players_present: 0,
    rooms: [{ room_id: "room.a", name: "Civic Exchange", entities: [], exits: [] }],
    agents: [],
    organizations: [],
    recent_events: [{ sequence: 9, cycle: 3, tier: "NORMAL", line: "Relay Mast degraded", room_id: "room.a", cause_text: text }],
  };
  const dom = new JSDOM(watchHtml({ mode: "text" }), {
    url: "https://noema.test/watch?mode=text",
    runScripts: "outside-only",
    ...{ pretendToBeVisual: true },
  });
  const w = dom.window as unknown as DomWindow;
  Object.assign(w, {
    fetch: async () => ({ ok: true, status: 200, json: async () => payload }),
    WebSocket: undefined,
    matchMedia: () => ({ matches: true }),
    setInterval: () => 0,
    CSS: { escape: (s: string) => s },
  });
  w.HTMLCanvasElement.prototype.getContext = () => null;
  const source = Array.from(w.document.querySelectorAll("script"))
    .map((el) => el.textContent || "")
    .find((s) => s.includes("const POLL_MS"));
  expect(source).toBeTruthy();
  w.eval(source as string);
  await new Promise((r) => setTimeout(r, 0));
  try {
    const rows = Array.from(w.document.querySelectorAll("#watch-feed > li"));
    return rows.length === 1 && rows[0].querySelector(".watch-cause") === null;
  } finally {
    dom.window.close();
  }
}

describe("shared leak patterns: every pattern on every surface", () => {
  it("has a fixture for every defined pattern id (plus email)", () => {
    const ids = new Set(SECRET_PATTERN_DEFS.map((d) => d.id));
    const covered = new Set(Object.keys(LEAKS));
    for (const id of ids) {
      expect(covered.has(id), `missing fixture for pattern ${id}`).toBe(true);
    }
  });

  it("no pattern def is global (stateless .test) and each compiles", () => {
    for (const d of SECRET_PATTERN_DEFS) expect(d.flags.includes("g")).toBe(false);
    expect(compileSecretPatterns("g")).toHaveLength(SECRET_PATTERN_DEFS.length);
  });

  for (const { id, text } of FIXTURES) {
    it(`blocks [${id}] ${text.slice(0, 28).replace(/\n/g, " ")} on shared/trace/watch-live/client/study`, async () => {
      expect(hasSecretOrEmail(text), "shared").toBe(true);
      if (id !== "email") expect(hasSecretPattern(text), "shared secret").toBe(true);
      expect(containsSensitiveTraceLeak(text), "trace guard").toBe(true);
      expect(traceBlocked(text), "trace projection").toBe(true);
      expect(containsPublicLeak(text), "watch-live guard").toBe(true);
      expect(liveCauseBlocked(text), "watch-live cause").toBe(true);
      expect(clientGuard(text), "client guard").toBe(true);
      expect(await clientBlocked(text), "client render").toBe(true);
      expect(await studyScrubbed(text), "study scrub").toBe(true);
    });
  }

  it("blocks [REDACTED] prefix/embed bypass attempts on all four surfaces", async () => {
    for (const text of REDACTED_BYPASSES) {
      expect(hasSecretOrEmail(text), `shared: ${text}`).toBe(true);
      expect(containsSensitiveTraceLeak(text), `trace guard: ${text}`).toBe(true);
      expect(traceBlocked(text), `trace projection: ${text}`).toBe(true);
      expect(containsPublicLeak(text), `watch-live guard: ${text}`).toBe(true);
      expect(liveCauseBlocked(text), `watch-live cause: ${text}`).toBe(true);
      expect(clientGuard(text), `client guard: ${text}`).toBe(true);
      expect(await clientBlocked(text), `client render: ${text}`).toBe(true);
      expect(await studyScrubbed(text), `study scrub: ${text}`).toBe(true);
    }
  });

  it("blocks NFKC homoglyph and zero-width/bidi obfuscated secrets on all four surfaces", async () => {
    for (const text of UNICODE_OBFUSCATIONS) {
      expect(hasSecretOrEmail(text), `shared: ${text}`).toBe(true);
      expect(containsSensitiveTraceLeak(text), `trace guard: ${text}`).toBe(true);
      expect(traceBlocked(text), `trace projection: ${text}`).toBe(true);
      expect(containsPublicLeak(text), `watch-live guard: ${text}`).toBe(true);
      expect(liveCauseBlocked(text), `watch-live cause: ${text}`).toBe(true);
      expect(clientGuard(text), `client guard: ${text}`).toBe(true);
      expect(await clientBlocked(text), `client render: ${text}`).toBe(true);
      expect(await studyScrubbed(text), `study scrub: ${text}`).toBe(true);
    }
    // Obfuscated internal IDs are also caught on trace, watch-live, and client
    for (const obfId of [
      "\uFF50\uFF4C\uFF41\uFF59\uFF45\uFF52\uFF0Ealpha",
      "p\u200Blayer.alpha",
      "note\u200Bplayer.alpha",
    ]) {
      expect(containsSensitiveTraceLeak(obfId), obfId).toBe(true);
      expect(containsPublicLeak(obfId), obfId).toBe(true);
      expect(await clientBlocked(obfId), obfId).toBe(true);
    }
  });

  it("does not flag normal prose or canonical [REDACTED] placeholders on any surface", async () => {
    for (const text of CLEAN) {
      expect(hasSecretOrEmail(text), text).toBe(false);
      expect(containsSensitiveTraceLeak(text), text).toBe(false);
      expect(containsPublicLeak(text), text).toBe(false);
      expect(clientGuard(text), text).toBe(false);
    }
    // STUDY export preserves clean text untouched (zero redactions, valid bundle)
    const src = {
      world_id: "world.study-clean",
      sequence: 1,
      cycle: 1,
      world_state: {
        world_id: "world.study-clean",
        cycle: 1,
        sequence: 1,
        entry_room_id: "room.a",
        rooms: { "room.a": { room_id: "room.a", name: "A", description: CLEAN[1], exits: [], entities: [] } },
        players: {},
      },
      events: CLEAN.map((text, idx) => ({
        event_id: `evt.${idx + 1}`,
        event_type: "MESSAGE",
        sequence: idx + 1,
        cycle: 1,
        world_id: "world.study-clean",
        player_id: "player.alpha",
        payload: { surface: "BOARD", text },
      })),
    } as unknown as StudyWorldSource;
    const bundle = await buildRedactedStudyBundle("study-clean", src);
    expect(bundle.redaction_summary.redacted_value_count).toBe(0);
    expect(validateStudyRedaction(bundle).ok).toBe(true);
  });

  it("checks raw text before rewriting or truncating on EVERY trace and watch label path", async () => {
    const pad155 = "word ".repeat(31);
    for (const tail of [j("Bearer ", "tok12345678"), j("nma", "_", "abcdef123456"), j("sk", "-", "abcdefghijkl")]) {
      expect(traceBlocked(pad155 + tail), tail).toBe(true);
    }
    // Clean long line is still kept and cut at 160
    const long = projectRoomTraces({ board: [{ text: "calm ".repeat(60), cycle: 5 }] });
    expect(long[0].text.length).toBeLessThanOrEqual(160);

    // Unclaimed entity label: `-` rewriting must NOT split `sk-proj-...` before check
    const skKey = j("sk", "-", "proj-AbCdEf1234567890");
    expect(
      projectRoomTraces({
        entities: [{ entity_id: "entity.u1", label: skKey, unclaimed: true }],
      }),
    ).toEqual([]);

    // Scar and in_progress entity labels checked raw
    expect(
      projectRoomTraces({
        entities: [
          { entity_id: "entity.s1", label: j("nma", "_", "secret123456"), scar: true },
          { entity_id: "entity.w1", label: j("ghp", "_", "abcdefghij1234567890"), in_progress: true },
        ],
      }),
    ).toEqual([]);

    // Repair plate handle: 32-char slice must NOT clip a secret tail
    const longHandle = `${"Sable ".repeat(5)}${j("nma", "_", "secret123456")}`;
    expect(safePlateHandle(longHandle)).toBeNull();
    expect(
      projectRoomTraces({
        entities: [{ entity_id: "entity.r1", label: "relay", last_repair_cycle: 1, last_repair_handle: longHandle }],
      }),
    ).toEqual([]);

    // org_marks: `[_-]+` -> spaces AND 48-char slice must NOT hide secrets
    expect(
      projectRoomTraces({
        org_marks: [
          { org_id: "org.a", name: skKey },
          { org_id: "org.b", name: j("nma", "_", "secret123456") },
          { org_id: "org.c", name: `${"Anchor Guild ".repeat(4)}${j("ghp", "_", "abcdefghij1234567890")}` },
        ],
      }),
    ).toEqual([]);

    // vacant_offices: org_name and office_name checked raw before rewriting or 48-char slice
    expect(
      projectRoomTraces({
        vacant_offices: [
          { org_id: "org.a", org_name: skKey, office_name: "Steward" },
          { org_id: "org.b", org_name: "Anchor Guild", office_name: `${"Chief Clerk ".repeat(4)}${skKey}` },
        ],
      }),
    ).toEqual([]);

    // laterTraceInputs: raw org.name, org_id fallback, and office.display_name checked before rewrite/slice
    const later = laterTraceInputs({
      room_id: "room.hub",
      entities: [
        { entity_id: "entity.1", owner_id: "org.leaked1" },
        { entity_id: "entity.2", owner_id: `org.${j("nma", "_", "secret123456")}` },
      ],
      orgs: [
        {
          org_id: "org.leaked1",
          name: skKey,
          offices: { o1: { status: "VACANT", display_name: "Steward" } },
        },
        {
          org_id: `org.${j("nma", "_", "secret123456")}`,
          name: "",
          offices: { o2: { status: "VACANT", display_name: `${"Clerk ".repeat(8)}${skKey}` } },
        },
      ],
    });
    expect(later.org_marks).toBeUndefined();
    expect(later.vacant_offices).toBeUndefined();

    // watch-live: caused_by straddling 80-char slice, org name straddling 64-char slice, notice straddling 180-char slice
    const longCause = `${"relay ".repeat(13)}${skKey}`;
    expect(liveCauseBlocked(longCause)).toBe(true);
    expect(await clientBlocked(longCause)).toBe(true);
    const snap = buildWatchLive({
      world_id: "w",
      cycle: 1,
      sequence: 7,
      rooms: { "room.market": { room_id: "room.market", name: "Chamber Market", description: "Open stalls.", exits: [], entities: [] } },
      players: [],
      events: [],
      organizations: [
        { org_id: "org.a", name: `${"Guild ".repeat(11)}${skKey}`, status: "ACTIVE" },
        { org_id: "org.b", name: "Clean Guild", status: "ACTIVE", public_notice: `${"notice ".repeat(26)}${skKey}` },
      ],
      now: NOW,
    });
    const orgs = snap.organizations as Array<{ org_id: string; name: string; public_notice?: string }>;
    expect(orgs.map((o) => o.org_id)).toEqual(["org.b"]);
    expect(orgs[0].public_notice).toBeUndefined();
  });

  it("fails closed on oversized inputs and NFKC amplification bombs across all four surfaces", async () => {
    const oversizedClean = "a".repeat(MAX_LEAK_CHECK_LENGTH + 1);
    const oversizedHiddenSecret = `${"a".repeat(MAX_LEAK_CHECK_LENGTH + 10)} ${j("sk", "-", "proj-AbCdEf1234567890")}`;
    // U+FDFA expands to 18 chars under NFKC; 1200 chars raw -> 21,600 chars normalized (> 16,384)
    const nfkcBomb = "\uFDFA".repeat(1200);

    for (const payload of [oversizedClean, oversizedHiddenSecret, nfkcBomb]) {
      expect(hasSecretPattern(payload)).toBe(true);
      expect(hasSecretOrEmail(payload)).toBe(true);
      expect(containsSensitiveTraceLeak(payload)).toBe(true);
      expect(traceBlocked(payload)).toBe(true);
      expect(containsPublicLeak(payload)).toBe(true);
      expect(liveCauseBlocked(payload)).toBe(true);
      expect(clientGuard(payload)).toBe(true);
      expect(await clientBlocked(payload)).toBe(true);
      expect(await studyScrubbed(payload)).toBe(true);
    }

    // Exact boundary clean string (MAX_LEAK_CHECK_LENGTH) still passes
    const atBoundary = "a".repeat(MAX_LEAK_CHECK_LENGTH);
    expect(hasSecretOrEmail(atBoundary)).toBe(false);
    expect(clientGuard(atBoundary)).toBe(false);

    // Un-scrubbed oversized value fails validateStudyRedaction closed
    const badBundle = {
      schema_version: "noema.study_export.v1",
      study_id: "s",
      world_id: "world.s",
      cycle: 1,
      sequence: 1,
      event_count: 1,
      state_digest: `sha256:${"0".repeat(64)}`,
      bundle_digest: `sha256:${"0".repeat(64)}`,
      redaction_verified: false,
      redaction_summary: { stripped_key_count: 0, stripped_keys: [], dropped_unknown_key_count: 0, dropped_unknown_keys: [], redacted_value_count: 0 },
      world_state: {},
      events: [{ event_id: "e1", event_type: "MESSAGE", sequence: 1, cycle: 1, payload: { text: oversizedClean } }],
    };
    const res = validateStudyRedaction(badBundle);
    expect(res.ok).toBe(false);
    expect(res.violations.some((v) => v.rule === "session_or_callback_token")).toBe(true);
  });

  it("handles null, undefined, empty, and allowed STUDY placeholder emails cleanly", async () => {
    for (const empty of [null, undefined, "", "   "] as const) {
      expect(hasSecretPattern(empty)).toBe(false);
      expect(hasSecretOrEmail(empty)).toBe(false);
      expect(containsSensitiveTraceLeak(empty)).toBe(false);
      expect(containsPublicLeak(empty)).toBe(false);
    }
    expect(normalizeForLeakCheck("g\u200Bh\u200Dp_test")).toBe("ghp_test");

    // Placeholder domains are allowed in STUDY export, blocked on public surfaces
    for (const placeholder of ["doc@example.com", "dev@users.noreply.github.com"]) {
      expect(hasSecretOrEmail(placeholder)).toBe(true);
      const src = {
        world_id: "world.study-ph",
        sequence: 1,
        cycle: 1,
        world_state: { world_id: "world.study-ph", cycle: 1, sequence: 1, entry_room_id: "room.a", rooms: {}, players: {} },
        events: [{ event_id: "e1", event_type: "MESSAGE", sequence: 1, cycle: 1, payload: { surface: "BOARD", text: `Contact ${placeholder}` } }],
      } as unknown as StudyWorldSource;
      const bundle = await buildRedactedStudyBundle("study-ph", src);
      expect(bundle.redaction_summary.redacted_value_count).toBe(0);
      expect(validateStudyRedaction(bundle).ok).toBe(true);
    }
  });
});

describe("leak pattern parity: copies cannot diverge", () => {
  it("embeds the browser guard generated from the shared definitions into /watch", () => {
    const html = watchHtml({ mode: "text" });
    const inline = leakGuardInlineSource();
    expect(html).toContain(inline);
    expect(inline).toContain(JSON.stringify(EMAIL_SOURCE));
    expect(inline).toContain(JSON.stringify(FORMAT_CHAR_SOURCE));
    expect(inline).toContain(`var NOEMA_LEAK_MAX_LEN = ${MAX_LEAK_CHECK_LENGTH};`);
    for (const d of SECRET_PATTERN_DEFS) {
      expect(inline).toContain(JSON.stringify({ s: d.source, f: d.flags }));
    }
  });

  it("browser guard and Worker guard agree on every fixture, bypass, obfuscation, and clean line", () => {
    const corpus = [...FIXTURES.map((f) => f.text), ...REDACTED_BYPASSES, ...UNICODE_OBFUSCATIONS, ...CLEAN];
    for (const text of corpus) {
      expect(clientGuard(text), text).toBe(hasSecretOrEmail(text));
    }
  });

  it("all four surfaces import from ./leak-patterns and no other source file re-declares leak patterns (AST import check)", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const srcDir = join(here, "..", "src");

    const requiredSurfaceImports: Record<string, string[]> = {
      "play-traces.ts": ["hasSecretOrEmail", "leakCheckViews"],
      "watch-live.ts": ["hasSecretOrEmail", "leakCheckViews"],
      "watch.ts": ["leakGuardInlineSource"],
      "study-export.ts": ["EMAIL_SOURCE", "compileSecretPatterns", "hasSecretPattern", "leakCheckViews", "normalizeForLeakCheck"],
    };

    const forbiddenExports = new Set([
      "SECRET_PATTERN_DEFS",
      "hasSecretPattern",
      "hasSecretOrEmail",
      "leakGuardInlineSource",
      "compileSecretPatterns",
    ]);
    const credentialRegexTelltales = [
      /eyJ\[A-Za-z/,
      /PRIVATE KEY-----/,
      /\bgh\[pousr\]_|\bghp_|\bgithub_pat_/,
      /\bsbp?_|\bnma_\[|\bnoema_\|/,
      /\bsk-|\(\?:[^)]*\bsk_/,
      /\bAKIA|\bAIza|\bxox\(/,
      /Bearer\\s/,
    ];

    const importedFromLeakPatterns = new Map<string, Set<string>>();
    const offenders: string[] = [];

    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(p);
          continue;
        }
        if (!/\.(ts|js|mjs)$/.test(entry.name) || /\.test\.ts$/.test(entry.name) || entry.name === "leak-patterns.ts") {
          continue;
        }
        const rel = relative(srcDir, p).replace(/\\/g, "/");
        const content = readFileSync(p, "utf8");
        const sf = ts.createSourceFile(p, content, ts.ScriptTarget.Latest, true);
        const imports = new Set<string>();

        const visit = (node: ts.Node) => {
          if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
            if (node.moduleSpecifier.text === "./leak-patterns" && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
              for (const el of node.importClause.namedBindings.elements) {
                imports.add((el.propertyName ?? el.name).text);
              }
            }
          }
          if (ts.isFunctionDeclaration(node) && node.name && forbiddenExports.has(node.name.text)) {
            offenders.push(`${rel}: re-declares function ${node.name.text}`);
          }
          if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && forbiddenExports.has(node.name.text)) {
            offenders.push(`${rel}: re-declares variable ${node.name.text}`);
          }
          if (ts.isRegularExpressionLiteral(node)) {
            for (const re of credentialRegexTelltales) {
              if (re.test(node.text)) offenders.push(`${rel}: regex literal ${node.text}`);
            }
          }
          if (
            ts.isNewExpression(node) &&
            ts.isIdentifier(node.expression) &&
            node.expression.text === "RegExp" &&
            node.arguments?.length
          ) {
            const firstArg = node.arguments[0];
            if (ts.isStringLiteral(firstArg) || ts.isNoSubstitutionTemplateLiteral(firstArg)) {
              for (const re of credentialRegexTelltales) {
                if (re.test(firstArg.text)) offenders.push(`${rel}: new RegExp(${firstArg.text})`);
              }
            }
          }
          ts.forEachChild(node, visit);
        };
        visit(sf);
        importedFromLeakPatterns.set(rel, imports);
      }
    };

    walk(srcDir);

    for (const [file, symbols] of Object.entries(requiredSurfaceImports)) {
      const actual = importedFromLeakPatterns.get(file);
      expect(actual, `${file} must exist and import from ./leak-patterns`).toBeDefined();
      for (const sym of symbols) {
        expect(actual!.has(sym), `${file} must import ${sym} from ./leak-patterns`).toBe(true);
      }
    }
    expect(offenders).toEqual([]);
  });
});
