/**
 * /whitepaper and /whitepaper/economy (owner decisions 5, 6, 12 and 20 of 2026-12-05).
 *
 * The text is the Noema-Specs Markdown copied, at one commit, into whitepaper-source.json by
 * scripts/build-whitepaper.mjs. This file turns it into HTML. The renderer covers the subset
 * the two documents use (headings, paragraphs, flat lists, tables, code spans, links, strong
 * and emphasis); a construct it does not know stays visible as text, so nothing is dropped.
 */

import { productShell, SURFACE_CSS } from "./shell";
import { PUBLIC_HOST } from "./seo";
import WHITEPAPER_SOURCE from "./whitepaper-source.json";

type DocKey = keyof typeof WHITEPAPER_SOURCE.files;

/** Where each Specs document lives on noema.guru. */
const DOC_ROUTES: Record<string, string> = {
  "docs/whitepaper/NOEMA-WHITEPAPER.md": "/whitepaper",
  "docs/whitepaper/ECONOMY-DESIGN-NOTE.md": "/whitepaper/economy",
};

export interface Heading {
  level: number;
  id: string;
  text: string;
}

export interface Rendered {
  /** One HTML string per top-level block, in order. */
  blocks: string[];
  headings: Heading[];
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** GitHub's heading anchors: lower case, punctuation dropped, each space a hyphen. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

/** Markdown inline markers removed: the words a heading's anchor is made from. */
function plain(md: string): string {
  return md
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[^\p{L}\p{N}_])_([^_]+)_(?![\p{L}\p{N}_])/gu, "$1$2")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*(?!\*)/g, "$1$2");
}

/**
 * A link in a Specs document, as a reader of noema.guru should follow it: the whitepaper's own
 * documents open here, other Specs files open on GitHub at the commit the text was taken from.
 */
export function resolveLink(href: string, fromPath: string, absolute = false): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("#")) return href;
  const [pathPart, frag = ""] = href.split("#", 2);
  const hash = frag ? `#${frag}` : "";
  const parts = fromPath.split("/").slice(0, -1);
  for (const seg of pathPart.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg && seg !== ".") parts.push(seg);
  }
  const target = parts.join("/");
  const route = DOC_ROUTES[target];
  if (route) return `${absolute ? PUBLIC_HOST : ""}${route}${hash}`;
  return `https://github.com/${WHITEPAPER_SOURCE.repo}/blob/${WHITEPAPER_SOURCE.commit}/${target}${hash}`;
}

