import { JSDOM } from "jsdom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
let renderInstitutions: typeof import("../src/watch-observatory-client.js").renderInstitutions;

const org = { kind: "org", label: "Stewards" };
const agent = { kind: "agent", label: "Wren" };
const third = { kind: "org", label: "Cooperative" };
const live = {
  projection: "public", world_id: "world.demo",
  organizations: [{ name: "Stewards", offices: [
    { title: "Speaker", status: "OCCUPIED", holder_label: "Rivet" },
    { title: "Clerk", status: "VACANT", holder_label: "Hidden" },
  ] }],
  public_agreements: [
    { agreement_type: "TRADE", parties: [org, agent, third], formed_cycle: 3, expires_cycle: 8 },
    { agreement_type: "ACCESS", parties: [org, { kind: "org", label: "Wren" }] },
  ],
};
let dom: JSDOM;
let host: any;
let win: any;
beforeEach(async () => {
  dom = new JSDOM("<main></main>");
  win = dom.window;
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("window", dom.window);
  renderInstitutions = (await import("../src/watch-observatory-client.js")).renderInstitutions;
  host = win.document.querySelector("main")!;
});
afterEach(() => { dom.window.close(); vi.unstubAllGlobals(); });

it("branches to every party and filters both views by kind and label", () => {
  renderInstitutions(host, live);
  expect(host.querySelectorAll(".obs-pact-party")).toHaveLength(5);
  const picker = host.querySelector("select")!;
  picker.selectedIndex = 2;
  picker.dispatchEvent(new win.Event("change"));
  expect(host.querySelectorAll(".obs-pact-party")).toHaveLength(3);
  expect(host.querySelector(".obs-pact")?.textContent).toContain("Cooperative");
  expect(host.querySelectorAll("table:last-of-type tbody tr[hidden]")).toHaveLength(1);
  picker.focus();
  renderInstitutions(host, live);
  expect(win.document.activeElement).toBe(picker);
  renderInstitutions(host, { ...live, public_agreements: [...live.public_agreements].reverse() });
  expect(host.querySelector(".obs-pact")?.textContent).toContain("TRADE");
  expect(win.document.activeElement).toBe(host.querySelector("select"));
  renderInstitutions(host, { ...live, world_id: "world.next" });
  expect(host.querySelectorAll(".obs-pact")).toHaveLength(2);
});

it("uses current follow callbacks, ignores vacant holders and clears nonpublic snapshots", () => {
  const first = vi.fn(), latest = vi.fn();
  renderInstitutions(host, live, { onFollowAgent: first });
  const button = host.querySelector(".obs-office-list button")!;
  renderInstitutions(host, live, { onFollowAgent: latest });
  button.click();
  expect(first).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledWith("Rivet");
  expect(host.textContent).not.toContain("Hidden");
  renderInstitutions(host, { ...live, projection: "private" });
  expect(host.querySelector("select")).toBeNull();
  expect(host.textContent).not.toMatch(/Wren|Stewards|Rivet/);
});
