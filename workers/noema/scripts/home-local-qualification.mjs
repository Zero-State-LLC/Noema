// Local-only browser qualification. No email submission or agent execution.
// PLAYWRIGHT_MODULE may point to an existing installation; no dependency is added.
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BASE || 'http://127.0.0.1:8796';
assert(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(base).hostname), 'loopback only');
const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH});
const report = {executed_at:new Date().toISOString(), base, source:process.env.SOURCE_COMMIT, browser:browser.version(), cases:[], measurements:[]};
try {
  for (const width of [390,1280]) {
    for (const mode of ['healthy','abort','http503','invalid-json','timeout','injected-fields']) {
      const context = await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
      const page = await context.newPage();
      const requests = [], failures = [], errors = [];
      page.on('request', r => requests.push({url:r.url(),method:r.method()}));
      page.on('requestfailed', r => failures.push({url:r.url(),error:r.failure()?.errorText}));
      page.on('pageerror', e => errors.push(e.message));
      // Deliberately isolate local evidence from hosted fonts and analytics.
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(base).origin) return route.abort('blockedbyclient');
        if (url.pathname !== '/v1/watch/live' || mode === 'healthy') return route.continue();
        if (mode === 'abort') return route.abort('connectionrefused');
        if (mode === 'timeout') { await new Promise(resolve=>setTimeout(resolve,4500)); return route.abort().catch(()=>{}); }
        if (mode === 'http503') return route.fulfill({status:503,body:'unavailable'});
        if (mode === 'invalid-json') return route.fulfill({contentType:'application/json',body:'not JSON'});
        return route.fulfill({json:{private_message:'PRIVATE_HOME_SENTINEL',research:{score:'RESEARCH_HOME_SENTINEL'},command:'COMMAND_HOME_SENTINEL',narrative:{now:{line:'The relay dimmed.',message:'PRIVATE_HOME_SENTINEL'},recently:[{line:'A plate remains.',xp:900}],world:{players_present:0}}}});
      });
      const start=Date.now();
      await page.goto(base, {waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>!document.querySelector('#home-now-card')?.hasAttribute('aria-busy'), null, {timeout:7000});
      const text=await page.locator('#home-now').innerText();
      const live=await page.locator('#home-live').isVisible();
      if (mode === 'injected-fields') { assert.match(text,/The relay dimmed/); assert.match(text,/A plate remains/); assert(!/PRIVATE_HOME|RESEARCH_HOME|COMMAND_HOME|900/.test(text)); assert(live); }
      else if (mode !== 'healthy') { assert.equal(text,'The public record is at Watch.'); assert(!live); }
      assert.equal(await page.locator('#play-continue').getAttribute('href'),'/watch');
      assert.equal(requests.filter(r=>r.method!=='GET').length,0);
      assert.deepEqual(errors,[]);
      report.cases.push({width,mode,text,live,settled_ms:Date.now()-start,requests,failures,errors});
      await context.close();
    }
    // Fresh, cache-disabled context: actual local responses, not size constants.
    const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
    const page=await context.newPage();
    await page.route('**/*',r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort('blockedbyclient'));
    const cdp=await context.newCDPSession(page);
    await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
    const completed=[], responses=[], failedRequests=[];
    page.on('response',r=>responses.push({url:r.url(),status:r.status()}));
    page.on('requestfailed',r=>failedRequests.push({url:r.url(),error:r.failure()?.errorText}));
    cdp.on('Network.loadingFinished',e=>completed.push({requestId:e.requestId,encodedDataLength:e.encodedDataLength}));
    const response=await page.goto(base,{waitUntil:'networkidle'});
    const html=await response.body();
    const resources=await page.evaluate(()=>performance.getEntriesByType('resource').map(e=>({name:e.name,transferSize:e.transferSize,encodedBodySize:e.encodedBodySize,decodedBodySize:e.decodedBodySize,duration:e.duration})));
    const navigation=await page.evaluate(()=>performance.getEntriesByType('navigation')[0].toJSON());
    assert.equal(response.status(),200);
    assert(responses.some(r=>r.url===base+'/assets/hero-table.jpg' && r.status===200));
    assert(gzipSync(html).length<180*1024);
    report.measurements.push({width,status:response.status(),html_bytes:html.length,html_node_gzip_bytes:gzipSync(html).length,resources,responses,failedRequests,navigation,completed,cdp_encoded_total:completed.reduce((n,e)=>n+e.encodedDataLength,0)});
    await context.close();
  }
  const response=await fetch(base+'/v1/watch/live');
  const body=await response.text();
  report.endpoint={status:response.status,bytes:Buffer.byteLength(body),private_witness_present:false};
  assert.equal(response.status,200);
  console.log(JSON.stringify(report,null,2));
} finally { await browser.close(); }
