const assert = require('node:assert/strict');
const fs = require('node:fs');
const { serve, launch, saved, CACHE, shellFiles, root } = require('./harness.cjs');
const worker = fs.readFileSync(require('node:path').join(root, 'sw.js'), 'utf8');
const next = 'dream-shell-v2-test';
let upgrade = false;

(async () => {
  const server = await serve(0, { handler(path, response) {
    if (path !== '/sw.js') return false;
    response.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
    response.end(upgrade ? worker.replace(CACHE, next) : worker);
    return true;
  } });
  const browser = await launch();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const origin = 'http://127.0.0.1:' + server.address().port;
    await page.goto(origin);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    const cached = await page.evaluate(async cache => (await (await caches.open(cache)).keys()).map(req => req.url), CACHE);
    for (const path of shellFiles()) assert.ok(cached.includes(new URL(path, origin).href), path);
    await page.reload();
    const journal = await saved(page);
    upgrade = true;
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
    await page.waitForFunction(async ([next, previous]) => await caches.has(next) && !await caches.has(previous), [next, CACHE]);
    await context.setOffline(true);
    await page.reload();
    assert.equal(await page.title(), 'Dream');
    assert.deepEqual(await saved(page), journal);
    console.log('PASS complete precache, Dream cache upgrade and offline reload.');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
