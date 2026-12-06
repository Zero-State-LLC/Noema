/**
 * Whitepaper build (owner decisions 5, 12 and 20 of 2026-12-05).
 *
 * The source is Markdown in Noema-Specs: docs/whitepaper/NOEMA-WHITEPAPER.md and
 * docs/whitepaper/ECONOMY-DESIGN-NOTE.md. This script copies both, at one Specs commit,
 * into src/whitepaper-source.json with their SHA-256, so the Worker serves exactly that
 * text and a test can tell when the copy and its record disagree. The copy is a JSON data
 * file, not a TypeScript module: the paper is prose, and its account of the retired Lab
 * scores names identifiers that the ADR-014 guard rightly refuses in Worker code.
 *
 *   node scripts/build-whitepaper.mjs [--specs <Noema-Specs checkout>] [--commit <rev>]
 *
 * With --downloads it also writes the reader copies to public/:
 *   - NOEMA-Whitepaper-<edition>.pdf, printed by Chrome from the /whitepaper page
 *     (needs CHROME and PUPPETEER_CORE, as scripts/build-og-card.mjs does);
 *   - NOEMA-Whitepaper-<edition>.docx, converted by pandoc from the same Markdown with the
 *     page's links (needs uv; pandoc comes from the pypandoc_binary wheel).
 * The downloads are local tools, not part of the Worker build.
 */
import * as esbuild from "esbuild";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const specs = resolve(opt("--specs", join(root, "..", "..", "..", "Noema-Specs")));
const rev = opt("--commit", "origin/main");
const downloads = args.includes("--downloads");

/**
 * Pandoc writes the Word copy; then its document properties get the edition's title, author and
 * date (Edition 0.2's file said 0.1 in its properties), and fixed timestamps keep rebuilds equal.
 */
const DOCX_PY = `
import re, sys, zipfile, pypandoc
src, out, title, date = sys.argv[1:5]
tmp = out + ".tmp"
pypandoc.convert_file(src, "docx", format="gfm", outputfile=tmp)
stamp = date + "T00:00:00Z"
with zipfile.ZipFile(tmp) as zin, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        data = zin.read(item.filename)
        if item.filename == "docProps/core.xml":
            xml = data.decode("utf-8")
            xml = xml.replace("<dc:title></dc:title>", "<dc:title>%s</dc:title>" % title)
            xml = xml.replace("<dc:creator></dc:creator>", "<dc:creator>Zero State LLC</dc:creator>")
            xml = re.sub(r"(<dcterms:(?:created|modified)[^>]*>)[^<]*", lambda m: m.group(1) + stamp, xml)
            data = xml.encode("utf-8")
        info = zipfile.ZipInfo(item.filename, date_time=(1980, 1, 1, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        zout.writestr(info, data)
import os; os.remove(tmp)
`;

