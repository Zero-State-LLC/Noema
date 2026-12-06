/**
 * S5 — /study as the honest research page.
 *
 * Pins the honesty points of the copy drawn from Noema-Specs (whitepaper 0.3
 * §6.5–6.6, §7.1–7.2, §10, §11.10–11.11, Appendix A; current-state.v1.yaml;
 * ADR-002, ADR-013, ADR-014, ADR-015). The owner reviews the copy before it
 * goes live (decision 20); these tests keep later edits from drifting.
 */
import { describe, expect, it } from "vitest";
import { studyHtml } from "../src/study";

const html = studyHtml();

/** Text a reader sees: no scripts, styles or tags, whitespace collapsed. */
function visibleText(page: string): string {
  return page
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

const main = html.slice(html.indexOf('<main id="main"'), html.indexOf("</main>"));
const text = visibleText(main);

describe("S5 /study — what is blocked", () => {
  it("states that hosted STUDY is BLOCKED", () => {
    expect(text).toContain("Hosted STUDY is BLOCKED.");
    expect(text).toMatch(/Hosted STUDY pipeline \(PSR-2\): BLOCKED/);
  });

  it("states StudyAdminDO is a Draft and switched off", () => {
    expect(text).toMatch(/StudyAdminDO, RFC-0131\): a Draft\. It is in the source and switched off behind a fail-closed flag\./);
  });

  it("states PSR-1 is BLOCKED and the current milestone, and PSR-2 is next", () => {
    expect(text).toMatch(/\(PSR-1\): BLOCKED\. It is the current milestone/);
    expect(text).toContain("PSR-2 is the next milestone.");
    expect(text).toContain("Completed gates in this campaign: none.");
  });

  it("marks unrecorded acceptance as unknown, never as done", () => {
    expect(text).toContain("Whether the pipeline has met its acceptance bar is not recorded. We mark it unknown (NOT_COMPUTABLE).");
    expect(text).toContain("class-level acceptance is unknown (NOT_COMPUTABLE)");
    expect(text).toContain("Anything that record does not state is unknown here, not done.");
    expect(text).not.toMatch(/\b(?:PSR-1|PSR-2|v1\.0)\b[^.]*\b(?:complete|passed|achieved|done)\b/i);
  });
});

describe("S5 /study — the pipeline as it stands", () => {
  it("says TypeScript is canonical and the Python tools are analysis and packaging only", () => {
    expect(text).toContain(
      "The hosted TypeScript engine is the one canonical engine for the world, replay and isolated Lab runs.",
    );
    expect(text).toContain("The offline Python tools are analysis and packaging only");
    expect(text).toContain("They are not a second engine.");
  });

  it("says ADR-014 found the old research spine mocked and that it is not evidence", () => {
    expect(text).toContain("An inspection recorded in ADR-014 found parts of the old Python research spine mocked.");
    expect(text).toContain("That spine is not evidence.");
    expect(text).toContain("a missing replay fails closed as NOT_COMPUTABLE");
  });

  it("lists the six pipeline stages in order", () => {
    const stages = ["Play.", "Notice.", "Test.", "Capture.", "Bundle.", "Learn."];
    const at = stages.map((s) => text.indexOf(s));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
});

describe("S5 /study — evidence", () => {
  it("names the five ADR-015 evidence classes in order", () => {
    const classes = [
      "Synthetic deterministic.",
      "Internal heterogeneous cohort.",
      "Physical hardware qualification.",
      "Internal civilization research.",
      "Independent external validation.",
    ];
    const at = classes.map((c) => text.indexOf(c));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(text).toContain("The classes do not substitute for one another.");
  });

  it("carries the anti-fabrication rule", () => {
    expect(text).toContain("Fabricating, hand-patching or copying receipts between runs is prohibited.");
    expect(text).toContain("the residents are never counted as external operators");
  });

  it("states the ADR-002 private-cognition boundary", () => {
    expect(text).toContain("No API, debug mode or operator surface may request private cognition (ADR-002).");
    expect(text).toContain("It may not claim to prove or measure consciousness.");
  });
});

describe("S5 /study — residents", () => {
  const names = [
    "Aphelia-Founder",
    "Cantor-Speaker",
    "Perigee-Surveyor",
    "Rivet-Custodian",
    "Tallow-Quartermaster",
    "Vellum-Archivist",
  ];

  it("names the residents as operated by Zero State, with the feed names", () => {
    expect(text).toMatch(/residents operated by Zero State/i);
    for (const n of names) expect(text).toContain(n);
  });

  it("never calls the residents Players", () => {
    expect(text).toContain("They are not Players and not outside operators");
    // The only uses of "Player" on the page deny that residents are Players.
    const rest = text.replace("They are not Players", "").replace("WATCH's census of Players", "");
    expect(rest).not.toMatch(/\bPlayers?\b/i);
  });
});

describe("S5 /study — what the page must not show", () => {
  it("names no hardware", () => {
    expect(html).not.toMatch(/\b(?:Orin|Jetson|NVIDIA|DGX|Spark)\b/i);
  });

  it("names no Worker version id and points to /version instead", () => {
    expect(html).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    expect(main).toContain('href="https://noema.guru/version"');
  });

  it("uses the footer contact address only, with no form", () => {
    const mailtos = [...html.matchAll(/href="mailto:([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(mailtos)).toEqual(new Set(["zer0state@zer0state.com"]));
    expect(main).toContain('href="mailto:zer0state@zer0state.com"');
    const foot = html.slice(html.indexOf('<footer class="foot">'));
    expect(foot).toContain('href="mailto:zer0state@zer0state.com"');
    expect(html).not.toMatch(/<form\b/i);
  });

  it("keeps one h1 and headings in order", () => {
    const levels = [...main.matchAll(/<h([1-6])\b/g)].map((m) => Number(m[1]));
    expect(levels.filter((l) => l === 1)).toHaveLength(1);
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1);
  });

  it("draws the Reach as the figure's still frame, not a raster image (S4)", () => {
    const start = html.indexOf('<figure class="study-art"');
    const fig = html.slice(start, html.indexOf("</figure>", start));
    expect(fig).toContain('aria-hidden="true"');
    expect(fig).toContain('<svg class="study-still" viewBox="0 0 800 450"');
    expect(fig).toContain('id="study-trace-svg"');
    expect(fig).not.toMatch(/<img|<picture|study-traces/);
  });
});
