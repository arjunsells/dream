// Browser estimates against an explicitly configured mock proxy and a mock own-key route.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { serve, launch, watch, saved, IPHONE, NOON, root } = require('./harness.cjs');
const scan = require('../scan9.js');
const TOKEN = 'synthetic-token-qa', APP = 'http://127.0.0.1:8096', PROXY = 'http://127.0.0.1:8095';
const MEAL = { name: 'Synthetic burrito bowl', kcal: 640, protein: 42, carbs: 70, fat: 18, items: [{ name: 'Rice', portion: '200 g', kcal: 260, protein: 5, carbs: 57, fat: 1 }, { name: 'Chicken', portion: '150 g', kcal: 380, protein: 37, carbs: 13, fat: 17 }], confidence: 0.7 };
const OFFLINE = 'Could not reach the estimator. Check the connection and settings.';
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (test, what, ms = 30000) => { const end = Date.now() + ms; while (!test()) { if (Date.now() > end) throw Error('timed out waiting for ' + what); await wait(20); } };

(async () => {
  // The mock proxy: a different origin than the app, so the browser enforces CORS exactly as on a phone. Like the CHAD
  // proxy it checks the token first, then answers an empty body with 400 (that is the Settings token check).
  let mode = 'ok', proxyCalls = [], probes = [], stalled = [], health = 0, aborted = 0;
  const proxy = http.createServer((req, res) => {
    const cors = mode === 'nocors' ? {} : { 'Access-Control-Allow-Origin': req.headers.origin || '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Dream-Token', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
    const send = (status, body) => { res.writeHead(status, { ...cors, 'Content-Type': 'application/json' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    if (req.method === 'GET' && req.url === '/health') { health++; return send(200, { ok: true, busy: 0 }); }
    let raw = ''; req.on('data', c => raw += c); req.on('end', () => {
      const body = JSON.parse(raw || '{}'), call = { url: req.url, headers: req.headers, body };
      if (!body.image && !body.text) probes.push(call); else proxyCalls.push(call);
      if (req.headers['x-dream-token'] !== TOKEN) return send(401, { error: 'unauthorized' });
      if (!body.image && !body.text) return send(400, { error: 'send image and/or text' });
      if (mode === 'slow') { res.on('close', () => { if (!res.writableEnded) aborted++; }); return stalled.push(res); }
      if (mode === 'busy-once') { mode = 'ok'; return send(503, { error: 'busy' }); }
      if (mode === 'ok' || mode === 'nocors') return send(200, MEAL);
      if (mode === 'aliases') return send(200, { name: 'Half a roast chicken', grams: 350, kcal: 760, protein_g: 95, carbs_g: 0, fat_g: 42, confidence: 0.65, items: [{ name: 'Roast chicken', grams: 350, kcal: 760, protein_g: 95, carbs_g: 0, fat_g: 42 }], ms: 7000 });
      if (mode === 'empty') return send(200, { name: 'Not food', grams: 0, kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, confidence: 0, items: [] });
      if (mode === 'badjson') return send(200, '{not json');
      if (mode === 'limit') return send(429, { error: 'rate limited, try again soon' });
      if (mode === 'large') return send(413, { error: 'too large (max 8MB)' });
      if (mode === 'f502') return send(502, { error: 'estimate failed, try again' });
      return send(500, { error: 'estimate failed' });
    });
  });
  await new Promise(resolve => proxy.listen(8095, '127.0.0.1', resolve));
  const server = await serve(8096), browser = await launch();
  try {
    const context = await browser.newContext({ viewport: { width: 393, height: 852 }, ...IPHONE, reducedMotion: 'reduce', acceptDownloads: true });
    // The "camera": a 1600 x 1200 canvas stream, so the shutter takes a real (synthetic) frame.
    await context.addInitScript(() => {
      const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const g = c.getContext('2d');
      const draw = () => { g.fillStyle = '#c84'; g.fillRect(0, 0, 1600, 1200); g.fillStyle = '#f4f1ea'; g.beginPath(); g.arc(800, 600, 420, 0, 7); g.fill(); };
      draw(); setInterval(draw, 100);
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => c.captureStream(15) } });
    });
    // The built-in address is answered inside the browser: no test ever reaches the real proxy.
    await context.route('https://*.openfoodfacts.org/**', route => route.fulfill({ json: route.request().url().includes('/product/') ? { status: 0 } : { products: [] } }));
    const page = await context.newPage(), errors = watch(page, text => /ERR_FAILED|ERR_CONNECTION|status of [45][0-9]{2}|CORS|Access-Control|net::/.test(text));        // the mocked failures log network lines
    const openai = []; await context.route('https://api.openai.com/**', route => { openai.push({ auth: route.request().headers().authorization, body: route.request().postDataJSON() }); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: JSON.stringify(MEAL) } }] }) }); });
    await page.clock.install({ time: new Date(NOON) });
    await page.goto(APP + '/');
    const tap = async locator => { await locator.scrollIntoViewIfNeeded(); await locator.tap(); };
    const again = () => wait(460);                                // past the touch shield after a sheet closes
    // v12: the round + opens the full-screen camera; Describe it is on the same screen.
    const camera = async () => {
      await again(); if (!await page.locator('#today').isVisible()) await tap(page.locator('[data-view=today]'));
      await tap(page.locator('#open-camera')); await page.waitForFunction(() => document.getElementById('camera12').open);
    };
    const shoot = async () => {
      await camera(); await page.waitForFunction(() => document.getElementById('camera12-video').videoWidth > 0);
      await tap(page.locator('#camera12-shutter')); await page.waitForFunction(() => !document.getElementById('camera12').open);
    };
    const describe = async words => {
      await camera(); await tap(page.locator('#camera12-describe')); await page.locator('#describe12').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#describe12').inputValue(), '', 'a new description starts empty: old words never linger');
      await page.locator('#describe12').fill(words); await tap(page.locator('#describe12-go'));
    };
    const state = s => page.waitForFunction(s => { const d = document.getElementById('nutrition12'); return d.open && d.dataset.state === s && (s !== 'ready' || document.getElementById('n12-kcal')); }, s, { timeout: 30000 });
    const cardOpen = () => state('ready'), trouble = () => state('error');
    const closed = () => page.waitForFunction(() => !document.getElementById('nutrition12').open);
    const gentle = async () => { const words = await page.locator('#nutrition12 .ch-nut__trouble').innerText(); assert.doesNotMatch(words, /error|fail|\b\d{3}\b|undefined|TypeError|CORS|exception/i, 'gentle words: ' + words); return words; };
    const card = () => page.evaluate(() => ['name', 'kcal', 'protein', 'carbs', 'fat'].map(k => document.getElementById('n12-' + k).value));
    const parts = () => page.evaluate(() => [...document.querySelectorAll('#n12-parts .ch-ing')].map(r => [r.querySelector('.ch-ing__name').textContent, r.querySelector('.ch-ing__grams')?.value ?? '', r.querySelector('.ch-ing__kcal').textContent]));
    const keys = () => page.evaluate(() => [localStorage.getItem('dream:aiProxyUrl'), localStorage.getItem('dream:aiProxyToken')]);
    const toastText = () => page.locator('#undo-toast').innerText();
    // Settings is behind the gear on Today; all connection controls are inside Advanced.
    const advanced = async () => { if (!await page.locator('#settings').isVisible()) { if (!await page.locator('#today').isVisible()) await tap(page.locator('[data-view=today]')); await tap(page.locator('#open-settings')); } await page.locator('#advanced-settings').scrollIntoViewIfNeeded(); if (!await page.locator('#ai-more').evaluate(d => d.open)) await tap(page.locator('#ai-more > summary')); };
    const status = () => page.locator('#ai-status-title').innerText();
    const clearAI = async () => { await page.evaluate(() => ['dream:aiProxyUrl', 'dream:aiProxyToken', 'dream:aiKey'].forEach(k => localStorage.removeItem(k))); await page.goto(APP + '/'); };
    const drafts = page.locator('#recent12 .ch-food.is-draft');
    // A logged draft leaves Recently eaten with the card, and this device's store (IndexedDB) a moment later. (v12 bug,
    // reported: a reload in that moment brings the logged draft back, so the suite waits for the store before reloading.)
    const draftsGone = () => page.waitForFunction(() => !document.querySelector('#recent12 .ch-food.is-draft'), null, { timeout: 15000 });
    const storedDrafts = () => page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => { const q = indexedDB.open('dream-photos-v1'); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); });
      try { return await new Promise(resolve => { const q = db.transaction('drafts').objectStore('drafts').count(); q.onsuccess = () => resolve(q.result); }); } finally { db.close(); }
    });
    const storeEmpty = async () => { const end = Date.now() + 15000; while (await storedDrafts()) { if (Date.now() > end) throw Error('a logged draft stayed in this device’s store'); await wait(25); } };

    await advanced();
    assert.equal(await status(), 'Off');
    await page.locator('#ai-proxy').fill(PROXY);
    await page.locator('#ai-proxy').press('Tab');
    await page.locator('#ai-token').fill(TOKEN);
    await page.locator('#ai-token').press('Tab');
    await page.waitForFunction(() => document.getElementById('ai-status-title').textContent === 'Connected');
    assert.deepEqual(await keys(), [PROXY + '/', TOKEN]);
    assert.equal(await page.locator('#ai-token').inputValue(), '');
    await tap(page.locator('#ai-test'));
    await page.waitForFunction(() => document.getElementById('ai-status-title').textContent === 'Connected');
    assert.ok(probes.length && health >= 2);
    assert.equal(proxyCalls.length, 0);
    // 5. A photo estimate (the shutter): a draft in Recently eaten at once (Analysing…, its photo, a ring), the card while
    //    it works (the photo under a sweep, honest words, Close), the contract, then one editable card.
    mode = 'slow'; await shoot();
    const pending = page.locator('#recent12 .ch-food.is-draft.is-pending');
    await pending.waitFor(); assert.match(await pending.innerText(), /Analysing…[\s\S]*Estimating calories/);
    assert.match(await pending.locator('img').getAttribute('src'), /^data:image\/jpeg;base64,/); assert.equal(await pending.locator('.ch-pend').count(), 1);
    await until(() => stalled.length === 1, 'the photo at the proxy');
    await again(); await tap(pending); await state('pending');
    assert.equal(await page.locator('#nutrition12-title').innerText(), 'Analysing…');
    assert.match(await page.locator('#nutrition12 .ch-nut__wait').innerText(), /Analysing…[\s\S]*Usually about 10 seconds\. You can close this: it carries on and lands in Recently eaten\./);
    assert.match(await page.locator('#nutrition12 .ch-nut__photo.is-pending img').getAttribute('src'), /^data:image\/jpeg;base64,/);
    assert.equal(await page.locator('#nutrition12-save').isVisible(), false, 'nothing to save yet'); assert.deepEqual(await page.locator('#nutrition12-foot button').allInnerTexts(), ['Close']);
    await page.clock.runFor(10000);
    const ring = Number(await page.locator('#nutrition12 .ch-pend').evaluate(e => e.style.getPropertyValue('--p'))); assert.ok(ring > 0.6 && ring < 0.9, 'about 70% at ten seconds: ' + ring);
    stalled.shift().writeHead(200, { 'Access-Control-Allow-Origin': APP, 'Content-Type': 'application/json' }).end(JSON.stringify(MEAL));
    await cardOpen(); mode = 'ok';                                                  // the card turns ready where it is
    const sent = proxyCalls.at(-1);
    assert.equal(sent.url, '/estimate'); assert.equal(sent.headers['x-dream-token'], TOKEN); assert.equal(sent.headers.authorization, undefined); assert.equal(sent.headers.cookie, undefined); assert.equal(sent.headers.referer, undefined);
    assert.match(sent.body.image, /^data:image\/jpeg;base64,/); assert.deepEqual(await page.evaluate(async src => { const image = new Image(); image.src = src; await image.decode(); return [image.naturalWidth, image.naturalHeight]; }, sent.body.image), [1024, 768]);
    assert.equal(sent.body.text, '', 'a plain photo carries no words'); assert.equal(sent.body.hint, ''); assert.equal(sent.body.units, 'metric');
    assert.deepEqual(await card(), ['Synthetic burrito bowl', '640', '42', '70', '18'], 'name, kcal and P/C/F');
    assert.match(await page.locator('#nutrition12 .ch-nut__meta').innerText(), /Photo · 70% sure · check it/); assert.equal(await page.locator('#nutrition12 .ch-nut__photo img').isVisible(), true, 'the photo on top');
    assert.equal(await page.locator('#health12').innerText(), '6.1/10');
    assert.deepEqual(await parts(), [['Rice', '200', '260 kcal'], ['Chicken', '150', '380 kcal']], 'what’s in it, each with its weight');   // (v11 folded the breakdown; v12 shows the ingredients as editable rows)
    // Fix with AI asks what to fix before anything is sent (the correction itself: v12-scan-check), and Cancel goes back.
    const callsNow = proxyCalls.length; await tap(page.locator('#n12-fix')); await tap(page.locator('#n12-send'));
    assert.match(await page.locator('#nutrition12-foot .ch-nut__error').innerText(), /Say what to fix first/); assert.equal(proxyCalls.length, callsNow, 'nothing sent without a note');
    await tap(page.locator('#n12-cancelfix')); assert.deepEqual(await page.locator('#nutrition12-foot button').allInnerTexts(), ['Fix with AI', 'Done', 'Plan for later']);
    // Servings (v12's stand-in for v11's weight field) scale every number from the answer; a typed number overrides and
    // scales from there.
    await tap(page.locator('#n12-less')); assert.equal(await page.locator('#n12-servings').innerText(), '0.5');
    assert.deepEqual((await card()).slice(1), ['320', '21', '35', '9']); assert.deepEqual(await parts(), [['Rice', '100', '130 kcal'], ['Chicken', '75', '190 kcal']]);
    await page.locator('#n12-protein').fill('30'); await page.locator('#n12-protein').blur(); await tap(page.locator('#n12-more'));
    assert.deepEqual((await card()).slice(1), ['640', '60', '70', '18'], 'protein scales from the 30 g typed for half');
    await tap(page.locator('#n12-less')); await page.locator('#n12-kcal').fill('333'); await page.locator('#n12-name').fill('Half a burrito bowl');
    assert.deepEqual(await card(), ['Half a burrito bowl', '333', '30', '35', '9']);
    // Done checks the card as shown: no name, empty calories, a negative or too big number are refused with the words that
    // fix it, and nothing is logged (calories of 0: section 1; an empty protein, carbs or fat counts as 0: browser-check).
    const before = (await saved(page)).entries.length;
    for (const [id, bad, words] of [['n12-name', '', /^Give it a name first\.$/], ['n12-kcal', '', /^Calories need a number from 1 to 50,000\.$/], ['n12-fat', '-2', /^Fat needs a number from 0 to 5,000 g\.$/], ['n12-carbs', '5001', /^Carbs needs a number from 0 to 5,000 g\.$/], ['n12-protein', '-0.5', /^Protein needs a number from 0 to 5,000 g\.$/]]) {
      const was = await page.locator('#' + id).inputValue(); await page.locator('#' + id).fill(bad); await tap(page.locator('#n12-done'));
      assert.match(await page.locator('#nutrition12-foot .ch-nut__error').innerText(), words, id + ' = ' + JSON.stringify(bad));
      assert.equal(await page.locator('#nutrition12').evaluate(d => d.open), true, 'nothing logged with ' + id + ' = ' + JSON.stringify(bad));
      assert.equal((await saved(page)).entries.length, before);
      await page.locator('#' + id).fill(was);
    }
    assert.deepEqual(await card(), ['Half a burrito bowl', '333', '30', '35', '9'], 'the numbers put back');
    await tap(page.locator('#n12-done')); await closed();
    let j = await saved(page); entry = j.entries.at(-1); assert.equal(j.entries.length, before + 1, 'one tap, one entry');
    assert.deepEqual([entry.name, entry.kcal, entry.protein, entry.carbs, entry.fat, entry.portion, entry.source], ['Half a burrito bowl', 333, 30, 35, 9, '175 g', 'photo']);
    assert.deepEqual(entry.ingredients12.map(p => [p.name, p.grams]), [['Rice', 100], ['Chicken', 75]]); assert.ok(entry.photoId);
    assert.equal(JSON.stringify(j).includes('data:image'), false, 'no photo in the journal: it stays in this device’s photo store');
    await draftsGone(); await storeEmpty(); assert.equal(await page.locator(`#recent12 [data-entry="${entry.id}"] img`).count(), 1, 'the draft is gone, and the logged row shows its photo');
    assert.match(await toastText(), /Half a burrito bowl · 333 kcal/);
    await tap(page.locator('#undo-toast button')); assert.equal((await saved(page)).entries.length, before, 'Undo takes it back');
    await tap(page.locator('#undo-toast button')); assert.equal((await saved(page)).entries.at(-1).name, 'Half a burrito bowl', 'Redo logs it again');
    await tap(page.locator('#undo-toast button')); assert.equal((await saved(page)).entries.length, before);
    // Words only (Describe it), and the CHAD proxy's own answer (_g names, grams). v12 keeps a single breakdown line as
    // the meal's one ingredient (it holds the weight); v11 folded it away.
    mode = 'aliases'; await describe('half a roast chicken'); await cardOpen();
    assert.equal(proxyCalls.at(-1).body.image, null); assert.equal(proxyCalls.at(-1).body.text, 'half a roast chicken');
    assert.match(await page.locator('#nutrition12 .ch-nut__meta').innerText(), /Described · 65% sure/); assert.equal(await page.locator('#nutrition12 .ch-nut__photo').count(), 0, 'no photo, no picture');
    assert.deepEqual(await parts(), [['Roast chicken', '350', '760 kcal']]);
    await tap(page.locator('#n12-done')); await closed(); entry = (await saved(page)).entries.at(-1);
    assert.deepEqual([entry.name, entry.portion, entry.kcal, entry.protein, entry.carbs, entry.fat, entry.source], ['Half a roast chicken', '350 g', 760, 95, 0, 42, 'text']);
    // Busy once: still Analysing… while it waits, then one quiet retry after three seconds (v12 shows no "busy" words).
    mode = 'busy-once'; const callsBefore = proxyCalls.length; await describe('rice');
    await until(() => proxyCalls.length - callsBefore === 1, 'the first try');
    assert.equal(await pending.count(), 1, 'still Analysing…'); await wait(250);
    await page.clock.runFor(3100); await cardOpen(); assert.equal(proxyCalls.length - callsBefore, 2);
    await tap(page.locator('#n12-discard')); await closed();

    // 6. Every failure ends in the same friendly card: plain words, the photo or the words kept (and said so), Search food /
    //    Describe it / Retry / Discard; AI settings only where a fresh link helps, Retake photo only for a photo with no
    //    food in it. (v11 offered Try again only where it helps; the v12 card always offers Retry.)
    const offline = kept => new RegExp(esc(OFFLINE) + '[\\s\\S]*' + kept + '\\. Try again when the estimator is available\\.');
    const failures = [['fail', new RegExp(esc(OFFLINE))], ['f502', new RegExp(esc(OFFLINE))], ['badjson', /That answer came back garbled/],
      ['nocors', offline('Your words are kept here')], ['nocors', offline('Your photo is safe here'), true], ['limit', /The AI needs a breather/], ['large', /That photo is too big for the AI/, true],
      ['empty', /No food spotted[\s\S]*Describe it again with more detail, or search for it\./], ['empty', /No food spotted[\s\S]*Retake the photo, or describe it instead\./, true]];
    for (const [which, title, photo] of failures) {
      mode = which; if (photo) await shoot(); else await describe('synthetic toast');
      await trouble();
      const words = await gentle(); assert.match(words, title, which); assert.equal(await page.locator('#nutrition12-title').innerText(), 'Not analysed', which);
      if (!photo) assert.doesNotMatch(words, /your photo|the photo|retake/i, which + ': words only, so no photo to keep or retake');
      for (const id of ['n12-search', 'n12-describe', 'n12-retry', 'n12-discard']) assert.equal(await page.locator('#' + id).isVisible(), true, which + ' ' + id);
      assert.equal(await page.locator('#n12-setup').count(), 0, which + ': no setup needed'); assert.equal(await page.locator('#n12-retake').count(), which === 'empty' && photo ? 1 : 0, which + ' retake');
      if (photo) assert.equal(await page.locator('#nutrition12 .ch-nut__photo img').isVisible(), true, which + ': the photo stays');
      assert.match(await drafts.first().innerText(), ['nocors', 'fail', 'f502'].includes(which) ? /Estimator unavailable · tap to retry/ : / · tap$/, which + ' in Recently eaten');
      if (which === 'empty' && photo) break;
      await tap(page.locator('#n12-discard')); await closed();
    }
    // Retake photo: the photo with no food in it goes quietly and the camera opens again.
    await tap(page.locator('#n12-retake')); await page.waitForFunction(() => document.getElementById('camera12').open && !document.getElementById('nutrition12').open);
    assert.equal(await drafts.count(), 0, 'the empty photo is gone');
    await tap(page.locator('#camera12-close')); await page.waitForFunction(() => !document.getElementById('camera12').open);
    // Search food from the card: the words go along to the add-food sheet; the draft waits, and Retry works.
    mode = 'fail'; await describe('synthetic toast'); await trouble();
    await tap(page.locator('#n12-search')); await page.locator('#builder-sheet').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#builder-search').inputValue(), 'synthetic toast', 'the words go along to search in the add-food sheet');
    await tap(page.locator('#builder-sheet [data-close=builder-sheet]')); await page.locator('#builder-sheet').waitFor({ state: 'hidden' });
    const failed = page.locator('#recent12 .ch-food.is-draft.is-error'); assert.equal(await failed.count(), 1, 'the words wait in Recently eaten');
    mode = 'ok'; await again(); await tap(failed); await trouble(); await tap(page.locator('#n12-retry')); await cardOpen();   // the retry works
    assert.equal(proxyCalls.at(-1).body.text, 'synthetic toast'); await tap(page.locator('#n12-discard')); await closed();
    // A wrong token: say so, and one tap to the setup link field. The draft waits (and this device's photo store never
    // holds a token); with the token right again, Retry finishes it.
    await page.evaluate(() => localStorage.setItem('dream:aiProxyToken', 'synthetic-wrong'));
    await describe('synthetic toast'); await trouble();
    assert.match(await gentle(), /Could not reach the estimator[\s\S]*Check the access token in Settings/); assert.equal(await page.locator('#n12-setup').isVisible(), true);
    const store = await page.evaluate(async () => { const db = await new Promise(r => { const q = indexedDB.open('dream-photos-v1'); q.onsuccess = () => r(q.result); }); const all = (name, how) => new Promise(r => { const q = db.transaction(name).objectStore(name)[how](); q.onsuccess = () => r(q.result); }); return { drafts: JSON.stringify(await all('drafts', 'getAll')), photos: (await all('photos', 'getAll')).map(p => Object.keys(p).sort().join()) }; });
    assert.match(store.drafts, /synthetic toast/); assert.doesNotMatch(store.drafts, /synthetic-wrong|synthetic-token|data:image/, 'drafts keep words, never a token or a photo');
    assert.ok(store.photos.length >= 1 && store.photos.every(k => k === 'image,thumbnail'), 'the photo store holds pictures only: ' + store.photos);
    await tap(page.locator('#n12-setup'));
    assert.equal(await page.locator('#settings').isVisible(), true); assert.equal(await page.locator('#advanced-settings').isVisible(), true);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'ai-proxy', 'proxy settings focused'); await page.waitForFunction(() => document.getElementById('ai-status-title').textContent === 'Access denied');
    await page.evaluate(token => localStorage.setItem('dream:aiProxyToken', token), TOKEN);
    await tap(page.locator('[data-view=today]')); await again(); await tap(failed); await trouble(); await tap(page.locator('#n12-retry')); await cardOpen();
    assert.equal(proxyCalls.at(-1).headers['x-dream-token'], TOKEN); await tap(page.locator('#n12-discard')); await closed();
    // Too slow: the card waits with the words (v12's ring replaces v11's progress words: section 5), then after 100
    // seconds the same friendly card (the clock is fast-forwarded), and the proxy sees the request dropped.
    mode = 'slow'; let abortsBefore = aborted, stalledBefore = stalled.length; await describe('synthetic toast');
    await until(() => stalled.length > stalledBefore, 'the words at the proxy');
    await again(); await tap(pending); await state('pending');
    assert.match(await page.locator('#nutrition12 .ch-nut__wait').innerText(), /Analysing…[\s\S]*“synthetic toast”/); assert.equal(await page.locator('#nutrition12 .ch-nut__spark .ch-pend').count(), 1, 'words: a sparkle with its ring');
    await page.clock.runFor(100500); await trouble();
    assert.match(await gentle(), new RegExp(esc(OFFLINE) + '[\\s\\S]*It took too long to answer\\. Your words are kept here\\.')); assert.equal(await page.locator('#n12-retry').isVisible(), true);
    await until(() => aborted === abortsBefore + 1, 'the dropped request');
    await tap(page.locator('#n12-discard')); await closed();
    // v12 has no Cancel: a closed card carries on (the request is never dropped), photo and all, and while another sheet
    // is open the answer waits in a toast instead of popping up unasked.
    abortsBefore = aborted; stalledBefore = stalled.length; await shoot();
    await until(() => stalled.length > stalledBefore, 'the photo at the proxy');
    await again(); await tap(pending); await state('pending'); await tap(page.locator('#nutrition12-foot button')); await closed();
    assert.equal(await pending.count(), 1, 'closed, it carries on in Recently eaten'); assert.equal(await pending.locator('img').count(), 1, 'photo and all');
    await again(); await tap(page.locator('#add-food')); await page.locator('#builder-sheet').waitFor({ state: 'visible' });
    stalled.at(-1).writeHead(200, { 'Access-Control-Allow-Origin': APP, 'Content-Type': 'application/json' }); stalled.at(-1).end(JSON.stringify(MEAL));
    await page.locator('#undo-toast').filter({ hasText: 'Your food is ready' }).waitFor(); assert.equal(await page.locator('#nutrition12').evaluate(d => d.open), false, 'no card over the open sheet');
    assert.match(await page.locator('#recent12 .ch-food.is-draft.is-ready').innerText(), /Synthetic burrito bowl[\s\S]*Ready · tap to check and log/);
    assert.equal(aborted, abortsBefore, 'closing the card never drops the estimate');
    await tap(page.locator('#builder-sheet [data-close=builder-sheet]')); await page.locator('#builder-sheet').waitFor({ state: 'hidden' });
    await tap(page.locator('#undo-toast button')); await cardOpen(); assert.equal(await page.locator('#n12-name').inputValue(), 'Synthetic burrito bowl');
    await tap(page.locator('#n12-discard')); await closed();
    mode = 'ok';

    // 7. Backups never carry AI settings or photos: no proxy, no token, no key. The journal never holds them either.
    await page.evaluate(() => localStorage.setItem('dream:aiKey', 'synthetic-key-qa'));
    await advanced();
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export-backup').click()]);
    const backup = fs.readFileSync(await download.path(), 'utf8');
    for (const secret of [TOKEN, 'synthetic-key-qa', '127.0.0.1:8095', 'aiProxy', 'ai-key', 'data:image']) assert.equal(backup.includes(secret), false, 'backup excludes ' + secret);
    assert.ok(JSON.parse(backup).journal.entries.length >= 1);
    assert.equal(JSON.stringify(await saved(page)).match(/synthetic-token|synthetic-key|8095/), null, 'the journal holds no AI settings');
    // The proxy wins over the own key; Disconnect (with Undo) leaves the own key as the fallback.
    await describe('rice'); await cardOpen(); await tap(page.locator('#n12-discard')); await closed();
    assert.equal(openai.length, 0, 'proxy first');
    await advanced(); await tap(page.locator('#ai-disconnect'));
    assert.deepEqual(await keys(), [null, null]); assert.equal(await status(), 'Own key'); assert.match(await toastText(), /AI disconnected/);
    await tap(page.locator('#undo-toast button')); assert.deepEqual(await keys(), [PROXY + '/', TOKEN], 'Undo reconnects with the same token');
    await tap(page.locator('#ai-disconnect'));
    if (!await page.locator('#ai-more').evaluate(d => d.open)) await page.locator('#ai-more > summary').click(); assert.equal(await page.locator('#ai-key').inputValue(), 'synthetic-key-qa');
    await describe('rice'); await cardOpen();
    assert.equal(openai.length, 1); assert.equal(openai[0].auth, 'Bearer synthetic-key-qa'); assert.equal(openai[0].body.store, false);
    assert.equal(await page.locator('#n12-name').inputValue(), 'Synthetic burrito bowl'); await tap(page.locator('#n12-discard')); await closed();
    await advanced(); await tap(page.locator('#ai-disconnect')); assert.equal(await page.evaluate(() => localStorage.getItem('dream:aiKey')), null, 'Disconnect removes an own key too');
    assert.equal(await status(), 'Off');
    assert.deepEqual(errors, []);
    await context.close();

    // 8. The card on a 375 × 667 phone (+ Food › Barcode): no sideways scroll, every field and button a 48 px target, Done
    //    within reach without scrolling.
    const small = await browser.newContext({ viewport: { width: 375, height: 667 }, ...IPHONE, reducedMotion: 'reduce' }), little = await small.newPage(), smallErrors = watch(little, text => /40[0-9]|net::/.test(text));
    const yoghurt = { code: '10000001', product_name: 'Synthetic yoghurt with a rather long name for a small phone', serving_size: '170 g', serving_quantity: 170, nutriments: { 'energy-kcal_100g': 70.6, proteins_100g: 5.9, carbohydrates_100g: 7.1, fat_100g: 1.8 } };
    await small.route('https://*.openfoodfacts.org/**', route => route.fulfill({ json: route.request().url().includes('/product/') ? { status: 1, product: yoghurt } : { products: [yoghurt] } }));
    await little.goto(APP + '/'); await little.locator('#add-food').scrollIntoViewIfNeeded(); await little.locator('#add-food').tap(); await little.locator('#builder-barcode').tap();
    await little.locator('#barcode').fill('10000001'); await little.locator('#barcode-form button').tap();
    await little.waitForFunction(() => { const d = document.getElementById('nutrition12'); return d.open && d.dataset.state === 'ready' && document.getElementById('n12-kcal'); });
    assert.deepEqual(await little.evaluate(() => ['kcal', 'protein', 'carbs', 'fat'].map(k => document.getElementById('n12-' + k).value)), ['120', '10', '12.1', '3.1'], 'one 170 g pot');
    assert.equal(await little.evaluate(() => { const b = document.querySelector('#nutrition12 .ch-sheet__body'); return b.scrollWidth <= b.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth; }), true, 'no sideways scroll');
    for (const [id, height] of await little.locator('#nutrition12 .ch-nut__num, #n12-name, #n12-less, #n12-more, #n12-fix, #n12-done, #nutrition12-save, #nutrition12-close').evaluateAll(es => es.map(e => [e.id, e.getBoundingClientRect().height]))) assert.ok(height >= 48, 'target ' + id + ' ' + height);
    const doneBox = await little.locator('#n12-done').boundingBox(); assert.ok(doneBox.y >= 0 && doneBox.y + doneBox.height <= 667, 'Done within reach');
    await little.locator('#n12-less').tap(); assert.equal(await little.locator('#n12-kcal').inputValue(), '60', 'half a pot');
    await little.locator('#n12-done').tap(); await little.locator('#builder-sheet').waitFor({ state: 'visible' });
    assert.match(await little.locator('#builder-items').innerText(), /60 kcal[\s\S]*85 g/, 'in the meal by weight'); await little.locator('#builder-log').tap();
    const logged = (await saved(little)).entries.at(-1); assert.deepEqual([logged.kcal, logged.portion, logged.source], [60, '85 g', 'barcode'], 'half of the 170 g pot');
    assert.deepEqual(smallErrors, []);
    await small.close();
    console.log('PASS proxy setup, estimates, nutrition editing, error recovery, backup privacy and own-key fallback.');
  } finally { stalled.forEach(res => { try { res.destroy(); } catch { /* closed */ } }); await browser.close(); server.close(); proxy.close(); proxy.closeAllConnections?.(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