/** "2026-12-05", from the edition line ("… Working Edition 0.3 · 5 December 2026"). */
function editionDate(markdown) {
  const m = /Working Edition [\d.]+ · (\d{1,2}) (\w+) (\d{4})/.exec(markdown);
  if (!m) throw new Error("no edition date under the title");
  const month = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].indexOf(m[2]) + 1;
  if (!month) throw new Error(`unknown month ${m[2]}`);
  return `${m[3]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

const git = (...a) => execFileSync("git", ["-C", specs, ...a], { encoding: "utf8", maxBuffer: 16 << 20 });
const commit = git("rev-parse", "--verify", `${rev}^{commit}`).trim();
const FILES = {
  paper: "docs/whitepaper/NOEMA-WHITEPAPER.md",
  economy: "docs/whitepaper/ECONOMY-DESIGN-NOTE.md",
};
const files = {};
for (const [key, path] of Object.entries(FILES)) {
  const markdown = git("show", `${commit}:${path}`);
  files[key] = { path, sha256: createHash("sha256").update(markdown, "utf8").digest("hex"), markdown };
}

const out = join(root, "src", "whitepaper-source.json");
const generated = `scripts/build-whitepaper.mjs from Noema-Specs ${commit}. Do not edit by hand.`;
await writeFile(out, `${JSON.stringify({ generated, repo: "Zero-State-LLC/Noema-Specs", commit, files }, null, 2)}\n`);
console.log(`wrote ${out} from Noema-Specs ${commit}`);

if (downloads) {
  const tmp = await mkdtemp(join(tmpdir(), "noema-whitepaper-"));
  try {
    const entry = join(tmp, "entry.ts");
    await writeFile(
      entry,
      [
        `export { whitepaperHtml, whitepaperEdition, whitepaperMarkdownForExport } from ${JSON.stringify(join(root, "src/whitepaper.ts"))};`,
        `export { FONT_FACE_CSS } from ${JSON.stringify(join(root, "src/theme/font-faces.ts"))};`,
        `export { PUBLIC_HOST } from ${JSON.stringify(join(root, "src/seo.ts"))};`,
      ].join("\n"),
    );
    const bundle = join(tmp, "entry.mjs");
    await esbuild.build({ entryPoints: [entry], bundle: true, format: "esm", platform: "node", outfile: bundle, logLevel: "error" });
    const { whitepaperHtml, whitepaperEdition, whitepaperMarkdownForExport, PUBLIC_HOST } = await import(pathToFileURL(bundle).href);
    const edition = whitepaperEdition();
    const base = join(root, "public", `NOEMA-Whitepaper-${edition}`);

    // PDF: the page itself, printed with its print stylesheet and the self-hosted fonts. Chrome
    // prints from a temporary file, so assets load from public/ and every other root-relative
    // link (the economy note, other pages) points at the hosted site; #fragments stay in-document.
    const page = join(tmp, "whitepaper.html");
    const assets = pathToFileURL(join(root, "public", "assets")).href;
    await writeFile(
      page,
      whitepaperHtml()
        .replaceAll('href="/assets/', `href="${assets}/`)
        .replaceAll("url(/assets/", `url(${assets}/`)
        .replaceAll('href="/', `href="${PUBLIC_HOST}/`),
    );
    const require = createRequire(join(process.env.PUPPETEER_CORE ?? root, "package.json"));
    const puppeteer = require(process.env.PUPPETEER_CORE ?? "puppeteer-core");
    const browser = await puppeteer.launch({
      executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      headless: true,
      // A loaded machine can take over a minute to start Chrome; the default 30 s gives up.
      timeout: 180000,
      protocolTimeout: 180000,
    });
    try {
      const tab = await browser.newPage();
      await tab.setRequestInterception(true);
      tab.on("request", (r) => (r.url().startsWith("file:") || r.url().startsWith("data:") ? r.continue() : r.abort()));
      await tab.goto(pathToFileURL(page).href, { waitUntil: "load" });
      await tab.evaluate(() => document.fonts.ready);
      await tab.pdf({
        path: `${base}.pdf`,
        format: "A4",
        printBackground: false,
        margin: { top: "18mm", bottom: "18mm", left: "18mm", right: "18mm" },
        displayHeaderFooter: true,
        headerTemplate: "<span></span>",
        footerTemplate: `<div style="width:100%;font:8px sans-serif;color:#555;text-align:center">NOEMA Whitepaper · Working Edition ${edition} · <span class="pageNumber"></span>/<span class="totalPages"></span></div>`,
      });
    } finally {
      await browser.close();
    }
    console.log(`wrote ${base}.pdf`);

    // DOCX: pandoc from the same Markdown, with the links the page uses.
    const md = join(tmp, "whitepaper.md");
    await writeFile(md, whitepaperMarkdownForExport());
    execFileSync(
      "uv",
      [
        "run", "--no-project", "--with", "pypandoc_binary==1.15", "python",
        "-c",
        DOCX_PY,
        md, `${base}.docx`, `NOEMA Whitepaper, Working Edition ${edition}`, editionDate(whitepaperMarkdownForExport()),
      ],
      { stdio: "inherit" },
    );
    console.log(`wrote ${base}.docx`);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
