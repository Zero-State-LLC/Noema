import { describe, expect, it } from "vitest";
import { consequences } from "./trace-browser-qualification-fixture";
import { fourBeatFromResult } from "../src/play-ui";

describe("slice 30 consequence compatibility matrix", () => {
  it.each(consequences)("$id keeps internal classification and public token distinct", c => {
    expect(c.beat.outcome).toBe(c.outcome);
    expect(c.text).toContain(`\nHAPPENED\n${c.beat.tried}\n${c.publicOutcome}\n`);
    if (c.input.consequence) expect(c.text).toContain(c.input.consequence);
    expect(c.text).toContain("Energy 9\nAttention 8");
    expect(c.text).toContain("INSPECT relay");
    expect(c.text).not.toMatch(/BUDGET_EXCEEDED|WORLD_PAUSED|source_state_ref|entity\.relay|room\.qualification/);
  });

  it("never promotes an unavailable suggestion or raw exception to public consequence", () => {
    const beat = fourBeatFromResult({ command: "WAIT", ok: false, partial: true, errorCode: "INTERNAL",
      errorMessage: "TypeError: Cannot read property of undefined",
      affordances: [{ cmd: "HIDDEN", available: false }, { cmd: "LOOK", available: true }] });
    expect(beat.outcome).toBe("fail");
    expect(beat.next).toBe("LOOK");
    expect(beat.changed).toBe("The world could not apply that action.");
    expect(beat.advanced).toContain("INTERNAL");
  });
});