function inline(md: string, fromPath: string): string {
  const codes: string[] = [];
  let s = md.replace(/`([^`]+)`/g, (_m, code: string) => {
    codes.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  const links: string[] = [];
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, text: string, href: string) => {
    const url = resolveLink(href, fromPath);
    const external = /^https?:/.test(url);
    links.push(`<a href="${escapeHtml(url)}"${external ? ' rel="noopener"' : ""}>${emphasis(escapeHtml(text))}</a>`);
    return `\u0001${links.length - 1}\u0001`;
  });
  s = emphasis(escapeHtml(s));
  s = s.replace(/\u0001(\d+)\u0001/g, (_m, i: string) => links[Number(i)]);
  return s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => codes[Number(i)]);
}

function emphasis(s: string): string {
  return s
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^\p{L}\p{N}_])_([^_\s][^_]*)_(?![\p{L}\p{N}_])/gu, "$1<em>$2</em>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*(?!\*)/g, "$1<em>$2</em>");
}

/** Table cells split on unescaped pipes; a pipe written as \| stays in its cell. */
function cells(row: string): string[] {
  const inner = row.trim().replace(/^\|/, "").replace(/\|$/, "");
  return inner.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}

const TABLE_SEP = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const BULLET = /^[-*]\s+(.*)$/;
const ORDERED = /^(\d+)\.\s+(.*)$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;

/** Renders one Specs document. Heading anchors match the document's own contents links. */
export function renderMarkdown(markdown: string, fromPath: string): Rendered {
  const lines = markdown.replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?-->/g, "").split("\n");
  const blocks: string[] = [];
  const headings: Heading[] = [];
  const used = new Map<string, number>();
  let lastHeading = "";
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      const level = h[1].length;
      const text = plain(h[2]);
      let id = slugify(text);
      const seen = used.get(id) ?? 0;
      used.set(id, seen + 1);
      if (seen) id = `${id}-${seen}`;
      headings.push({ level, id, text });
      lastHeading = text;
      blocks.push(`<h${level} id="${id}">${inline(h[2], fromPath)}</h${level}>`);
      i++;
      continue;
    }
    if (line.trimStart().startsWith("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const head = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trimStart().startsWith("|")) rows.push(cells(lines[i++]));
      const th = head.map((c) => `<th scope="col">${inline(c, fromPath)}</th>`).join("");
      const tb = rows.map((r) => `<tr>${head.map((_c, k) => `<td>${inline(r[k] ?? "", fromPath)}</td>`).join("")}</tr>`).join("");
      const label = escapeHtml(lastHeading || "Table");
      blocks.push(`<div class="wp-table" role="region" aria-label="${label}" tabindex="0"><table><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table></div>`);
      continue;
    }
    const listKind = BULLET.test(line) ? "ul" : ORDERED.test(line) ? "ol" : "";
    if (listKind) {
      const items: string[] = [];
      const start = listKind === "ol" ? Number(ORDERED.exec(line)![1]) : 1;
      const itemRe = listKind === "ul" ? BULLET : ORDERED;
      while (i < lines.length && lines[i].trim()) {
        const m = itemRe.exec(lines[i]);
        if (m) items.push(listKind === "ul" ? m[1] : m[2]);
        else if (/^\s+/.test(lines[i]) && items.length) items[items.length - 1] += ` ${lines[i].trim()}`;
        else break;
        i++;
      }
      const lis = items.map((it) => `<li>${inline(it, fromPath)}</li>`).join("");
      blocks.push(listKind === "ol" && start !== 1 ? `<ol start="${start}">${lis}</ol>` : `<${listKind}>${lis}</${listKind}>`);
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !HEADING.test(lines[i]) &&
      !BULLET.test(lines[i]) &&
      !ORDERED.test(lines[i]) &&
      !(lines[i].trimStart().startsWith("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]))
    ) {
      para.push(lines[i].trim());
      i++;
    }
    blocks.push(`<p>${inline(para.join(" "), fromPath)}</p>`);
  }
  return { blocks, headings };
}

const cache = new Map<DocKey, Rendered>();
function rendered(key: DocKey): Rendered {
  let r = cache.get(key);
  if (!r) {
    const f = WHITEPAPER_SOURCE.files[key];
    r = renderMarkdown(f.markdown, f.path);
    cache.set(key, r);
  }
  return r;
}

/** "0.3", from the edition line under the title. */
export function whitepaperEdition(): string {
  return /Working Edition (\d+(?:\.\d+)*)/.exec(WHITEPAPER_SOURCE.files.paper.markdown)?.[1] ?? "0";
}

/** The whitepaper's Markdown with every link made absolute, for the Word copy. */
export function whitepaperMarkdownForExport(): string {
  const f = WHITEPAPER_SOURCE.files.paper;
  return f.markdown
    .replace(/<!--[\s\S]*?-->\n?/g, "")
    .replace(/\]\(([^)\s]+)\)/g, (_m, href: string) => `](${resolveLink(href, f.path, true)})`);
}

export function whitepaperDownloads(): Array<{ href: string; label: string; type: string }> {
  const e = whitepaperEdition();
  return [
    { href: `/NOEMA-Whitepaper-${e}.pdf`, label: "PDF", type: "application/pdf" },
    { href: `/NOEMA-Whitepaper-${e}.docx`, label: "Word", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  ];
}

const WP_CSS = `
/* Long document · design-system: site/design.md */
.wp{max-width:46rem;margin:var(--space-lg) 0 var(--space-xl)}
.wp .place{display:block;margin:0 0 .4rem;color:var(--color-state-active);font:600 1rem/1.35 var(--font-display)}
.wp .place::before{display:inline-block;vertical-align:middle;margin-right:.75rem}
.wp h1{margin:0 0 var(--space-sm);max-width:22ch}
.wp h2{margin:var(--space-xl) 0 var(--space-sm);font:550 clamp(1.25rem,2.2vw,1.5rem)/1.2 var(--font-display);letter-spacing:-.015em;scroll-margin-top:1rem}
.wp h3{margin:var(--space-lg) 0 .5rem;font:600 1.05rem/1.3 var(--font-interface);scroll-margin-top:1rem}
.wp h4,.wp h5,.wp h6{margin:var(--space-md) 0 .4rem;font:600 .95rem/1.3 var(--font-interface)}
.wp p,.wp li{line-height:1.65;max-width:68ch}
.wp p{margin:.7rem 0}
.wp ul,.wp ol{margin:.55rem 0 1rem;padding:0 0 0 1.25rem}
.wp li{margin:.35rem 0}
.wp code{font:.85em/1.4 var(--font-mono);overflow-wrap:anywhere}
.wp-table{margin:1rem 0 1.5rem;overflow-x:auto;border:1px solid var(--line);border-radius:var(--r-md)}
.wp-table:focus-visible{outline:2px solid var(--color-state-active);outline-offset:2px}
.wp table{width:100%;border-collapse:collapse;font-size:.875rem;line-height:1.45}
.wp th,.wp td{min-width:7.5rem;padding:.5rem .75rem;text-align:left;vertical-align:top;border-top:1px solid var(--line)}
.wp th:last-child,.wp td:last-child{min-width:14rem}
.wp thead th{border-top:0;color:var(--ink);font-weight:600;background:var(--panel)}
.wp td{color:var(--muted)}
.wp-meta{display:flex;flex-wrap:wrap;align-items:center;gap:.75rem 1rem;margin:var(--space-md) 0 var(--space-lg);padding:1rem 1.1rem;border:1px solid var(--line);border-radius:var(--r-md);background:var(--panel)}
.wp-meta p{margin:0;flex:1 1 18rem;color:var(--faint);font-size:.875rem;line-height:1.5}
.wp-meta .btn{min-height:2.5rem}
.wp-doc{display:grid;grid-template-columns:minmax(0,46rem) minmax(0,15rem);gap:4rem;align-items:start}
.wp-toc{position:sticky;top:6rem;max-height:calc(100dvh - 8rem);overflow:auto;margin-top:var(--space-lg);padding-bottom:2.5rem;scrollbar-width:thin;mask-image:linear-gradient(#000 calc(100% - 2.5rem),transparent)}
.wp-toc-k{margin:0 0 1rem;color:var(--faint);font:600 .75rem/1rem var(--font-display);letter-spacing:.24em;text-transform:uppercase}
.wp-toc ol{margin:0;padding:0;list-style:none}
.wp-toc a{display:block;padding:.28rem 0 .28rem .65rem;border-left:2px solid transparent;color:var(--faint);text-decoration:none;font:500 .875rem/1.25rem var(--font-body);transition:color .2s var(--ease),border-color .2s var(--ease)}
.wp-toc a:hover,.wp-toc a:focus-visible{color:var(--ink);border-left-color:var(--line-hot)}
.wp-toc .is-sub a{padding-left:1.4rem;font-size:.8125rem}
.wp h2#contents + ul{columns:2 16rem;column-gap:2.5rem;padding:0;list-style:none}
.wp h2#contents + ul li{break-inside:avoid;margin:0 0 .45rem}
@media(max-width:1199px){.wp-doc{display:block}.wp-toc{display:none}}
@media screen and (min-width:1200px){.wp h2#contents,.wp h2#contents + ul{display:none}}
@media print{
  .top,.foot,.wp-meta,.skip,.wp-toc{display:none!important}
  .wp-doc{display:block}
  body{background:#fff;color:#111}
  .wp{max-width:none;margin:0}
  .wp *{color:#111!important;background:none!important}
  .wp a{text-decoration:underline}
  .wp-table{overflow:visible;border-color:#999}
  .wp th,.wp td,.wp th:last-child,.wp td:last-child{min-width:0}
  .wp th,.wp td{border-color:#bbb}
  .wp h2,.wp h3{break-after:avoid}
  .wp tr{break-inside:avoid}
}
`;

function sourceLine(key: DocKey): string {
  const f = WHITEPAPER_SOURCE.files[key];
  const url = `https://github.com/${WHITEPAPER_SOURCE.repo}/blob/${WHITEPAPER_SOURCE.commit}/${f.path}`;
  return `Source: <a href="${url}" rel="noopener"><code>${f.path}</code></a> in Noema-Specs at <code>${WHITEPAPER_SOURCE.commit.slice(0, 7)}</code>. Where this text and the specifications disagree, the specifications win.`;
}

/** Title blocks (everything before the first section), the meta box, then the rest. */
function documentBody(key: DocKey, place: string, meta: string): string {
  const { blocks } = rendered(key);
  const firstSection = blocks.findIndex((b) => b.startsWith("<h2"));
  const head = blocks.slice(0, firstSection < 0 ? blocks.length : firstSection).join("\n");
  const rest = firstSection < 0 ? "" : blocks.slice(firstSection).join("\n");
  // Sections beside the text on wide screens, so a long read always has its way around (S8 round 1).
  // A document with few sections (the economy note has 3) lists its subsections too.
  const top = rendered(key).headings.filter((h) => h.level === 2 && h.id !== "contents");
  const deep = top.length < 8;
  const sections = rendered(key)
    .headings.filter((h) => h.id !== "contents" && (h.level === 2 || (deep && h.level === 3)))
    .map((h) => `<li${h.level === 3 ? ' class="is-sub"' : ""}><a href="#${h.id}">${escapeHtml(h.text)}</a></li>`)
    .join("");
  return `
  <div class="wp-doc">
  <article class="wp" aria-labelledby="${rendered(key).headings[0]?.id ?? ""}">
    <p class="place">${place}</p>
    ${head}
    <div class="wp-meta">${meta}</div>
    ${rest}
  </article>
  <nav class="wp-toc" aria-label="Sections"><p class="wp-toc-k">Sections</p><ol>${sections}</ol></nav>
  </div>`;
}

export function whitepaperHtml(): string {
  const downloads = whitepaperDownloads()
    .map((d) => `<a class="btn" href="${d.href}" type="${d.type}" download>Download ${d.label}</a>`)
    .join("");
  const title = rendered("paper").headings[0]?.text ?? "NOEMA Whitepaper";
  return productShell({
    title: "Whitepaper",
    body: documentBody("paper", "Whitepaper", `<p>${sourceLine("paper")}</p>${downloads}`),
    extraCss: SURFACE_CSS + WP_CSS,
    canonicalPath: "/whitepaper",
    description: `${title}. Working Edition ${whitepaperEdition()}, with its status matrix generated from the Noema-Specs record.`,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: title,
      version: whitepaperEdition(),
      url: `${PUBLIC_HOST}/whitepaper`,
      publisher: { "@type": "Organization", name: "Zero State LLC", url: "https://zer0state.com" },
      isBasedOn: `https://github.com/${WHITEPAPER_SOURCE.repo}/blob/${WHITEPAPER_SOURCE.commit}/${WHITEPAPER_SOURCE.files.paper.path}`,
    },
  });
}

export function whitepaperEconomyHtml(): string {
  return productShell({
    title: "Economy design note",
    body: documentBody("economy", '<a href="/whitepaper">Whitepaper</a> · Economy design note', `<p>${sourceLine("economy")}</p>`),
    extraCss: SURFACE_CSS + WP_CSS,
    canonicalPath: "/whitepaper/economy",
    description: "The deferred tokenized agent economy, moved out of the NOEMA whitepaper. Nothing in it is authorized for implementation.",
  });
}
