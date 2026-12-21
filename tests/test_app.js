// Browser tests for the Ticker app. Run with tests/run.sh (it starts the servers this file expects).
//   http://localhost:8787  plain server (used with ?demo, no network needed)
//   http://localhost:8788  server whose upstream is tests/mock_yahoo.js, which mimics Yahoo's real response shape
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const DEMO = 'http://localhost:8787/?demo', LIVE = 'http://localhost:8788/?newsgap=20';
const shots = path.join(__dirname, 'shots');
let failures = 0, mock = null;
const check = (name, cond, detail) => { console.log((cond ? 'ok    ' : 'FAIL  ') + name + (cond || detail === undefined ? '' : '  -> ' + JSON.stringify(detail))); if (!cond) failures++; };
const startMock = async (regime, clock) => { mock = spawn('node', [path.join(__dirname, 'mock_yahoo.js'), '9911', regime].concat(clock ? [String(clock)] : []), { stdio: 'ignore' }); await sleep(500); };   // clock: the time the mock feed pretends it is, in epoch seconds
const stopMock = async () => { if (mock) mock.kill(); mock = null; await sleep(300); };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (url, w, h, opts) => {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: w, height: h } }, opts || {}));
    const p = await ctx.newPage();
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(url); await p.waitForSelector('#boot', { state: 'detached', timeout: 20000 }); await sleep(400);
    return p;
  };
  try {
    // ── compact ticker (demo data)
    let p = await open(DEMO, 680, 138);
    check('small window shows the compact ticker', await p.evaluate(() => document.body.className) === 'mode-ticker');
    check('tape lists every stock twice (seamless loop)', await p.locator('#tape-track .ti').count() >= 120);
    check('demo badge is shown', /DEMO/.test(await p.locator('#t-meta').innerText()));
    check('no news cells next to simulated prices', await p.locator('#tape-track .tn').count() === 0);
    await p.screenshot({ path: path.join(shots, 'compact.png') });
    p = await open(DEMO, 420, 520);
    check('tall compact window shows the heat board', await p.locator('#board .chip').count() >= 60);

    // ── thin bar and the Windows host window (window.ps1), with chrome.webview faked
    p = await open(DEMO, 900, 30);
    check('thin bar in a browser shows the expand button but no window controls', await p.locator('#ticker [data-act="expand"]').isVisible() && await p.locator('#ticker .win').isHidden());
    const hostCtx = { viewport: { width: 900, height: 30 } };
    const hp = await (await browser.newContext(hostCtx)).newPage();
    hp.on('pageerror', e => errors.push(e.message));
    await hp.addInitScript(() => { window.__sent = []; window.chrome = window.chrome || {}; window.chrome.webview = { postMessage: m => window.__sent.push(m), addEventListener() {} }; });
    await hp.goto(DEMO); await hp.waitForSelector('#boot', { state: 'detached' }); await sleep(400);
    const fit = await hp.evaluate(() => { const t = document.querySelector('#tape-track .ti'), r = t.getBoundingClientRect(), fs = parseFloat(getComputedStyle(t).fontSize); return { top: r.top, bottom: r.bottom, fs, h: innerHeight }; });
    check('thin bar text fits without clipping', fit.top >= 0 && fit.bottom <= fit.h && fit.fs >= 13, fit);
    check('host window shows minimize, close and throw on the expand row', await hp.locator('#ticker [data-act="minimize"]').isVisible() && await hp.locator('#ticker [data-act="quit"]').isVisible() && await hp.locator('#ticker [data-act="throw"]').isVisible() && await hp.locator('#ticker [data-act="expand"]').isVisible());
    await hp.locator('#ticker [data-act="minimize"]').click(); await hp.locator('#ticker [data-act="quit"]').click(); await hp.locator('#ticker [data-act="throw"]').click();
    check('window buttons message the host', JSON.stringify(await hp.evaluate(() => window.__sent.splice(0))) === '["minimize","quit","throw"]');
    await hp.locator('#tape').click({ position: { x: 200, y: 15 } }); await sleep(300);
    check('clicking the thin bar throws the window and does not open a stock', JSON.stringify(await hp.evaluate(() => window.__sent.splice(0))) === '["throw"]' && await hp.evaluate(() => document.body.className) === 'mode-ticker');
    await hp.mouse.move(300, 15); await hp.mouse.down(); await hp.mouse.move(320, 15, { steps: 4 }); await hp.mouse.up(); await sleep(200);
    check('dragging the thin bar asks the host to move the window', JSON.stringify(await hp.evaluate(() => window.__sent.splice(0))) === '["drag"]');
    await hp.setViewportSize({ width: 680, height: 138 }); await sleep(300);
    await hp.evaluate(() => document.querySelector('#tape-track .ti[data-sym="MSFT"]').click()); await sleep(500);
    check('in the taller ticker, tape stocks still open their detail', await hp.evaluate(() => document.body.className === 'mode-analysis' && S.selected === 'MSFT'));
    check('analysis header has minimize and close in the host', await hp.locator('.a-head [data-act="minimize"]').isVisible() && await hp.locator('.a-head [data-act="quit"]').isVisible());
    await hp.evaluate(() => { S.selected = null; renderDetail(); }); await hp.locator('#analysis [data-act="collapse"]').click(); await sleep(500);
    await hp.locator('#ticker [data-act="expand"]').click(); await sleep(600);
    const fsOn = await hp.evaluate(() => !!document.fullscreenElement);
    await hp.keyboard.press('Escape'); await sleep(600);
    check('Esc leaves full screen in the host window', fsOn && await hp.evaluate(() => !document.fullscreenElement && document.body.className === 'mode-ticker'));
    await hp.close();

    // ── full analysis (demo data)
    p = await open(DEMO, 1920, 1080, { colorScheme: 'dark' });
    check('large window shows the analysis view', await p.evaluate(() => document.body.className) === 'mode-analysis');
    check('movers tables are filled', await p.locator('#a-movers tbody tr[data-sym]').count() >= 10);
    check('11 sector rows', await p.locator('.srow[data-sym]').count() === 11);
    check('prediction cards with counterpoints', await p.locator('.pred .con li').count() >= 6);
    check('speculative label on every prediction', await p.locator('.pred .spec').count() === await p.locator('.pred').count());
    check('disclaimer present', /not financial advice/i.test(await p.locator('.notice').last().innerText()));
    const ol = await p.evaluate(() => ['short', 'medium', 'long'].map(h => S.outlook && S.outlook[h] ? S.outlook[h].all.length : 0));
    check('sector outlook ranks all sectors on three horizons', ol.every(n => n === 11), ol);
    check('sector outlook shows picks with Why and But', await p.locator('#a-outlook .pick').count() >= 3 && await p.locator('#a-outlook .pick p.but').count() === await p.locator('#a-outlook .pick').count());
    check('sector outlook has horizon counterpoints', await p.locator('#a-outlook .ol-cav li').count() >= 6);
    check('full statistics table lists the watchlist', await p.locator('.full tbody tr').count() >= 60);
    await p.locator('[data-act="sim-run"]').click(); await sleep(200);
    check('the simulation refuses to run on simulated prices', /needs real price history/.test(await p.locator('#sim-msg').innerText()) && !(await p.evaluate(() => S.sim.res)));
    check('scorecard records nothing from simulated prices and says so', await p.evaluate(() => localStorage.getItem('ticker-score-v2')) === null && /simulated/.test(await p.locator('#a-score').innerText()) && /none yet/.test(await p.locator('#a-track').innerText()));
    await p.screenshot({ path: path.join(shots, 'analysis.png'), fullPage: true });
    await p.locator('#a-movers tbody tr').first().click(); await p.waitForSelector('#sheet .chart svg');
    check('detail sheet opens with chart and signals', await p.locator('#sheet .sig tbody tr').count() >= 4);
    await p.keyboard.press('Escape');
    check('Esc closes the detail sheet', await p.locator('#modal').isHidden());
    await p.locator('#a-outlook .pick button').first().click();
    check('clicking an outlook pick opens that sector', await p.locator('#modal').isVisible());
    await p.keyboard.press('Escape');
    await p.locator('[data-act="range"][data-k="ret21"]').click();
    await p.locator('.full th[data-k="rsi"]').click();
    check('sorting and sector range toggle do not break the page', await p.locator('.full th.on').innerText().then(t => /RSI/.test(t)));

    // ── sector detail sheet: one sector's signals over three horizons, and its watched stocks
    await p.locator('.srow[data-sym="XLK"]').click(); await p.waitForSelector('#sector-x');
    const sx = await p.evaluate(() => {
      renderDetail();   // demo prices move every few seconds, so the sheet and the model are compared in one step
      const sec = SECTORS.find(x => x.etf === 'XLK'), el = document.querySelector('#sector-x'), text = (box, q) => box.querySelector(q).textContent;
      const hs = ['short', 'medium', 'long'].map(h => { const all = S.outlook[h].all, i = all.findIndex(x => x.sec === sec), x = all[i], box = el.querySelector(`[data-h="${h}"]`);
        const odds = x.dir > 0 ? `${x.pUp}/${100 - x.pUp} to beat` : x.dir < 0 ? `${100 - x.pUp}/${x.pUp} to trail` : 'cancel out';
        return { rows: x.signals.length >= 3 && box.querySelectorAll('.sig tbody tr').length === x.signals.length, odds: text(box, '.sx-odds').includes(odds), rank: text(box, '.sx-rank').startsWith('ranked ' + (i + 1)) && text(box, '.sx-rank').endsWith('of 11 sectors'), spec: !!box.querySelector('.spec'), con: box.querySelectorAll('.con li').length >= 2 }; });
      const mem = UNIVERSE.filter(u => u.sector === sec).map(u => u.sym).sort(), shown = [...el.querySelectorAll('#sx-mem tbody tr')].map(r => r.dataset.sym).sort();
      const modal = document.querySelector('#modal'); modal.scrollTop = 150; renderDetail();
      return { hs, n: mem.length, mem: mem.length >= 5 && mem.join() === shown.join(), sum: text(el, '#sx-sum'), kept: modal.scrollTop };
    });
    check('sector sheet shows its signals for three horizons, matching the outlook', sx.hs.length === 3 && sx.hs.every(h => h.rows && h.odds && h.rank), sx.hs);
    check('each sector horizon keeps its speculative label and counterpoints', sx.hs.every(h => h.spec && h.con), sx.hs);
    check('sector sheet lists its watched stocks and keeps its place on a refresh', sx.mem && sx.sum.startsWith(sx.n + ' watched') && sx.kept === 150, sx);
    const hop = await p.evaluate(() => { document.querySelector('#sx-mem tbody tr').click(); const st = S.stats[S.selected];
      return { kind: st.kind, sector: st.sector.etf, extra: !!document.querySelector('#sector-x'), top: document.querySelector('#modal').scrollTop }; });
    await p.locator('#sheet .m-head .nm button').click();
    const back = await p.evaluate(() => S.selected === 'XLK' && !!document.querySelector('#sector-x'));
    await p.keyboard.press('Escape'); await p.locator('.idx[data-sym="^GSPC"]').click();
    check('a member stock opens at the top of its own sheet and links back to its sector', hop.kind === 'stock' && hop.sector === 'XLK' && !hop.extra && hop.top === 0 && back && await p.locator('#sector-x').count() === 0 && await p.locator('#modal').isVisible(), hop);
    await p.keyboard.press('Escape');
    await p.evaluate(() => localStorage.setItem('ticker-watchlist-v1', JSON.stringify({ v: 1, add: [], remove: ['XOM', 'CVX', 'COP'] })));
    await p.reload(); await p.waitForSelector('#boot', { state: 'detached' }); await sleep(400);
    await p.locator('.srow[data-sym="XLE"]').click();
    check('a sector with no watched stocks says so and still shows its outlook', /No watched stocks are in this sector/.test(await p.locator('#sx-nomem').innerText()) && await p.locator('#sector-x [data-h]').count() === 3 && await p.locator('#sx-mem').count() === 0);

    // ── live path through the proxy, with a mock feed in Yahoo's response shape
    await startMock('bear');
    p = await open(LIVE, 1920, 1080);
    const st = () => p.evaluate(() => ({ source: S.source, n: Object.keys(S.stats).length, preds: Object.values(S.pred).filter(Boolean).length, weekly: Object.keys(S.weekly).length }));
    let s = await st();
    check('live data loads through the proxy', s.source === 'live' && s.n >= 80 && s.preds >= 70 && s.weekly === 12, s);
    check('a symbol missing from the feed is tolerated', await p.evaluate(() => !S.stats.PLTR));

    // ── news: Google News RSS (trusted outlets only), SEC 8-K filings and official Bluesky posts, all through the local server
    await p.waitForFunction(() => S.news.ok && !S.news.busy && S.news.at.g0, null, { timeout: 20000 });
    const nw = await p.evaluate(() => { const its = Object.values(S.news.items); return {
      n: its.length, fool: its.some(i => /Fool/.test(i.source)), nvda: newsFor('NVDA', 36, ['news']).length, msft: newsFor('MSFT', 36, ['news']).length,
      market: marketNews(24).length, social: its.filter(i => i.kind === 'social').map(i => i.title), sources: [...new Set(its.map(i => i.source))] }; });
    check('headlines load and are matched to their stocks', nw.nvda === 3 && nw.msft === 1 && nw.market === 2, nw);
    check('headlines from outlets outside the trusted list are dropped', !nw.fool, nw.sources);
    check('official Bluesky posts load and reposts are skipped', nw.social.length === 3 && nw.social.every(t => /launches today/.test(t)), nw.social);
    check('news card lists headlines next to the movers and market headlines', await p.locator('#a-news .nmov .nl').count() >= 1 && await p.locator('#a-news .nmkt .nl').count() === 2);
    const chk = await p.evaluate(() => { const k = Object.keys(S.news.at).find(k => k.startsWith('sec:')), sym = k && k.slice(4), c = sym && newsCheck(sym, S.pred[sym]); return { sym, lines: c ? c.lines.map(l => l.k + ': ' + l.t) : null }; });
    check('news check flags a fresh earnings filing and a leadership change from the SEC', chk.lines && chk.lines.some(t => /^con: Earnings were filed with the SEC/.test(t)) && chk.lines.some(t => /^ctx: Leadership change filed/.test(t)), chk);
    check('news never changes the lean', await p.evaluate(() => !JSON.stringify(S.pred.NVDA || {}).includes('Earnings were filed')));
    await p.evaluate(() => { S.selected = 'NVDA'; renderDetail(); });
    await p.waitForFunction(() => S.news.at['deep:NVDA'] && !S.news.busy, null, { timeout: 15000 }); await sleep(200);
    const dn = await p.evaluate(() => ({ days: document.querySelectorAll('#sheet .bd').length, withNews: [...document.querySelectorAll('#sheet .bd')].filter(b => b.querySelector('.nl')).length, latest: document.querySelectorAll('#sheet .dnews > .nl').length, check: !!document.querySelector('#sheet .ncheck') }));
    check('detail sheet explains the biggest recent sessions with headlines from around them', dn.days === 3 && dn.withNews === 3 && dn.latest >= 5 && dn.check, dn);
    await p.screenshot({ path: path.join(shots, 'news-detail.png') });
    await p.keyboard.press('Escape');
    const pt = await open(LIVE, 680, 138);
    await pt.waitForFunction(() => S.news.ok && !S.news.busy, null, { timeout: 20000 }); await pt.evaluate(() => renderTicker());
    const tn = await pt.evaluate(() => [...document.querySelectorAll('#tape-track .tn')].map(a => ({ href: a.getAttribute('href'), target: a.target, k: a.querySelector('.tn-k').textContent })));
    check('a news cell rolls through the ticker tape between stocks, opening the article in the browser', tn.length >= 4 && tn.every(t => /^https:/.test(t.href) && t.target === '_blank'), tn.slice(0, 3));
    const r1 = await pt.evaluate(() => [...document.querySelectorAll('#tape-track > .tn')].map(a => a.dataset.news).join()); await pt.evaluate(() => renderTicker());
    check('the news cells rotate to other headlines on the next refresh', r1 !== await pt.evaluate(() => [...document.querySelectorAll('#tape-track > .tn')].map(a => a.dataset.news).join()));
    await pt.screenshot({ path: path.join(shots, 'compact-news.png') });
    check('the news relay refuses anything but its three sources', await pt.evaluate(async () => (await fetch('api/news?src=http://evil.example&q=x')).status === 400 && (await fetch('api/news?src=sec&q=../../etc')).status === 400));
    await pt.context().close();

    // ── prediction scorecard: today's leans are recorded, and an earlier session's leans are scored against the next close
    const rec = await p.evaluate(() => { const sc = scoreLoad(), days = Object.keys(sc.open), o = sc.open[days[0]] || { r: {} }, rows = Object.values(o.r);
      return { days: days.length, rows: rows.length, shape: rows.every(r => r.length === 10 && r[1] > 0 && Math.abs(r[0]) <= 1 && Array.isArray(r[8]) && r[8].length === 11 && Array.isArray(r[9])), market: !!o.m, scored: sc.days.length }; });
    check('scorecard records the session\'s leans from live prices', rec.days === 1 && rec.rows >= 60 && rec.shape && rec.market && rec.scored === 0, rec);
    check('scorecard says it is waiting for five more closes', /Waiting for five more closes: \d+ leans/.test(await p.locator('#sc-wait').innerText()));
    // Plant leans for the session two bars back (the next bar is a finished session): alternate up and down, with only the Trend signal active.
    const want = await p.evaluate(() => {
      const sc = scoreLoad(), r = {}, exp = { n: 0, hit: 0, up: 0, trend: 0 }; let day = null, i = 0;
      for (const u of UNIVERSE) { const d = S.daily[u.sym], q = S.quotes[u.sym]; if (!d || !q || d.c.length < 5) continue;
        const k = d.c.length - 7, base = d.c[k], next = d.c[k + 5], dir = i++ % 2 ? 1 : -1, moved = Math.sign(next - base);
        day = dayOf(d.t[k], q.gmt); r[u.sym] = [dir, base, 1, 0, 0, 0, 0, 0, [1, 0, 0, 0, 0, 0], [dir, -dir]];
        if (moved) { exp.n++; if (moved === dir) exp.hit++; if (moved > 0) { exp.up++; exp.trend++; } } }
      const g = S.daily['^GSPC']; sc.open[day] = { at: 1, m: [1, g.c[g.c.length - 7]], r };
      localStorage.setItem('ticker-score-v2', JSON.stringify(sc)); exp.day = day; exp.mkt = Math.sign(g.c[g.c.length - 2] - g.c[g.c.length - 7]);
      localStorage.setItem('ticker-score-v1', JSON.stringify({ v: 1, open: {}, days: [{ d: 20400, n: 60, hit: 31 }, { d: 20401, n: 50, hit: 24 }] }));   // a next-session record from before the switch
      return exp; });
    await p.evaluate(() => refresh(true)); await sleep(1500);
    const got = await p.evaluate(() => { const sc = scoreLoad(), d = sc.days[0] || {}; return { days: sc.days.length, d: d.d, n: d.n, hit: d.hit, up: d.up, trend: d.sg && d.sg[0], other: d.sg && d.sg[1], m: d.m, open: Object.keys(sc.open).length }; });
    check('scorecard scores a past session against the next close', got.days === 1 && got.d === want.day && got.n === want.n && got.hit === want.hit && got.up === want.up && want.n >= 60, { got, want });
    check('scorecard scores each signal and the market lean', got.trend && got.trend[0] === want.n && got.trend[1] === want.trend && got.other[0] === 0 && got.m && got.m[0] === 1 && got.m[1] === want.mkt && got.open === 1, { got, want });
    const pct = Math.round(want.hit / want.n * 100) + '%';
    check('scorecard shows the hit rate, the per-signal table and its counterpoints', (await p.locator('#sc-stats').innerText()).includes(`${pct} (${want.hit} of ${want.n})`) && await p.locator('#sc-signals tbody tr').count() === 7 && await p.locator('#sc-days tbody tr').count() === 1 && await p.locator('#a-score .ol-cav li').count() >= 3);
    check('the earlier next-session record is shown for reference, apart from the weekly one', /next-session leans were right 50% of the time \(55 of 110, 2 sessions/.test(await p.locator('#sc-old').innerText()));
    check('leans are labelled as one-week calls with a one-week range', /over the next week/.test(await p.locator('#a-preds').innerText()) && /Typical one-week range/.test(await p.locator('#a-preds').innerText()));
    check('track record is shown next to the predictions', (await p.locator('#a-track').innerText()).includes(`${pct} of ${want.n} scored leans`));

    // ── learning: the starting rules are the learner's starting point, and a scored session teaches it once
    const lr = await p.evaluate(() => { const L = learnLoad(), sc = scoreLoad().days[0];
      return { days: L.days, w0: L.w[0], sum: L.w.reduce((a, x) => a + Math.abs(x), 0), lr: sc.lr, use: L.use }; });
    check('a scored session teaches the learner once: Trend counts more when it was right more often', lr.days === 1 && (want.trend > want.n - want.trend ? lr.w0 > 0.22 : lr.w0 < 0.22) && !lr.use, { lr, want });
    check('the scorecard compares the starting rules with the learned weights on the same leans', lr.lr && lr.lr[0][0] === want.n && lr.lr[0][1] === want.hit && lr.lr[1][1] === want.n - want.hit, lr);
    await p.evaluate(() => refresh(true)); await sleep(800);
    check('the same session is never learned twice', await p.evaluate(() => learnLoad().days) === 1);
    const rulesSame = await p.evaluate(() => { let bad = [], n = 0;
      for (const u of UNIVERSE) { const pr = S.pred[u.sym]; if (!pr) continue; n++;
        const vec = SCORE_SIGNALS.map(nm => { const g = pr.signals.find(x => x.name === nm); return g ? g.score : null; });
        if (Math.abs(learnRead(BASE_W, vec) - pr.score) > 1e-12) bad.push(u.sym); }
      return { n, bad }; });
    check('with the starting weights the learner reproduces every live lean exactly', rulesSame.n >= 60 && rulesSame.bad.length === 0, rulesSame);
    const unit = await p.evaluate(() => {   // signal 1 is always right, signal 4 always wrong, the rest are noise
      const r = rng(5); let w = BASE_W.slice();
      for (let d = 0; d < 400; d++) { const obs = []; for (let k = 0; k < 40; k++) { const y = r() < 0.5 ? 1 : -1, v = [y * r(), r() * 2 - 1, r() * 2 - 1, -y * r(), r() * 2 - 1, r() * 2 - 1]; obs.push([v, y]); } w = learnStep(w, obs); }
      return w.concat([0]).slice(0, 6); });
    check('the learner raises a signal that keeps being right, reverses one that keeps being wrong, and leaves noise near where it was', unit[0] > 0.3 && unit[3] < 0 && [1, 2, 4, 5].every(i => Math.abs(unit[i]) < [0.22, 0.18, 0.22, 0.20, 0.10, 0.08][i] * 1.2), unit);
    await p.locator('#ln-use').check(); await sleep(300);
    const on = await p.evaluate(() => { const pr = S.pred.AAPL; return { use: learnLoad().use, raw: pr.signals.every(s => s.raw != null), w: pr.signals.find(s => s.name === 'Trend').weight, lw: S.learn.w[0] }; });
    check('switching the learned weights on applies them to the stock leans', on.use && on.raw && Math.abs(on.w - Math.abs(on.lw)) < 1e-12, on);
    await p.evaluate(() => { S.learn.w = [-0.3, 0.2, 0.2, 0.15, 0.1, 0.05, 0, 0, 0, 0, 0]; learnSave(); compute(); render(); });
    const flip = await p.evaluate(() => { const pr = Object.values(S.pred).find(x => x && x.signals.some(s => s.name === 'Trend' && s.flip && Math.abs(s.raw) >= 0.08)); const t = pr && pr.signals.find(s => s.name === 'Trend');
      return !!t && t.score === -t.raw && /read in reverse/.test(t.reading) && /wrong way/.test(t.arg); });
    check('a signal learned below zero is read in reverse, and the lean says so', flip);
    check('the Learning card shows the weights and the live comparison', await p.locator('#ln-w tbody tr').count() === 12 && /Starting rules were right/.test(await p.locator('#ln-cmp').innerText()) && /read in reverse/.test(await p.locator('#ln-w').innerText()));
    await p.locator('[data-act="ln-reset"]').click(); const stillW = await p.evaluate(() => learnLoad().w[0]);
    await p.locator('[data-act="ln-reset"]').click(); await sleep(200);
    check('resetting the learning takes two clicks and goes back to the starting rules', stillW === -0.3 && await p.evaluate(() => { const L = learnLoad(); return !L.use && L.days === 0 && L.w.every((x, i) => x === BASE_W[i]); }));

    // ── simulation: the replayed statistics match the live ones, and a run produces practice and unseen results
    const replay = await p.evaluate(() => { const bad = [], mk = simStats(S.stats['^GSPC'].series).pop(); let n = 0;
      for (const u of UNIVERSE) { const st = S.stats[u.sym]; if (!st || !S.pred[u.sym]) continue; n++;
        const x = simStats(st.series).pop(), e = S.stats[u.sector.etf], sx = e ? simStats(e.series).pop() : null;
        for (const k of ['sigma', 'z', 'ma50', 'ma200', 'ret5', 'ret21', 'rsi']) if (!(x[k] == null && st[k] == null) && !(Math.abs(x[k] - st[k]) < 1e-9 * Math.max(1, Math.abs(st[k])))) bad.push(u.sym + ':' + k);
        const pr = predict(Object.assign({sym: u.sym, kind: 'stock', sector: u.sector}, x), {mk, sec: sx, c: st.series, i: st.series.length - 1});
        if (Math.abs(pr.score - S.pred[u.sym].score) > 1e-9) bad.push(u.sym + ':score');
        for (const nm of EXTRA_SIGNALS) { const a = pr.signals.find(q => q.name === nm), b = S.pred[u.sym].signals.find(q => q.name === nm); if (!a !== !b || (a && Math.abs(a.score - b.score) > 1e-9)) bad.push(u.sym + ':' + nm); }
        if (S.pred[u.sym].signals.filter(q => q.extra).length < 4) bad.push(u.sym + ':extras missing'); }
      return { n, bad: bad.slice(0, 8) }; });
    check('the simulation rebuilds exactly the statistics, leans and extra inputs the live view computes', replay.n >= 60 && replay.bad.length === 0, replay);
    await p.locator('#a-sim').scrollIntoViewIfNeeded();
    await p.selectOption('#sim-years', '5'); await p.selectOption('#sim-rounds', '3'); await p.locator('[data-act="sim-run"]').click();
    await p.waitForFunction(() => S.sim.res || /could not/.test(S.sim.msg), null, { timeout: 60000 });
    const sim = await p.evaluate(() => { const r = S.sim.res; if (!r) return { msg: S.sim.msg };
      const last = r.rounds[r.rounds.length - 1];
      return { rounds: r.rounds.length, nTest: r.nTest, nTrain: r.nTrain, len: [r.T.length, last.test.curve.length, r.base.curve.length, r.bench.all.curve.length], fin: [last.test.eq, r.base.eq, r.bench.all.eq, r.bench.mkt.eq].every(x => isFinite(x) && x > 0),
        split: Math.abs(r.nTrain / (r.nTrain + r.nTest) - 0.7) < 0.01, practiceUp: r.rounds.map(x => x.train.hit / x.train.n) }; });
    check('a 5-year simulation runs 3 repeats on practice and unseen years', sim.rounds === 3 && sim.nTrain > 500 && sim.nTest > 200 && sim.split && sim.fin && new Set(sim.len).size === 1 && sim.len[0] === sim.nTest + 1, sim);
    check('the simulation shows its result, each repeat, a chart, what it learned, and counterpoints', /grew|shrank/.test(await p.locator('#sim-lead').innerText()) && await p.locator('#sim-rounds tbody tr').count() === 6 && await p.locator('#sim-chart path.ln').count() === 4 && await p.locator('#sim-w tbody tr').count() === 11 && await p.locator('#a-sim .ol-cav li').count() >= 4);
    await p.locator('#sim-chart #sim-hit').hover(); await sleep(100);
    check('hovering the simulation chart shows all four values for that day', await p.locator('#tip .r').count() === 4);
    await p.locator('#a-sim').screenshot({ path: path.join(shots, 'simulation.png') });
    check('the simulation says it tested one-week leans with eleven inputs', /one-week leans, eleven inputs/.test(await p.locator('#sim-lead').innerText()));
    await p.locator('[data-act="sim-use"]').click(); await sleep(300);
    const used = await p.evaluate(() => { const L = learnLoad(); return L.use && /simulation/.test(L.from) && L.w.every((x, i) => x === S.sim.res.final[i]); });
    check('one-week simulated weights can be used for the live leans, and the Learning card says where they came from', used && /simulation/.test(await p.locator('#ln-status').innerText()) && await p.locator('[data-act="sim-use"]').isDisabled());
    await p.locator('#a-learn').screenshot({ path: path.join(shots, 'learning.png') });
    await p.evaluate(() => { S.learn = learnFresh(); learnSave(); compute(); render(); });
    await p.selectOption('#sim-hold', '1'); await p.selectOption('#sim-inputs', 'six'); await p.selectOption('#sim-mode', 'top');
    await p.locator('[data-act="sim-run"]').click(); await p.waitForFunction(() => !S.sim.busy && S.sim.res && S.sim.res.o.hold === 1, null, { timeout: 60000 });
    const six = await p.evaluate(() => { const r = S.sim.res, l = r.rounds[r.rounds.length - 1]; return { w: l.w.slice(6).every(x => x === 0), held: l.test.held === r.nTest }; });
    check('with the six signals the extra inputs stay at zero, and buying the top fifth is always invested', six.w && six.held && await p.locator('#sim-w tbody tr').count() === 6, six);
    check('next-session weights are not offered for the one-week leans, and it says why', await p.locator('[data-act="sim-use"]').isDisabled() && /one-week calls/.test(await p.locator('#sim-use-note').innerText()));
    await p.screenshot({ path: path.join(shots, 'scorecard.png'), fullPage: true });
    await stopMock();
    await p.evaluate(() => refresh(true)); await sleep(2500);
    s = await st();
    check('feed outage falls back to saved prices', s.source === 'cache' && s.n >= 80, s);
    check('outage is announced', /saved prices/i.test(await p.locator('#a-alert').innerText()));
    check('scorecard keeps its results but stops recording on saved prices', /Nothing is being recorded right now/.test(await p.locator('#a-score').innerText()) && await p.evaluate(() => scoreLoad().days.length) === 1);
    await p.reload(); await p.waitForSelector('#boot', { state: 'detached' }); await sleep(300);
    check('saved prices survive a reload', (await st()).source === 'cache');
    const p2 = await open(LIVE, 680, 138);
    check('no feed and no saved prices gives labelled demo data', await p2.evaluate(() => S.source) === 'demo' && /DEMO/.test(await p2.locator('#t-meta').innerText()));
    await startMock('bull');
    await p.evaluate(() => refresh(true)); await p2.evaluate(() => refresh(true)); await sleep(1500);
    check('recovers to live when the feed returns', (await st()).source === 'live' && await p2.evaluate(() => S.source) === 'live');

    await p.locator('[data-act="score-clear"]').click();
    const kept = await p.evaluate(() => scoreLoad().days.length);
    await p.locator('[data-act="score-clear"]').click();
    check('clearing the scorecard takes two clicks', kept === 1 && await p.evaluate(() => scoreLoad().days.length) === 0 && /No results yet/.test(await p.locator('#a-score').innerText()));

    // ── one window, two forms
    await p2.locator('[data-act="expand"]').click(); await sleep(600);
    check('expand button goes full screen into analysis', await p2.evaluate(() => document.body.className === 'mode-analysis' && !!document.fullscreenElement));
    await p2.locator('[data-act="collapse"]').click(); await sleep(600);
    check('compact button returns to the ticker', await p2.evaluate(() => document.body.className === 'mode-ticker' && !document.fullscreenElement));
    await p2.evaluate(() => document.querySelector('#tape-track .ti[data-sym="MSFT"]').click()); await sleep(600);
    check('clicking a tape symbol expands to its detail', await p2.evaluate(() => document.body.className === 'mode-analysis' && S.selected === 'MSFT' && !document.querySelector('#modal').hidden));

    // ── watchlist editor: add and remove stocks from the interface, kept between sessions
    const wl = await open(LIVE, 1600, 900);
    const boot = async () => { await wl.waitForSelector('#boot', { state: 'detached', timeout: 20000 }); await wl.waitForFunction(() => S.source === 'live' && Object.keys(S.stats).length > 20); await sleep(300); };
    const msg = () => wl.locator('#wl-msg').innerText();
    const add = async (sym, sec, text) => { await wl.fill('#wl-sym', sym); await wl.selectOption('#wl-sec', sec); await wl.locator('#wl-addbtn').click(); await wl.waitForFunction(t => new RegExp(t).test(document.querySelector('#wl-msg').textContent), text); };
    const base = await wl.evaluate(() => UNIVERSE.length);
    await wl.locator('[data-act="wl-open"]').click();
    check('watchlist button opens the editor with every stock listed', await wl.locator('#sheet .wl-chip[data-w]').count() === base && base >= 60 && (await wl.locator('#wl-count').innerText()).startsWith(base + ' stocks'));
    await add('msft', 'tech', 'already on the list');
    await wl.fill('#wl-sym', 'ZZZZ'); await wl.selectOption('#wl-sec', ''); await wl.locator('#wl-addbtn').click();
    const noSector = await msg();
    await wl.locator('[data-act="wl-remove"][data-w="PLTR"]').click();
    await add('PLTR', 'tech', 'Could not get a price for PLTR');     // the mock feed has no PLTR, like a symbol Yahoo does not list
    check('a duplicate, a missing sector and a symbol with no prices are refused', /Choose the sector/.test(noSector) && await wl.locator('#sheet span.wl-chip[data-w="PLTR"]').count() === 0 && await wl.locator('#sheet span.wl-chip[data-w="ZZZZ"]').count() === 0);
    await add('uber', 'ind', 'Added UBER \\(UBER Inc\\) to Industrials');
    await wl.locator('[data-act="wl-remove"][data-w="AAPL"]').click();
    check('staged changes show in the editor before saving', await wl.locator('#sheet span.wl-chip.mine[data-w="UBER"]').count() === 1 && await wl.locator('#wl-gone [data-w="AAPL"]').count() === 1 && /unsaved changes/.test(await wl.locator('#wl-count').innerText()) && await wl.evaluate(() => localStorage.getItem('ticker-watchlist-v1')) === null);
    await wl.locator('[data-act="wl-save"]').click(); await boot();
    const after = await wl.evaluate(() => ({ n: UNIVERSE.length, uber: !!S.stats.UBER && S.stats.UBER.sector.id === 'ind' && S.stats.UBER.name === 'UBER Inc', lean: !!S.pred.UBER, aapl: UNIVERSE.some(u => u.sym === 'AAPL') || !!S.stats.AAPL, pltr: UNIVERSE.some(u => u.sym === 'PLTR'),
      row: !!document.querySelector('.full tr[data-sym="UBER"]'), heat: !!document.querySelector('#a-heat .chip[data-sym="UBER"]'), noRow: !document.querySelector('.full tr[data-sym="AAPL"]'), scored: !!(Object.values(scoreLoad().open)[0] || { r: {} }).r.UBER }));
    check('saving applies the list: the added stock is tracked with a lean, the removed ones are gone', after.n === base - 1 && after.uber && after.lean && !after.aapl && !after.pltr && after.row && after.heat && after.noRow && after.scored, after);
    await wl.reload(); await boot();
    check('the edited list survives a reload', await wl.evaluate(() => UNIVERSE.some(u => u.sym === 'UBER') && !UNIVERSE.some(u => u.sym === 'AAPL')) && await wl.evaluate(() => UNIVERSE.length) === base - 1);
    await wl.keyboard.press('w'); await wl.locator('[data-act="wl-remove"][data-w="MSFT"]').click(); await wl.keyboard.press('f'); await wl.keyboard.press('Escape');
    check('W opens the editor, and Esc closes it without saving or triggering other shortcuts', await wl.locator('#modal').isHidden() && await wl.evaluate(() => document.body.className === 'mode-analysis' && !document.fullscreenElement && UNIVERSE.some(u => u.sym === 'MSFT') && !/MSFT/.test(localStorage.getItem('ticker-watchlist-v1'))));
    await wl.keyboard.press('w'); await wl.locator('[data-act="wl-reset"]').click(); await wl.locator('[data-act="wl-save"]').click(); await boot();
    check('restoring the built-in list brings every stock back', await wl.evaluate(() => UNIVERSE.length) === base && await wl.evaluate(() => UNIVERSE.some(u => u.sym === 'AAPL') && !UNIVERSE.some(u => u.sym === 'UBER') && localStorage.getItem('ticker-watchlist-v1') === null));
    const wd = await open(DEMO, 1600, 900);
    await wd.locator('[data-act="wl-open"]').click(); await wd.fill('#wl-sym', 'UBER'); await wd.selectOption('#wl-sec', 'ind'); await wd.locator('#wl-addbtn').click();
    const demoMsg = await wd.locator('#wl-msg').innerText();
    for (let i = 0; i < 70; i++) await wd.locator('#sheet [data-act="wl-remove"]').first().click();
    check('demo prices cannot vouch for a new symbol, and the list cannot be emptied', /only be added while prices are live/.test(demoMsg) && await wd.locator('#sheet span.wl-chip[data-w]').count() === 5 && /Keep at least 5 stocks/.test(await wd.locator('#wl-msg').innerText()));
    await wl.close(); await wd.close();

    // ── move alerts: flags in the compact ticker, settings kept in this browser, optional desktop notification
    const over = (pg, size) => pg.evaluate(size => stockStats().filter(st => st.sigma > 0 && Math.abs(st.chg / st.sigma) >= size).map(st => st.sym).sort(), size);   // worked out here, not with the app's own helper
    const flagged = (pg, sel) => pg.evaluate(sel => [...new Set([...document.querySelectorAll(sel)].filter(b => b.querySelector('.fl')).map(b => b.dataset.sym))].sort(), sel);
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const live = async pg => { await pg.waitForSelector('#boot', { state: 'detached', timeout: 20000 }); await pg.waitForFunction(() => S.source === 'live' && Object.keys(S.stats).length > 20); await sleep(300); };
    const al = await open(LIVE, 680, 300);
    const w2 = await over(al, 2), tape2 = await flagged(al, '#tape-track .ti'), board2 = await flagged(al, '#board .chip');
    const first = await al.evaluate(sym => { const b = document.querySelector(`#tape-track .ti[data-sym="${sym}"]`), st = S.stats[sym]; return { text: b.querySelector('.fl').textContent, z: Math.abs(st.z).toFixed(1) + '×', title: b.title }; }, w2[0]);
    check('compact ticker flags every stock that moved 2 times its typical day, and no others', w2.length >= 2 && w2.length < 60 && same(tape2, w2) && same(board2, w2), { w2, tape2, board2 });
    check('a flag shows the size of the move and explains itself on hover', first.text === first.z && /typical day/.test(first.title), first);
    check('alerts start with flags on, 2 times, and no notifications', await al.evaluate(() => S.alerts.on && S.alerts.size === 2 && !S.alerts.notify && localStorage.getItem('ticker-alerted-v1') === null));
    await al.setViewportSize({ width: 900, height: 30 }); await sleep(300);
    const thin = await al.evaluate(() => { const f = document.querySelector('#tape-track .ti .fl'), r = f.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight }; });
    check('a flag fits inside the thin bar', thin.top >= 0 && thin.bottom <= thin.h, thin);
    await al.setViewportSize({ width: 1600, height: 900 }); await sleep(300);
    check('the Alerts button shows how many stocks are flagged', await al.locator('#al-n').innerText() === String(w2.length));
    await al.keyboard.press('a');
    check('A opens the alert settings with the flagged stocks listed', await al.locator('#al-form').isVisible() && same(await flagged(al, '#al-list').then(() => al.evaluate(() => [...document.querySelectorAll('#al-list .al-hit')].map(b => b.dataset.sym).sort())), w2) && (await al.locator('#al-count').innerText()).startsWith(w2.length + ' stocks flagged'));
    await al.selectOption('#al-size', '4');
    const w4 = await over(al, 4);
    check('raising the size flags fewer stocks and is stored', w4.length < w2.length && same(await al.evaluate(() => [...document.querySelectorAll('#al-list .al-hit')].map(b => b.dataset.sym).sort()), w4) && await al.evaluate(() => JSON.parse(localStorage.getItem('ticker-alerts-v1')).size === 4) && await al.evaluate(() => document.activeElement.id) === 'al-size', { w4 });
    await al.keyboard.press('f'); await al.keyboard.press('Escape');
    check('Esc closes the alert settings without triggering other shortcuts', await al.locator('#modal').isHidden() && await al.evaluate(() => document.body.className === 'mode-analysis' && !document.fullscreenElement));
    await al.locator('[data-act="al-open"]').click(); await al.locator('#al-on').uncheck();
    check('switching alerts off clears the count and says so', await al.locator('#al-n').isHidden() && /Alerts are off/.test(await al.locator('#al-list').innerText()) && await al.locator('#al-size').isDisabled());
    await al.reload(); await live(al);
    check('alert settings survive a reload', await al.evaluate(() => !S.alerts.on && S.alerts.size === 4 && !S.alerts.notify));
    await al.setViewportSize({ width: 680, height: 300 }); await sleep(300);
    check('with alerts off nothing is flagged in the compact ticker', await al.locator('#ticker .fl').count() === 0);
    await al.setViewportSize({ width: 1600, height: 900 }); await sleep(300);
    await al.keyboard.press('a'); await al.locator('#al-on').check(); await al.selectOption('#al-size', '1.5');
    const w15 = await over(al, 1.5);
    await al.locator(`#al-list .al-hit[data-sym="${w15[0]}"]`).click();
    check('a flagged stock in the list opens its detailed read', await al.evaluate(() => S.selected) === w15[0] && await al.locator('#sheet .sig').count() >= 1 && await al.locator('#al-form').count() === 0);
    await al.keyboard.press('Escape'); await al.setViewportSize({ width: 680, height: 300 }); await sleep(300);
    check('lowering the size flags more stocks in the compact ticker', w15.length > w2.length && same(await flagged(al, '#tape-track .ti'), w15) && same(await flagged(al, '#board .chip'), w15), { n15: w15.length, n2: w2.length });
    await al.close();

    // notifications in a normal browser (the Notification API is replaced with a recorder that, like a browser, remembers the permission across reloads)
    const noteStub = answer => { window.__notes = []; class N { constructor(t, o) { window.__notes.push({ t, b: (o && o.body) || '' }); } close() {} } N.permission = sessionStorage.getItem('perm') || 'default'; N.requestPermission = () => { if (answer === 'granted') { N.permission = 'granted'; sessionStorage.setItem('perm', 'granted'); } return Promise.resolve(answer); }; Object.defineProperty(window, 'Notification', { value: N, configurable: true, writable: true }); };
    const nctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    await nctx.addInitScript(noteStub, 'granted');
    const np = await nctx.newPage(); np.on('pageerror', e => errors.push(e.message));
    await np.goto(LIVE); await live(np);
    const quiet = await np.evaluate(() => window.__notes.length);
    await np.keyboard.press('a'); await np.locator('#al-notify').check(); await np.waitForFunction(() => S.alerts.notify); await sleep(200);
    const n2 = await over(np, 2);
    let notes = await np.evaluate(() => window.__notes.slice());
    check('nothing is announced until notifications are switched on, then the flagged stocks arrive as one notification', quiet === 0 && notes.length === 1 && notes[0].t.startsWith(n2.length + ' stocks moved 2× their typical day') && n2.slice(0, 1).every(() => /\(\d+\.\d×\)/.test(notes[0].b)), notes);
    check('the session remembers which stocks were announced', same(await np.evaluate(() => JSON.parse(localStorage.getItem('ticker-alerted-v1')).syms.slice().sort()), n2));
    await np.evaluate(() => refresh(true)); await sleep(200);
    check('a refresh does not announce the same stocks again', await np.evaluate(() => window.__notes.length) === 1);
    await np.reload(); await live(np);
    check('a reload does not announce them again either', await np.evaluate(() => window.__notes.length === 0 && S.alerts.notify));
    await np.keyboard.press('a'); await np.selectOption('#al-size', '1.5'); await sleep(200);
    const extra = (await over(np, 1.5)).filter(x => !n2.includes(x));
    notes = await np.evaluate(() => window.__notes.slice());
    check('lowering the size announces only the newly flagged stocks', extra.length >= 1 && notes.length === 1 && (extra.length === 1 ? notes[0].t.startsWith(extra[0] + ' ') : notes[0].t.startsWith(extra.length + ' stocks moved 1.5×')) && !n2.some(x => new RegExp('\\b' + x + ' ').test(notes[0].t + ' ' + notes[0].b)), { extra, notes });
    await np.locator('[data-act="al-test"]').click();
    const testNote = await np.evaluate(() => window.__notes.length === 2 && /test/i.test(window.__notes[1].t)) && /Test sent/.test(await np.locator('#al-msg').innerText());
    await np.evaluate(() => { Notification.permission = 'denied'; refresh(true); }); await sleep(300);
    check('permission taken away later is reported instead of claiming notifications are on', /has not given this page permission/.test(await np.locator('#al-state').innerText()));
    check('the test button sends a labelled test notification', testNote);
    await nctx.close();

    // permission refused, and simulated prices
    const dctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    await dctx.addInitScript(noteStub, 'denied');
    const dp = await dctx.newPage(); dp.on('pageerror', e => errors.push(e.message));
    await dp.goto(DEMO); await dp.waitForSelector('#boot', { state: 'detached' }); await sleep(400);
    await dp.keyboard.press('a'); await dp.locator('#al-notify').click(); await dp.waitForFunction(() => /did not give permission/.test(document.querySelector('#al-msg').textContent));
    await dp.locator('[data-act="al-test"]').click();
    check('refused permission leaves notifications off and says why', await dp.evaluate(() => !S.alerts.notify && !document.querySelector('#al-notify').checked && window.__notes.length === 0) && /Could not send one/.test(await dp.locator('#al-msg').innerText()));
    await dp.evaluate(() => { Notification.permission = 'granted'; }); await dp.locator('#al-notify').check(); await dp.waitForFunction(() => S.alerts.notify);
    await dp.evaluate(() => refresh(true)); await sleep(200);
    check('simulated prices are flagged like any others but never announced', await dp.evaluate(() => window.__notes.length === 0 && localStorage.getItem('ticker-alerted-v1') === null) && /prices are simulated/.test(await dp.locator('#al-state').innerText()) && same(await dp.evaluate(() => [...document.querySelectorAll('#al-list .al-hit')].map(b => b.dataset.sym).sort()), await over(dp, 2)));
    await dctx.close();

    // inside the Windows window the notification goes to the host, and only while the market is open
    const actx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    await actx.addInitScript(() => { window.__sent = []; window.chrome = window.chrome || {}; window.chrome.webview = { postMessage: m => window.__sent.push(m), addEventListener() {} }; });
    const ap = await actx.newPage(); ap.on('pageerror', e => errors.push(e.message));
    await ap.goto(LIVE); await live(ap);
    await ap.evaluate(() => { for (const q of Object.values(S.quotes)) if (q.period) q.period = { regular: { start: 1, end: 2 } }; });   // pretend the session has ended
    await ap.keyboard.press('a'); await ap.locator('#al-notify').check(); await sleep(200);
    const shut = await ap.evaluate(() => ({ sent: window.__sent.filter(m => /^notify/.test(m)).length, on: S.alerts.notify, state: document.querySelector('#al-state').textContent }));
    check('nothing is announced while the market is closed', shut.sent === 0 && shut.on && /market is not open/.test(shut.state), shut);
    await ap.evaluate(() => refresh(true)); await sleep(200);
    const a2 = await over(ap, 2);
    let sent = await ap.evaluate(() => window.__sent.filter(m => /^notify/.test(m)));
    const parts = (sent[0] || '').split('\n');
    check('the Windows window is asked to show the notification once the session is open', sent.length === 1 && parts.length === 3 && parts[0] === 'notify' && parts[1].startsWith(a2.length + ' stocks moved') && parts[1].length <= 63 && parts[2].length > 0 && parts[2].length <= 255 && /Notifications are on/.test(await ap.locator('#al-state').innerText()), sent);
    await ap.evaluate(() => refresh(true)); await ap.locator('[data-act="al-test"]').click();
    sent = await ap.evaluate(() => window.__sent.filter(m => /^notify/.test(m)));
    check('the host is not asked twice for the same stocks, and the test button reaches it', sent.length === 2 && /^notify\nTicker test notification\n/.test(sent[1]), sent);
    await actx.close();

    // ── history feed failing while quotes work
    const p3 = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
    p3.on('pageerror', e => errors.push(e.message));
    await p3.route(u => /\/api\/spark\?/.test(u.href) && !/range=1d/.test(u.href), r => r.fulfill({ status: 429, body: 'Too Many Requests' }));
    await p3.goto(LIVE); await p3.waitForSelector('#boot', { state: 'detached' }); await sleep(500);
    const part = await p3.evaluate(() => ({ source: S.source, preds: Object.values(S.pred).filter(Boolean).length, outlook: !!S.outlook, movers: document.querySelectorAll('#a-movers tbody tr[data-sym]').length }));
    check('quotes still show when history is unavailable, with no predictions invented', part.source === 'live' && part.preds === 0 && !part.outlook && part.movers > 0, part);
    await p3.locator('.srow[data-sym="XLK"]').click();
    check('without history the sector sheet says the outlook is unavailable and still lists its stocks', /has not loaded yet/.test(await p3.locator('#sx-none').innerText()) && await p3.locator('#sector-x [data-h]').count() === 0 && await p3.locator('#sx-mem tbody tr').count() >= 5);

    // ── extended hours: pre-market and after-hours trades, shown only while the regular session is closed
    const xo = await open(LIVE, 1600, 900);
    check('while the market is open, extended hours are neither asked for nor shown', await xo.evaluate(() => marketState().key === 'open' && S.ext.at === 0 && !S.ext.busy && !document.querySelector('#a-ext') && !document.querySelector('.xh')));
    await xo.close();
    const xd = await open(DEMO, 680, 300);
    check('simulated prices never show extended hours', await xd.evaluate(() => S.ext.at === 0 && !document.querySelector('.xh') && !document.querySelector('.chip .x')));
    await xd.close();
    // From here the mock feed and the page share a set clock, so the sessions keep New York hours whenever the tests run.
    const ny0 = (() => { const n = Math.floor(Date.now() / 1000); return n - (n - 18000) % 86400; })(), clockAt = h => ny0 + h * 3600;
    const openAt = async (clock, w, h, prep) => {
      const ctx = await browser.newContext({ viewport: { width: w, height: h } }), pg = await ctx.newPage();
      pg.asked = [];
      pg.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
      pg.on('pageerror', e => errors.push(e.message));
      pg.on('request', r => { if (/[?&]prepost=1/.test(r.url())) pg.asked.push(r.url()); });
      if (prep) await prep(ctx);
      await pg.clock.setFixedTime(clock * 1000);
      await pg.goto(LIVE); await live(pg);
      await pg.waitForFunction(() => S.ext.at > 0 || S.ext.err); await sleep(300);
      return pg;
    };
    // What the feed says, worked out here from the raw answer: a stock's latest bar, if it lies outside its regular session.
    const feed = pg => pg.evaluate(async () => {
      const syms = UNIVERSE.map(u => u.sym), out = {};
      for (let i = 0; i < syms.length; i += 20) {
        const j = await (await fetch('api/spark?symbols=' + syms.slice(i, i + 20).join(',') + '&range=1d&interval=5m&prepost=1')).json();
        for (const r of j.spark.result) {
          const R = r.response[0], t = R.timestamp || [], c = R.indicators.quote[0].close || [], reg = R.meta.tradingPeriods.regular[0][0];
          if (!t.length) continue;
          const ts = t[t.length - 1], px = c[c.length - 1];
          if (ts < reg.start || ts > reg.end) out[r.symbol] = { kind: ts < reg.start ? 'pre' : 'post', price: px, close: R.meta.regularMarketPrice, pct: Math.abs((px / R.meta.regularMarketPrice - 1) * 100).toFixed(2) + '%' };
        }
      }
      return out;
    });
    const tagged = (pg, sel, mark) => pg.evaluate(([sel, mark]) => [...new Set([...document.querySelectorAll(sel)].filter(b => b.querySelector(mark)).map(b => b.dataset.sym))].sort(), [sel, mark]);
    const kindsOf = fx => [...new Set(Object.values(fx).map(x => x.kind))].join();
    const money = v => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    await stopMock(); await startMock('bear', clockAt(7));           // 7:00 in New York: the pre-market
    const xp = await openAt(clockAt(7), 680, 300);
    let fx = await feed(xp), xs = Object.keys(fx).sort();
    const watched = await xp.evaluate(() => stockStats().length);
    check('in the pre-market the compact ticker shows a move for every stock that has traded, and for no other', /Pre-market/.test(await xp.locator('#t-status').innerText()) && kindsOf(fx) === 'pre' && xs.length >= 20 && xs.length < watched && same(await tagged(xp, '#tape-track .ti', '.xh'), xs) && same(await tagged(xp, '#board .chip', '.x'), xs) && await xp.locator('#t-idx .xh').count() === 0, { n: xs.length, watched });
    const big = xs.slice().sort((a, b) => parseFloat(fx[b].pct) - parseFloat(fx[a].pct))[0];
    const tag = await xp.evaluate(sym => { const b = document.querySelector(`#tape-track .ti[data-sym="${sym}"]`); return { text: b.querySelector('.xh').innerText.replace(/\s+/g, ' '), title: b.title, shown: b.querySelector('.p').textContent, chip: document.querySelector(`#board .chip[data-sym="${sym}"] .x`).textContent }; }, big);
    check('the move is the latest pre-market trade measured from the last close', tag.text.startsWith('Pre') && tag.text.endsWith(fx[big].pct) && tag.chip.startsWith('Pre ') && tag.chip.endsWith(fx[big].pct) && tag.title.includes('Pre-market ' + money(fx[big].price)) && /last trade \d/.test(tag.title), { tag, want: fx[big] });
    check('the regular-session price and statistics are left alone', tag.shown === money(fx[big].close) && fx[big].price !== fx[big].close && await xp.evaluate(sym => S.stats[sym].price === S.quotes[sym].price && Math.abs(S.stats[sym].chg - (S.quotes[sym].price / S.quotes[sym].prev - 1)) < 1e-12, big));
    await xp.setViewportSize({ width: 900, height: 30 }); await sleep(300);
    const xfit = await xp.evaluate(() => { const r = document.querySelector('#tape-track .ti .xh').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight }; });
    check('the extended-hours move fits inside the thin bar', xfit.top >= 0 && xfit.bottom <= xfit.h, xfit);
    await xp.setViewportSize({ width: 1600, height: 900 }); await sleep(300);
    const card = await xp.evaluate(() => ({ title: document.querySelector('#a-ext h2').textContent, rows: [...document.querySelectorAll('#a-ext tbody tr')].map(tr => tr.dataset.sym), count: document.querySelector('#xh-count').textContent, first: document.querySelector('#a-movers > .card').id }));
    const byMove = xs.slice().sort((a, b) => Math.abs(fx[b].price / fx[b].close - 1) - Math.abs(fx[a].price / fx[a].close - 1)).slice(0, 8);
    check('the analysis view lists the largest pre-market moves above the movers', card.first === 'a-ext' && card.title.startsWith('Pre-market moves') && same(card.rows, byMove) && card.count.startsWith(`${xs.length} of ${watched} watched stocks have traded before the open`) && /do not feed the statistics, leans or alerts/.test(card.count), card);
    await xp.locator(`#a-ext tr[data-sym="${big}"]`).click();
    const line = await xp.locator('#xh-line').innerText();
    const idle = await xp.evaluate(xs => stockStats().map(st => st.sym).filter(s => !xs.includes(s)), xs);
    await xp.keyboard.press('Escape'); await xp.evaluate(sym => { S.selected = sym; renderDetail(); }, idle[0]);
    const noLine = await xp.locator('#xh-line').count() === 0;
    await xp.evaluate(() => { S.selected = '^GSPC'; renderDetail(); });
    check('a detail sheet states the pre-market price with its time, and says nothing for a stock that has not traded or for an index', line.startsWith('Pre-market: ' + money(fx[big].price)) && line.includes(fx[big].pct) && line.includes('last close of ' + money(fx[big].close)) && /last trade \d/.test(line) && idle.length >= 3 && noLine && await xp.locator('#xh-line').count() === 0 && await xp.locator('#sheet .m-head').count() === 1, { line, idle: idle.length });
    const relay = await xp.evaluate(async () => { const tp = async q => (await (await fetch('api/spark?symbols=AAPL&range=1d&interval=5m' + q)).json()).spark.result[0].response[0].meta.tradingPeriods; return { on: !Array.isArray(await tp('&prepost=1')), off: Array.isArray(await tp('')), other: Array.isArray(await tp('&prepost=true')) }; });
    check('the relay asks the feed for extended hours only when told to', relay.on && relay.off && relay.other, relay);
    await xp.close();

    await stopMock(); await startMock('bear', clockAt(17));          // 17:00 in New York: after hours
    const xa = await openAt(clockAt(17), 680, 300);
    fx = await feed(xa); xs = Object.keys(fx).sort();
    const atag = await xa.evaluate(sym => document.querySelector(`#tape-track .ti[data-sym="${sym}"] .xh`).innerText.replace(/\s+/g, ' '), xs[0]);
    check('after the close the compact ticker shows after-hours moves, and a closing print does not count as one', /After hours/.test(await xa.locator('#t-status').innerText()) && kindsOf(fx) === 'post' && xs.length >= 20 && xs.length < watched && same(await tagged(xa, '#tape-track .ti', '.xh'), xs) && same(await tagged(xa, '#board .chip', '.x'), xs) && atag.startsWith('After') && atag.endsWith(fx[xs[0]].pct), { n: xs.length, atag });
    await xa.setViewportSize({ width: 1600, height: 900 }); await sleep(300);
    check('the analysis view lists after-hours moves', (await xa.locator('#a-ext h2').innerText()).startsWith('After-hours moves') && (await xa.locator('#xh-count').innerText()).startsWith(`${xs.length} of ${watched} watched stocks have traded after the close`) && await xa.locator('#a-ext thead th').nth(2).innerText() === 'After hours');
    await xa.close();

    await stopMock(); await startMock('bear', clockAt(22));          // 22:00 in New York: everything is closed
    const xc = await openAt(clockAt(22), 1600, 900);
    fx = await feed(xc); xs = Object.keys(fx).sort();
    const asked = xc.asked.length;
    await xc.evaluate(() => refresh(true)); await sleep(500); await xc.evaluate(() => refresh(true)); await sleep(500);
    check('overnight the last after-hours moves stay on show without asking the feed again on every refresh', /Market closed/.test(await xc.locator('#a-status').innerText()) && asked >= 1 && xc.asked.length === asked && (await xc.locator('#a-ext h2').innerText()).startsWith('After-hours moves') && await xc.locator('#a-ext tbody tr').count() === Math.min(8, xs.length) && xs.length >= 20, { asked, later: xc.asked.length });
    await xc.close();
    const xold = await openAt(clockAt(22), 1600, 900, ctx => ctx.route(u => /prepost=1/.test(u.href), r => r.continue({ url: r.request().url().replace('&prepost=1', '') })));   // a server from before this feature ignores the request
    check('a server that predates extended hours is reported, with nothing invented', /regular hours only/.test(await xold.locator('#xh-none').innerText()) && await xold.locator('#a-ext tbody tr').count() === 0 && await xold.evaluate(() => S.source === 'live' && Object.keys(S.ext.q).length === 0));
    await xold.close();
    const xbad = await openAt(clockAt(22), 1600, 900, ctx => ctx.route(u => /prepost=1/.test(u.href), r => r.fulfill({ status: 502, body: 'Bad Gateway' })));
    check('if extended hours cannot be loaded the view says so and the regular figures stay live', /not available right now/.test(await xbad.locator('#xh-none').innerText()) && await xbad.evaluate(() => S.source === 'live') && await xbad.locator('#a-movers tbody tr[data-sym]').count() >= 10);
    await xbad.close();

    // ── paper account: the trading rules (pure), the section that shows the account, and one scheduled run against the mock feed
    p = await open(DEMO, 1600, 900);
    const pr = await p.evaluate(() => {
      const rank = [], px = {};
      for (let i = 0; i < 50; i++) { const s = 'S' + i; px[s] = 100 + i; rank.push({s, x: 0.5 - i * 0.02, dir: i === 1 ? -1 : 1}); }   // S1 leans down despite its high score
      const m = (o) => Object.assign({at: 1e12, day: 20808, open: true, mins: 60, px, spx: 6000, rank}, o);
      const early = paperStep(null, m({mins: 10})), shut = paperStep(null, m({open: false}));
      const a1 = paperStep(null, m());
      const a2 = paperStep(a1, m({at: 1e12 + 36e5, mins: 120}));                                 // same week: marks only
      const px2 = Object.assign({}, px, {S0: 150});
      const rank2 = rank.map((r, i) => i === 3 ? Object.assign({}, r, {x: -0.3, dir: -1}) : i === 30 ? Object.assign({}, r, {x: 0.9}) : r);
      const a3 = paperStep(a2, m({at: 1e12 + 7 * 864e5, day: 20815, px: px2, spx: 6100, rank: rank2}));   // next week
      const held1 = Object.keys(a1.pos).sort(), sells = a3.trades.filter(t => t.side === 'sell'), buys3 = a3.trades.filter(t => t.side === 'buy' && t.at > a1.at);
      return {early, shut, held1, n1: a1.trades.length, cash1: a1.cash, v1: a1.marks[0].v, t2: a2.trades.length - a1.trades.length, marks2: a2.marks.length, runs2: a2.runs,
        held3: Object.keys(a3.pos).sort(), sells: sells.map(t => [t.s, t.fee, t.why]), buys3: buys3.map(t => t.s), w: a3.weeks.map(w => [w.v1 != null, w.up, w.p.length]),
        fees: a3.fees, fee1: paperFees(1, 1e6), fee2: paperFees(100000, 50)};
    });
    check('the paper account does not open before the session has run 30 minutes, nor while the market is shut', pr.early === null && pr.shut === null);
    check('it opens with $1,000 and buys the top fifth in equal slices, skipping a stock that leans down', pr.n1 === 10 && pr.held1.length === 10 && !pr.held1.includes('S1') && pr.held1.includes('S10') && !pr.held1.includes('S11') && pr.cash1 >= 0 && pr.cash1 < 5 && pr.v1 > 999 && pr.v1 < 1000, pr);
    check('later runs in the same week only mark the account to market', pr.t2 === 0 && pr.marks2 === 1 && pr.runs2 === 2);
    check('next week it sells a pick that turned down, trims the winner, buys the new leader, and pays the sale fees', pr.sells.some(s => s[0] === 'S3' && /leans down/.test(s[2]) && s[1] >= 0.02) && pr.sells.some(s => s[0] === 'S0' && /trim/.test(s[2])) && pr.buys3.includes('S30') && !pr.held3.includes('S3') && pr.held3.length === 10, pr);
    check('the week just ended is closed with its result', JSON.stringify(pr.w[0]) === '[true,1,10]' && pr.w[1][0] === false, pr.w);
    check('sale fees follow the SEC and FINRA rates, rounded up to the cent', pr.fee1.sec === 20.6 && pr.fee1.taf === 0.01 && pr.fee2.taf === 9.79 && pr.fee2.sec === 0.01, [pr.fee1, pr.fee2]);
    await p.close();

    const paperPage = async (route) => {
      const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
      await ctx.route(/paper-trading\/paper\/account\.json/, route);
      const pg = await ctx.newPage(); pg.on('pageerror', e => errors.push(e.message));
      await pg.goto(DEMO); await pg.waitForSelector('#boot', { state: 'detached' }); await sleep(800);
      return pg;
    };
    let pp = await paperPage(r => r.fulfill({ status: 404, body: '404: Not Found' }));
    check('before the account opens, the section says when it will', /has not opened yet/.test(await pp.locator('#pp-none').innerText()));
    await pp.close();
    const acctFile = await (async () => { const q = await (await browser.newContext()).newPage(); await q.goto(DEMO); await q.waitForSelector('#boot', { state: 'detached' });
      return q.evaluate(() => { const rank = [], px = {}; for (let i = 0; i < 30; i++) { px['T' + i] = 50 + i; rank.push({s: 'T' + i, x: 0.4 - i * 0.03, dir: 1}); }
        let a = paperStep(null, {at: 1e12, day: 20808, open: true, mins: 45, px, spx: 6000, rank});
        a = paperStep(a, {at: 1e12 + 7 * 864e5, day: 20815, open: true, mins: 45, px: Object.assign({}, px, {T0: 60}), spx: 6060, rank});
        a.model = {use: true, from: 'the Dec 2026 ten-year replay', days: 3, w: [], scored: [[20800, 40, 22], [20801, 40, 21]]}; return a; }); })();
    pp = await paperPage(r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(acctFile) }));
    const ppText = await pp.locator('#a-paper').innerText();
    check('the paper account section shows value, the S&P 500 comparison, holdings, weeks and trades', /Account value/.test(ppText) && /Same \$1,000 in the S&P 500/.test(ppText) && await pp.locator('#pp-hold tbody tr').count() === 6 && await pp.locator('#pp-weeks tbody tr').count() === 2 && await pp.locator('#pp-trades tbody tr').count() >= 1, ppText.slice(0, 300));
    check('it states the bar for real money and that it has not been met', /Ready for real money\?\s*Not yet/.test(await pp.locator('#pp-verdict').innerText()) && /1 so far/.test(await pp.locator('#pp-verdict').innerText()));
    check('it shows the trading job’s own scorecard', /54% of its one-week leans were right \(43 of 80, 2 sessions\)/.test(await pp.locator('#pp-model').innerText()));
    await pp.close();

    await stopMock(); await startMock('bull', clockAt(11));          // 11:00 in New York: the session is 90 minutes old
    const ledger = require('fs').mkdtempSync(path.join(require('os').tmpdir(), 'paper-'));
    const runOnce = clk => new Promise(res => { let out = ''; const c = spawn('node', [path.join(__dirname, '..', 'paper', 'run.js'), ledger, '--port', '8799', '--clock', String(clk)], { env: Object.assign({}, process.env, { TICKER_UPSTREAM: 'http://127.0.0.1:9911/spark', TICKER_NEWS_UPSTREAM: 'http://127.0.0.1:9911' }) });
      c.stdout.on('data', d => out += d); c.on('exit', code => res({ code, out })); });
    const pr1 = await runOnce(clockAt(11));
    const acct = JSON.parse(require('fs').readFileSync(path.join(ledger, 'paper', 'account.json'), 'utf8')), saved = JSON.parse(require('fs').readFileSync(path.join(ledger, 'paper', 'storage.json'), 'utf8'));
    check('a scheduled run opens the account, starts from the replay’s weights, and saves the account and the app’s scorecard', pr1.code === 0 && acct.trades.length >= 5 && Object.keys(acct.pos).length >= 5 && acct.replay && acct.replay.ok && acct.model.use && /replay/.test(acct.model.from) && 'ticker-learn-v2' in saved && 'ticker-score-v2' in saved, pr1.out);
    const pr2 = await runOnce(clockAt(12));
    const acct2 = JSON.parse(require('fs').readFileSync(path.join(ledger, 'paper', 'account.json'), 'utf8'));
    check('a second run the same day trades nothing and keeps the account', pr2.code === 0 && acct2.trades.length === acct.trades.length && acct2.runs === 2 && /0 trades this run/.test(pr2.out), pr2.out);

    check('no console or page errors', errors.length === 0, errors);
  } catch (e) { console.log('FAIL  test run crashed -> ' + e.message); failures++; }
  await stopMock(); await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})();
