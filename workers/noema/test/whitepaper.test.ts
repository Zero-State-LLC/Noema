/**
 * /whitepaper and /whitepaper/economy (owner decisions 5, 6, 12 and 20 of 2026-12-05):
 * an HTML page built from the Noema-Specs Markdown, with PDF and Word copies.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";
import {
  renderMarkdown,
  resolveLink,
  slugify,
  whitepaperDownloads,
  whitepaperEconomyHtml,
  whitepaperEdition,
  whitepaperHtml,
  whitepaperMarkdownForExport,
} from "../src/whitepaper";
import WHITEPAPER_SOURCE from "../src/whitepaper-source.json";

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
const KiB = 1024;
const env = { NOEMA_ENV: "production" } as unknown as Env;
const BLOB = `https://github.com/Zero-State-LLC/Noema-Specs/blob/${WHITEPAPER_SOURCE.commit}/`;

function doc(html: string): any {
  return new JSDOM(html).window.document;
}

describe("whitepaper source", () => {
  it("is one Noema-Specs commit, and each copy matches its recorded SHA-256", () => {
    expect(WHITEPAPER_SOURCE.repo).toBe("Zero-State-LLC/Noema-Specs");
    expect(WHITEPAPER_SOURCE.commit).toMatch(/^[0-9a-f]{40}$/);
    for (const f of Object.values(WHITEPAPER_SOURCE.files)) {
      expect(createHash("sha256").update(f.markdown, "utf8").digest("hex"), f.path).toBe(f.sha256);
    }
    expect(WHITEPAPER_SOURCE.files.paper.path).toBe("docs/whitepaper/NOEMA-WHITEPAPER.md");
    expect(WHITEPAPER_SOURCE.files.economy.path).toBe("docs/whitepaper/ECONOMY-DESIGN-NOTE.md");
  });

  it("is Working Edition 0.3 and names no resident hardware", () => {
    expect(whitepaperEdition()).toBe("0.3");
    for (const f of Object.values(WHITEPAPER_SOURCE.files)) {
      expect(f.markdown, f.path).not.toMatch(/(?<![a-z])(?:orin|jetson|nvidia|dgx)(?![a-z])/i);
    }
  });
});

describe("renderMarkdown", () => {
  const from = "docs/whitepaper/NOEMA-WHITEPAPER.md";

  it("makes GitHub's heading anchors, so the document's own contents links work", () => {
    expect(slugify("Appendix A — Status Matrix")).toBe("appendix-a--status-matrix");
    expect(slugify("9. WATCH: The Human Theater")).toBe("9-watch-the-human-theater");
    const r = renderMarkdown("# T\n\n## 1. Abstract\n\n## 1. Abstract\n\n### `code` and **bold**", from);
    expect(r.headings.map((h) => h.id)).toEqual(["t", "1-abstract", "1-abstract-1", "code-and-bold"]);
  });

  it("renders tables, lists, paragraphs and inline marks, and escapes text", () => {
    const md = [
      "Intro line one",
      "continues here with `snake_case_name` and _emphasis_ and **strong** <b>raw</b>.",
      "",
      "| A | B |",
      "|---|---|",
      "| x \\| y | [link](../adr/0014-x.md#part) |",
      "",
      "- one",
      "  more",
      "- two",
      "",
      "3. third",
      "4. fourth",
    ].join("\n");
    const { blocks } = renderMarkdown(md, from);
    expect(blocks[0]).toBe(
      "<p>Intro line one continues here with <code>snake_case_name</code> and <em>emphasis</em> and <strong>strong</strong> &lt;b&gt;raw&lt;/b&gt;.</p>",
    );
    expect(blocks[1]).toContain('<th scope="col">A</th>');
    expect(blocks[1]).toContain("<td>x | y</td>");
    expect(blocks[1]).toContain(`<a href="${BLOB}docs/adr/0014-x.md#part" rel="noopener">link</a>`);
    expect(blocks[1]).toMatch(/^<div class="wp-table" role="region" aria-label="[^"]*" tabindex="0">/);
    expect(blocks[2]).toBe("<ul><li>one more</li><li>two</li></ul>");
    expect(blocks[3]).toBe('<ol start="3"><li>third</li><li>fourth</li></ol>');
  });

  it("opens the whitepaper's own documents on noema.guru and other Specs files on GitHub", () => {
    expect(resolveLink("ECONOMY-DESIGN-NOTE.md", from)).toBe("/whitepaper/economy");
    expect(resolveLink("ECONOMY-DESIGN-NOTE.md#14-x", from)).toBe("/whitepaper/economy#14-x");
    expect(resolveLink("NOEMA-WHITEPAPER.md#16-x", "docs/whitepaper/ECONOMY-DESIGN-NOTE.md")).toBe("/whitepaper#16-x");
    expect(resolveLink("../../specs/current-state.v1.yaml", from)).toBe(`${BLOB}specs/current-state.v1.yaml`);
    expect(resolveLink("#sources", from)).toBe("#sources");
    expect(resolveLink("https://example.org/a", from)).toBe("https://example.org/a");
    expect(resolveLink("ECONOMY-DESIGN-NOTE.md", from, true)).toBe("https://noema.guru/whitepaper/economy");
  });

  it("drops HTML comments, such as the generated-table markers", () => {
    expect(renderMarkdown("<!-- current-state:begin -->\ntext\n<!-- current-state:end -->", from).blocks).toEqual(["<p>text</p>"]);
  });
});

describe("whitepaper pages", () => {
  for (const [name, render, path] of [
    ["whitepaper", whitepaperHtml, "/whitepaper"],
    ["economy note", whitepaperEconomyHtml, "/whitepaper/economy"],
  ] as const) {
    it(`the ${name} has one h1, working anchors, no leftover Markdown and no relative links`, () => {
      const d = doc(render());
      expect(d.querySelectorAll("h1")).toHaveLength(1);
      const article = d.querySelector("article.wp");
      const ids = new Set([...d.querySelectorAll("[id]")].map((e: any) => e.id));
      const anchors = [...article.querySelectorAll('a[href^="#"]')].map((a: any) => a.getAttribute("href").slice(1));
      expect(anchors.filter((id: string) => !ids.has(id))).toEqual([]);
      const text: string = article.textContent;
      expect(text).not.toMatch(/\*\*|\]\(|\|---|<!--/);
      for (const a of article.querySelectorAll("a")) {
        const href: string = a.getAttribute("href");
        expect(href, href).toMatch(/^(#|\/whitepaper|\/NOEMA-Whitepaper-|https:\/\/)/);
        // Repository files open at a commit or a release tag, never a moving branch.
        expect(href, href).not.toMatch(/github\.com\/[^/]+\/[^/]+\/(?:blob|tree)\/(?:main|master|HEAD)\//);
      }
      expect(d.querySelector('link[rel="canonical"]').getAttribute("href")).toBe(`https://noema.guru${path}`);
    });
  }

  it("the whitepaper's contents list links every section", () => {
    const d = doc(whitepaperHtml());
    const sections = [...d.querySelectorAll("article.wp h2")].map((h: any) => h.id).filter((id: string) => id !== "contents");
    const contents = [...d.getElementById("contents").nextElementSibling.querySelectorAll("a")].map((a: any) => a.getAttribute("href").slice(1));
    expect(contents).toEqual(sections);
    expect(sections).toContain("appendix-a--status-matrix");
  });

  it("offers the PDF and Word copies of this edition, and they are on disk", () => {
    const html = whitepaperHtml();
    for (const d of whitepaperDownloads()) {
      expect(html).toContain(`href="${d.href}"`);
      expect(d.href).toContain(`-${whitepaperEdition()}.`);
      const bytes = readFileSync(join(PUBLIC, d.href.slice(1)));
      expect(bytes.subarray(0, 4).toString("latin1"), d.href).toBe(d.href.endsWith(".pdf") ? "%PDF" : "PK\u0003\u0004");
    }
    expect(existsSync(join(PUBLIC, "NOEMA-Comprehensive-Whitepaper.docx"))).toBe(false);
  });

  it("the Word copy carries only absolute links", () => {
    const md = whitepaperMarkdownForExport();
    const links = [...md.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThan(10);
    expect(links.filter((href) => !/^(#|https:\/\/)/.test(href))).toEqual([]);
    expect(md).not.toContain("<!--");
  });

  it("the PDF links to hosted pages, never to the local file it was printed from", () => {
    // Chrome prints the page from a temporary file, so a root-relative link would become file:///…
    const pdf = readFileSync(join(PUBLIC, `NOEMA-Whitepaper-${whitepaperEdition()}.pdf`));
    const parts = [pdf];
    const raw = pdf.toString("latin1");
    for (const m of raw.matchAll(/stream\r?\n/g)) {
      const start = (m.index ?? 0) + m[0].length;
      const end = raw.indexOf("endstream", start);
      try {
        parts.push(inflateSync(pdf.subarray(start, end)));
      } catch {
        // Not a Flate stream (fonts, images): no link annotations there.
      }
    }
    const uris = parts.flatMap((p) => [...p.toString("latin1").matchAll(/\/URI\s*\(([^)]*)\)/g)].map((m) => m[1]));
    expect(uris.length).toBeGreaterThan(10);
    expect(uris.filter((u) => !u.startsWith("https://"))).toEqual([]);
    expect(uris).toContain("https://noema.guru/whitepaper/economy#14-conceptual-tokenized-agent-economy");
  });

  it("keeps a sections list beside the text on wide screens (S8 round 1)", () => {
    for (const render of [whitepaperHtml, whitepaperEconomyHtml]) {
      const html = render();
      const d = doc(html);
      const nav = d.querySelector("nav.wp-toc");
      expect(nav).not.toBeNull();
      expect(nav.getAttribute("aria-label")).toBe("Sections");
      // Sections; a document with fewer than 8 (the economy note) lists its subsections too.
      const top = [...d.querySelectorAll("article.wp h2")].filter((h: any) => h.id !== "contents");
      const sel = top.length < 8 ? "article.wp h2, article.wp h3" : "article.wp h2";
      const sections = [...d.querySelectorAll(sel)].map((h: any) => h.id).filter((id: string) => id !== "contents");
      expect(sections.length).toBeGreaterThan(10);
      expect([...nav.querySelectorAll("a")].map((a: any) => a.getAttribute("href").slice(1))).toEqual(sections);
      // Beside the text only where there is room, and never in the printed copy.
      expect(html).toContain("@media(max-width:1199px){.wp-doc{display:block}.wp-toc{display:none}}");
      expect(html).toMatch(/@media print\{[^@]*\.wp-toc[^{]*\{display:none!important\}/);
    }
  });

  it("reads as one document at every width (S8 round 2)", () => {
    for (const render of [whitepaperHtml, whitepaperEconomyHtml]) {
      const html = render();
      // Round 2 found the economy note's eyebrow in three ragged columns at 390 px: the shell's
      // .place is a flex row, so the link and the words after it wrapped apart. Here it is text.
      expect(html).toContain(".wp .place{display:block;");
      expect(html).toContain(".wp .place::before{display:inline-block;vertical-align:middle;margin-right:.75rem}");
      // A sections list taller than the screen scrolls; its foot fades so it reads that way.
      expect(html).toMatch(/\.wp-toc\{[^}]*padding-bottom:2\.5rem;[^}]*mask-image:linear-gradient\(#000 calc\(100% - 2\.5rem\),transparent\)/);
    }
    // Beside the sections list, the in-text contents is the same list twice: shown only without it.
    const html = whitepaperHtml();
    const d = doc(html);
    const contents = [...d.querySelectorAll("h2#contents + ul a")].map((a: any) => a.getAttribute("href"));
    const rail = [...d.querySelectorAll("nav.wp-toc a")].map((a: any) => a.getAttribute("href"));
    expect(contents.length).toBeGreaterThan(10);
    expect(contents).toEqual(rail);
    expect(html).toContain("@media screen and (min-width:1200px){.wp h2#contents,.wp h2#contents + ul{display:none}}");
  });

  it("stays a reasonable size", () => {
    expect(Buffer.byteLength(whitepaperHtml(), "utf8")).toBeLessThan(140 * KiB);
    expect(Buffer.byteLength(whitepaperEconomyHtml(), "utf8")).toBeLessThan(64 * KiB);
  });
});

describe("whitepaper routes", () => {
  const get = (path: string, method = "GET") => worker.fetch(new Request(`https://noema.guru${path}`, { method }), env);

  it("serves both pages as HTML, cached for five minutes", async () => {
    for (const path of ["/whitepaper", "/whitepaper/economy"]) {
      const res = await get(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(res.headers.get("cache-control")).toBe("public, max-age=300");
      expect(res.headers.get("content-security-policy")).toContain("default-src");
      expect(await res.text()).toContain("Working Edition 0.3");
      const head = await get(path, "HEAD");
      expect(head.status).toBe(200);
      expect(await head.text()).toBe("");
    }
  });

  it("sends links to the Edition 0.2 Word file to the current page", async () => {
    const res = await get("/NOEMA-Comprehensive-Whitepaper.docx");
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://noema.guru/whitepaper");
  });

  it("every public page's footer links to the whitepaper (S8 round 1)", async () => {
    for (const path of ["/", "/manifesto", "/connect", "/study", "/privacy", "/whitepaper", "/whitepaper/economy"]) {
      const html = await (await get(path)).text();
      const foot = html.slice(html.indexOf('<footer class="foot">'));
      expect(foot, path).toContain('<a href="/whitepaper">Whitepaper</a>');
    }
  });

  it("lists both pages for crawlers and for language models", async () => {
    const sitemap = await (await get("/sitemap.xml")).text();
    expect(sitemap).toContain("<loc>https://noema.guru/whitepaper</loc>");
    expect(sitemap).toContain("<loc>https://noema.guru/whitepaper/economy</loc>");
    const llms = readFileSync(join(PUBLIC, "llms.txt"), "utf8");
    expect(llms).toContain("(https://noema.guru/whitepaper)");
    expect(llms).toContain("(https://noema.guru/whitepaper/economy)");
    expect(llms).not.toContain("Word document)");
  });
});
