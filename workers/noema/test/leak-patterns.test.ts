/**
 * Shared leak-pattern fixtures (Noema #1031 follow-up, #1032 item 2).
 *
 * Every pattern is exercised on every surface: the shared module, public traces,
 * the /watch projection, the /watch browser client, and the STUDY export scrub.
 * A parity test keeps the copies from diverging again. Fixture strings are fake
 * and assembled from parts so secret scanners never see a contiguous token.
 */
import { readFileSync, readdirSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import {
  EMAIL_SOURCE,
  SECRET_PATTERN_DEFS,
  compileSecretPatterns,
  hasSecretOrEmail,
  hasSecretPattern,
  leakGuardInlineSource,
} from "../src/leak-patterns";
import { containsSensitiveTraceLeak, projectRoomTraces } from "../src/play-traces";
import { buildWatchLive, containsPublicLeak, type WatchSourceEvent } from "../src/watch-live";
import { buildRedactedStudyBundle, validateStudyRedaction, type StudyWorldSource } from "../src/study-export";
import { watchHtml } from "../src/watch";

const j = (...parts: string[]) => parts.join("");

/** id -> fake leaking strings (each must be blocked on every surface). */
const LEAKS: Record<string, string[]> = {
  nma_token: [j("key nma", "_", "A1b2C3d4E5f6g7h8"), j("nma", "_", "short12")],
  noema_token: [j("Token noema", "_", "live_secret_token_9999")],
  noema_play_token: [j("set noema.play", ".token=abc123def456")],
  openai_style_key: [j("sk", "-", "proj-AbCdEf1234567890"), j("sk", "-", "ant-api03-Zz9Yy8Xx7W")],
  stripe_style_key: [j("Secret sk", "_", "live_abcd12345678"), j("use rk", "_", "live_abcd12345678")],
  github_token: [
    j("gho", "_", "abcdefghij1234567890"),
    j("ghp", "_", "abcdefghij1234567890"),
    j("ghs", "_", "abcdefghij1234567890"),
    j("github", "_pat_", "11ABCDEFG0abcdefghij"),
  ],
  resend_key: [j("mail with re", "_", "AbCdEf123456_GhIjKlMnOpQrStUv")],
  supabase_key: [j("sb", "_", "secret_AbCdEfGh1234567890"), j("sb", "_", "publishable_AbCdEfGh1234"), j("sb", "_", "AbCdEfGh1234567890")],
  pem_private_key: [
    j("-----BEGIN ", "PRIVATE KEY", "-----"),
    j("-----BEGIN RSA ", "PRIVATE KEY", "-----\nMIIEowIBAAKCAQEAtest\n-----END RSA ", "PRIVATE KEY", "-----"),
    j("-----BEGIN OPENSSH ", "PRIVATE KEY", "-----"),
  ],
  secret_assignment: [j("password", "=hunter2"), j("passwd", ": hunter2"), j("api", "_key=abc123"), j("client", "_secret = 'x1y2'")],
  bearer_token: [
    j("Auth Bearer ", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sigvalue"),
    j("Bearer ", "abc123"),
    j("Bearer ", "x"),
    j("Bearer ", "tok_ABCDEFG"),
    j("Authorization: Bearer ", "AbCdEfGhIjKlMnOpQrSt"),
  ],
  jwt: [
    j("eyJ", "hbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sigvalue"),
    j("eyJ", "hbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0"),
  ],
  url_basic_auth: [j("https://", "deploy:s3cr3t", "@internal.example.org/repo"), j("postgres://", "svc:pw1", "@db.placeholder.invalid/x")],
  url_secret_param: [j("see https://x.test/cb?", "token=abcd1234efgh"), j("https://x.test/a?z=1&", "api_key=Zx98Zx98")],
  email: ["Contact operator@secret-org.org for reset"],
};

/** Normal text that must never be blocked (false-positive guard). */
const CLEAN = [
  "The bearer of bad news reached the market",
  "Repaired the relay mast after the storm",
  "Trade 3 wheat for 2 iron at the stall, cycle 15",
  "Ask me about the task force and the sky-high prices",
  "A secret garden behind the old gate",
  "Passwordless entry through the north door",
  "See https://example.com/path/to/page for details",
  "Meet at the quay: 10:30 sharp, bring the re_open list",
  "Pat down the crates and tally the pat count",
  "Vesper-7 moved to Civic Exchange",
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
  return out.includes("[REDACTED]") && validateStudyRedaction(bundle).ok === true;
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
    .find((text) => text.includes("const POLL_MS"));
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
      if (id === "authorization_header") continue; // covered through bearer_token fixtures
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

  it("does not flag normal text on any surface", async () => {
    for (const text of CLEAN) {
      expect(hasSecretOrEmail(text), text).toBe(false);
      expect(containsSensitiveTraceLeak(text), text).toBe(false);
      expect(containsPublicLeak(text), text).toBe(false);
      expect(clientGuard(text), text).toBe(false);
    }
  });

  it("checks before truncating so a token straddling the 160-char cut cannot pass (traces)", () => {
    const pad = "word ".repeat(31); // 155 chars
    for (const tail of [j("Bearer ", "tok12345678"), j("nma", "_", "abcdef123456"), j("sk", "-", "abcdefghijkl")]) {
      expect(traceBlocked(pad + tail), tail).toBe(true);
    }
    // a clean long line is still kept, cut at 160
    const long = projectRoomTraces({ board: [{ text: "calm ".repeat(60), cycle: 5 }] });
    expect(long[0].text.length).toBeLessThanOrEqual(160);
  });
});

describe("leak pattern parity: copies cannot diverge", () => {
  it("embeds the browser guard generated from the shared definitions into /watch", () => {
    const html = watchHtml({ mode: "text" });
    expect(html).toContain(leakGuardInlineSource());
    expect(leakGuardInlineSource()).toContain(JSON.stringify(EMAIL_SOURCE));
    for (const d of SECRET_PATTERN_DEFS) {
      expect(leakGuardInlineSource()).toContain(JSON.stringify({ s: d.source, f: d.flags }));
    }
  });

  it("browser guard and Worker guard agree on every fixture and clean line", () => {
    for (const text of [...FIXTURES.map((f) => f.text), ...CLEAN]) {
      expect(clientGuard(text), text).toBe(hasSecretOrEmail(text));
    }
  });

  it("no other source file re-declares credential patterns", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const srcDir = join(here, "..", "src");
    const telltales = [/eyJ\[A-Za-z/, /Bearer\\s/, /PRIVATE KEY-----/, /\(\?:[^)]*\bsk_/, /\bghp_/, /\bsbp_/, /\bnma_\[/, /\bnoema_\|/];
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, entry.name);
        if (entry.isDirectory()) walk(p);
        else if (/\.(ts|js|mjs)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) && entry.name !== "leak-patterns.ts") {
          const text = readFileSync(p, "utf8");
          for (const re of telltales) if (re.test(text)) offenders.push(`${p}: ${re}`);
        }
      }
    };
    walk(srcDir);
    expect(offenders).toEqual([]);
  });
});
