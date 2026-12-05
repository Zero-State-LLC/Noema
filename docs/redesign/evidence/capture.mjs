// Screenshot matrix + real-browser axe (with colour contrast) for the five public pages.
// Usage: node capture.mjs <base-url> <out-dir> <axe.min.js> <puppeteer-core dir>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const [base, outDir, axePath, pptrDir] = process.argv.slice(2);
const require = createRequire(join(pptrDir, "package.json"));
const puppeteer = require(pptrDir);
const AXE = readFileSync(axePath, "utf8");

const PAGES = [["home", "/"], ["manifesto", "/manifesto"], ["connect", "/connect"], ["study", "/study"], ["privacy", "/privacy"]];
const VIEWPORTS = [
  { w: 390, h: 844, mobile: true },
  { w: 834, h: 1112, mobile: true },
  { w: 1440, h: 900, mobile: false },
];

const browser = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--hide-scrollbars"],
});
const report = [];
try {
  for (const vp of VIEWPORTS) {
    for (const [name, path] of PAGES) {
      const page = await browser.newPage();
      await page.setViewport({ width: vp.w, height: vp.h, deviceScaleFactor: 1, isMobile: vp.mobile, hasTouch: vp.mobile });
      await page.goto(base + path, { waitUntil: "load", timeout: 20000 });
      await page.evaluate(() => document.fonts.ready);
      await new Promise((r) => setTimeout(r, 600));
      const file = join(outDir, `${name}-${vp.w}.png`);
      await page.screenshot({ path: file });
      const nav = await page.evaluate(() => {
        const n = document.querySelector(".nav");
        return n ? { scroll: n.scrollWidth, client: n.clientWidth } : null;
      });
      const docOverflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      let axe = null;
      if (vp.w !== 834) {
        await page.evaluate(AXE);
        axe = await page.evaluate(async () => {
          const r = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] } });
          return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, targets: v.nodes.slice(0, 3).map((n) => n.target.join(" ")) }));
        });
      }
      report.push({ page: name, path, width: vp.w, nav, docOverflow, axe });
      console.log(name, vp.w, JSON.stringify({ nav, docOverflow, axe }));
      await page.close();
    }
  }
} finally {
  await browser.close();
}
writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2) + "\n");
