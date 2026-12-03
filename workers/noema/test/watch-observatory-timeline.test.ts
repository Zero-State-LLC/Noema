import { JSDOM } from "jsdom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const events = [
  { sequence: 10, line: "Relay failed", tier: "MAJOR", actor_label: "Tallow" },
  { sequence: 12, line: "Crew arrived", tier: "NORMAL", actor_label: "Nacre" },
  { sequence: 13, line: "Ambient light", tier: "MAJOR", event_source: "pulse" },
  { sequence: 14, line: "Signal restored", tier: "NOTABLE", consequence: "East line online" },
  { sequence: 15, line: "room.private", tier: "MAJOR" },
  { sequence: 20, line: "New office", tier: "MAJOR" },
];
let win: any;
let host: any;
let render: typeof import("../src/watch-observatory-client.js").renderTimeline;
beforeEach(async () => {
  win = new JSDOM("<main></main>").window;
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", win.document);
  host = win.document.querySelector("main");
  render = (await import("../src/watch-observatory-client.js")).renderTimeline;
});
afterEach(() => {
  win.close();
  vi.unstubAllGlobals();
});
const get = (selector: string) => host.querySelector(selector);

it("keeps keyboard controls mounted and scrubs only matching ledger events, including the newest", () => {
  const onScrub = vi.fn();
  const onFilter = vi.fn();
  const onReturnToLive = vi.fn();
  render(host, { events }, {});
  const notable = get(".obs-filter-bar button:nth-child(2)");
  notable.focus();
  render(host, { events, filter: "notable", replaySeq: 14 }, { onScrub, onFilter, onReturnToLive });
  expect(win.document.activeElement).toBe(notable);
  notable.click();
  expect(onFilter).toHaveBeenCalledWith("notable");
  const range = get(".obs-range");
  expect(range.max).toBe("2");
  expect(range.getAttribute("aria-valuetext")).toContain("sequence 14");
  get(".obs-scrubber-ctrls button:last-child").click();
  expect(onScrub).toHaveBeenCalledWith(20, events[5]);
  expect(onReturnToLive).not.toHaveBeenCalled();
  range.value = "0";
  range.dispatchEvent(new win.Event("input"));
  expect(onScrub).toHaveBeenLastCalledWith(10, events[0]);
  get(".obs-return-live").click();
  expect(onReturnToLive).toHaveBeenCalledOnce();
  expect(win.document.activeElement).toBe(range);
});

it("never substitutes unrelated records at a sparse replay cutoff", () => {
  const onScrub = vi.fn();
  render(host, { events, filter: "notable", replaySeq: 12 }, { onScrub });
  expect(get(".obs-replay-card")).toBeNull();
  expect(get(".obs-evidence").hidden).toBe(true);
  expect(host.textContent).not.toMatch(/Signal restored|Crew arrived|New office/);
  get(".obs-scrubber-ctrls button:first-child").click();
  expect(onScrub).toHaveBeenCalledWith(10, events[0]);
  get(".obs-scrubber-ctrls button:last-child").click();
  expect(onScrub).toHaveBeenLastCalledWith(14, events[3]);
});

it("bounds the public comparison to the filter and replay cutoff, clearing stale content", () => {
  const onScrub = vi.fn();
  const onLoadFiltered = vi.fn();
  render(host, { events, filter: "notable", replaySeq: 14 }, { onScrub });
  const panel = get(".obs-evidence");
  panel.open = true;
  expect(panel.textContent).toContain("Earliest · #10");
  expect(panel.textContent).toContain("Latest · #14");
  expect(panel.textContent).toContain("East line online");
  expect(panel.textContent).toContain("2 matching public records");
  expect(host.textContent).not.toMatch(/Ambient light|Crew arrived|New office|room\.private/);
  const inspect = get(".obs-inspect");
  inspect.focus();
  render(host, { events, filter: "notable", replaySeq: 14 }, { onScrub });
  expect(panel.open).toBe(true);
  expect(win.document.activeElement).toBe(get(".obs-inspect"));
  get(".obs-inspect").click();
  expect(onScrub).toHaveBeenCalledWith(14, events[3]);
  render(host, { events, filter: "followed" }, { onLoadFiltered });
  expect(get(".obs-scrubber-ctrls").hidden).toBe(true);
  expect(get(".obs-comparison").textContent).toBe("");
  get(".obs-pill-action").click();
  expect(onLoadFiltered).not.toHaveBeenCalled();
});

it("offers jumps only for explicit earlier sequences and keeps non-ledger identifiers out of the DOM", () => {
  const onJumpToSequence = vi.fn();
  render(host, { events: [
    { sequence: 9, line: "Signal loss", caused_by: "event.private" },
    { sequence: 10, line: "Crew arrived", caused_by: "event.20" },
    { sequence: 11, line: "Crew returned", caused_by: "event.10", cause_summary: "Crew arrived" },
  ] }, { onJumpToSequence });
  expect(host.querySelectorAll(".obs-cause-btn")).toHaveLength(1);
  expect(host.innerHTML).not.toContain("event.");
  get(".obs-cause-btn").click();
  expect(onJumpToSequence).toHaveBeenCalledWith(10);
});
