import { describe, expect, it } from "vitest";
import { JSDOM } from "jsdom";
import { connectHtml } from "../src/connect";

const URL_CODE = "ab12cd34";
const SAVED_CODE = "ffffffff";

type PreviewStatus = "pending" | "approved" | "denied" | "expired" | "redeemed";

function preview(status: PreviewStatus, code = URL_CODE) {
  const shown = `${code.slice(0, 4)}-${code.slice(4)}`.toUpperCase();
  return {
    user_code: shown,
    controller_id: "ctrl.device.0123456789ab",
    status,
    scopes: ["noema.play"],
    runtime: "test",
    expires_at: "2099-01-01T00:00:00.000Z",
  };
}

async function flush() {
  for (let i = 0; i < 8; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function boot(opts: {
  url: string;
  saved?: string;
  token?: string;
  onFetch: (url: string, init?: { body?: string }) => { ok: boolean; status?: number; body: unknown };
}) {
  const dom = new JSDOM(connectHtml(), { url: opts.url, runScripts: "outside-only" });
  const w = dom.window as any;
  const channels: Array<{ name: string; listeners: Array<(event: { data: unknown }) => unknown> }> = [];
  w.BroadcastChannel = class {
    listeners: Array<(event: { data: unknown }) => unknown> = [];
    constructor(public name: string) {
      channels.push(this);
    }
    addEventListener(type: string, fn: (event: { data: unknown }) => unknown) {
      if (type === "message") this.listeners.push(fn);
    }
    close() {}
  };
  if (typeof w.crypto?.randomUUID !== "function") {
    Object.defineProperty(w, "crypto", {
      value: { randomUUID: () => "01234567-89ab-cdef-0123-456789abcdef" },
      configurable: true,
    });
  }
  if (opts.saved) w.localStorage.setItem("noema.connect.code", opts.saved);
  if (opts.token) w.sessionStorage.setItem("noema.play.token", opts.token);
  const calls: Array<{ url: string; body?: string }> = [];
  w.fetch = async (input: string, init?: { body?: string }) => {
    const url = String(input);
    const call = { url, body: init?.body };
    calls.push(call);
    const res = opts.onFetch(url, init);
    return { ok: res.ok, status: res.status ?? (res.ok ? 200 : 400), json: async () => res.body };
  };
  const src = [...w.document.querySelectorAll("script")]
    .map((script: { textContent: string | null }) => script.textContent || "")
    .find((text: string) => text.includes("function currentCode"));
  w.eval(src);
  return {
    dom,
    w,
    calls,
    channels,
    approve: () => w.document.getElementById("d-approve"),
    notice: () => w.document.getElementById("d-notice").textContent,
    code: () => w.document.getElementById("d-code").value,
  };
}

describe("CONNECT approve status", () => {
  it("reads as waiting, not broken, until a looked-up code is pending (S8 round 2)", async () => {
    const page = boot({
      url: "https://noema.test/connect",
      onFetch: (url) => {
        if (url.includes("/preview")) return { ok: true, body: preview("pending") };
        return { ok: true, body: { env: "test" } };
      },
    });
    await flush();
    const d = page.w.document;
    const lookup = d.getElementById("d-lookup");
    const hint = d.getElementById("d-approve-hint");
    // Before a code is pending, Look up is the step to take and the page says when Approve opens.
    expect(page.approve().disabled).toBe(true);
    expect(page.approve().classList.contains("primary")).toBe(false);
    expect(lookup.classList.contains("primary")).toBe(true);
    expect(hint.hidden).toBe(false);
    expect(hint.textContent).toBe("Look up the code first. Approve opens while its status is pending.");
    expect(page.approve().getAttribute("aria-describedby")).toBe("d-approve-hint");
    d.getElementById("d-code").value = "AB12-CD34";
    lookup.click();
    await flush();
    // A pending code makes Approve the step to take.
    expect(page.approve().disabled).toBe(false);
    expect(page.approve().classList.contains("primary")).toBe(true);
    expect(lookup.classList.contains("primary")).toBe(false);
    expect(hint.hidden).toBe(true);
    page.dom.window.close();
  });

  it("shows one code's details once when Look up is clicked while the typed code is still being looked up", async () => {
    const page = boot({
      url: "https://noema.test/connect",
      onFetch: (url) => {
        if (url.includes("/preview")) return { ok: true, body: preview("pending") };
        return { ok: true, body: { env: "test" } };
      },
    });
    await flush();
    const d = page.w.document;
    const input = d.getElementById("d-code");
    input.value = "AB12-CD34";
    // The eighth character starts a lookup; the person then clicks the primary Look up before it returns.
    input.dispatchEvent(new page.w.Event("input", { bubbles: true }));
    d.getElementById("d-lookup").click();
    await flush();
    expect(page.calls.filter((call) => call.url.includes("/preview")).length).toBe(2);
    expect([...d.querySelectorAll("#d-preview dt")].map((dt: { textContent: string }) => dt.textContent)).toEqual([
      "Code", "Runtime", "Controller", "Status", "Scopes", "Expires",
    ]);
    expect(page.approve().disabled).toBe(false);
    page.dom.window.close();
  });

  it("disables Approve until the looked-up status is pending and shows other statuses", async () => {
    const pending = boot({
      url: `https://noema.test/connect?code=${URL_CODE}`,
      onFetch: (url) => {
        if (url.includes("/preview")) return { ok: true, body: preview("pending") };
        return { ok: true, body: { env: "test" } };
      },
    });
    await flush();
    expect(pending.approve().disabled).toBe(false);
    expect(pending.approve().textContent).toBe("Sign in to approve");
    expect(pending.notice()).toContain("Sign in is required before approval");
    expect(pending.w.document.getElementById("d-preview").textContent).toContain("pending");
    pending.approve().click();
    await flush();
    expect(pending.notice()).toContain("If you already signed in in another browser, approve on that browser's Connect page.");
    expect(pending.calls.some((call) => call.url.includes("/approve"))).toBe(false);
    pending.dom.window.close();

    const redeemed = boot({
      url: `https://noema.test/connect?code=${URL_CODE}`,
      onFetch: (url) => {
        if (url.includes("/preview")) return { ok: true, body: preview("redeemed") };
        return { ok: true, body: { env: "test" } };
      },
    });
    await flush();
    expect(redeemed.approve().disabled).toBe(true);
    expect(redeemed.notice()).toBe("Status: redeemed.");
    expect(redeemed.w.localStorage.getItem("noema.connect.code")).toBeNull();
    redeemed.approve().click();
    await flush();
    expect(redeemed.calls.some((call) => call.url.includes("/approve"))).toBe(false);
    redeemed.dom.window.close();
  });

  it("keeps the address-bar code when a saved or restored code differs", async () => {
    const page = boot({
      url: `https://noema.test/connect?code=${URL_CODE}`,
      saved: SAVED_CODE,
      onFetch: (url) => {
        if (url.includes("/preview")) return { ok: true, body: preview("pending") };
        return { ok: true, body: { env: "test" } };
      },
    });
    await flush();
    expect(page.code()).toBe("AB12-CD34");
    expect(page.w.document.getElementById("d-saved").hidden).toBe(true);
    expect(page.calls.some((call) => call.url.includes(`user_code=${SAVED_CODE}`))).toBe(false);
    expect(page.calls.some((call) => call.url.includes(`user_code=${URL_CODE}`))).toBe(true);

    const channel = page.channels.find((item) => item.name.startsWith("noema-play-auth:"));
    expect(channel?.listeners.length).toBe(1);
    await channel?.listeners[0]({
      data: { type: "noema.play.authenticated", token: "play-token", connect_code: SAVED_CODE },
    });
    await flush();
    expect(page.code()).toBe("AB12-CD34");
    expect(page.notice()).toContain("This page kept the code in the address bar.");
    expect(page.notice()).toContain("Status: pending");
    expect(page.notice()).not.toContain("Approved controller");
    expect(page.w.sessionStorage.getItem("noema.play.token")).toBe("play-token");
    expect(page.approve().textContent).toBe("Approve");
    page.dom.window.close();
  });

  it("shows the status from a non-pending approve response and leaves Approve disabled", async () => {
    let attempts = 0;
    const page = boot({
      url: `https://noema.test/connect?code=${URL_CODE}`,
      saved: SAVED_CODE,
      token: "play-token",
      onFetch: (url, init) => {
        if (url.includes("/approve")) {
          attempts += 1;
          return {
            ok: false,
            status: 409,
            body: { error: { code: "NOT_AUTHORIZED", message: "device enrollment is redeemed" } },
          };
        }
        if (url.includes("/preview")) {
          return { ok: true, body: preview(attempts ? "redeemed" : "pending") };
        }
        if (url.includes("/deny")) {
          return { ok: true, body: { status: "denied", user_code: URL_CODE } };
        }
        return { ok: true, body: { env: "test", echoed: init?.body } };
      },
    });
    await flush();
    expect(page.approve().disabled).toBe(false);
    expect(page.notice()).toContain("This code is waiting");
    page.approve().click();
    await flush();
    const approveCall = page.calls.find((call) => call.url.includes("/approve"));
    expect(approveCall?.body).toContain(URL_CODE);
    expect(approveCall?.body).not.toContain(SAVED_CODE);
    expect(page.notice()).toBe("Status: redeemed.");
    expect(page.notice()).not.toContain("Approved controller");
    expect(page.approve().disabled).toBe(true);
    expect(attempts).toBe(1);
    page.dom.window.close();
  });
});
