// One run of the paper account. The scheduled workflow (.github/workflows/paper.yml) calls this every hour of the trading day.
//   node paper/run.js <ledger dir> [--port N] [--clock epochSeconds]
// It starts the app's own relay (server.py), opens the app in headless Chromium so it loads live prices and makes its leans
// exactly as it does on a desktop, then calls paperStep() from index.html. The account goes to <ledger dir>/paper/account.json
// and the app's saved scorecard and learned weights to <ledger dir>/paper/storage.json, so the next run carries on from them.
// The first run that can trade also replays ten years of prices (the app's own simulation, one-week holds, top fifth) and
// starts from the weights that replay learned. That replay only sees prices from before the account opens.
// --clock is for tests: it fixes the page's clock (the mock feed is given the same time).
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const dir = path.join(args[0] || 'ledger', 'paper');
const port = +opt('--port', 17899), clock = +opt('--clock', 0);
const KEYS = ['ticker-score-v2', 'ticker-learn-v2'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };

(async () => {
  fs.mkdirSync(dir, { recursive: true });
  const acct = readJson(path.join(dir, 'account.json')), store = readJson(path.join(dir, 'storage.json')) || {};
  const relay = spawn('python3', [path.join(__dirname, '..', 'server.py'), '--no-open', '--stay', '--port', String(port)], { stdio: 'ignore', env: process.env });
  let code = 0, browser = null;
  try {
    await sleep(1200);
    browser = await chromium.launch();
    const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
    page.on('pageerror', e => console.log('page error: ' + e.message));
    if (clock) await page.clock.setFixedTime(clock * 1000);
    await page.addInitScript(s => { for (const k in s) if (typeof s[k] === 'string') localStorage.setItem(k, s[k]); }, store);
    await page.goto(`http://localhost:${port}/`);
    await page.waitForFunction(() => typeof S !== 'undefined' && S.source !== 'none' && !S.loading, null, { timeout: 90000 });
    const src = await page.evaluate(() => S.source);
    if (src !== 'live') {   // a warning, not a failure: one missed hour changes nothing, and the panel shows how old the account is
      console.log('::warning::No live prices, so nothing was done: ' + await page.evaluate(() => S.lastError));
      await browser.close(); relay.kill(); process.exit(0);
    }
    const m = await page.evaluate(() => paperMarket());
    console.log(`market: ${m && m.open ? 'open ' + Math.round(m.mins) + ' min' : 'not open'}, ${m ? m.rank.length : 0} stocks with leans, S&P 500 ${m && m.spx}`);
    let sim = null;
    if (!acct && m && m.open && m.mins >= 30) {   // opening run: start from the replay's weights
      sim = await page.evaluate(async () => {
        S.sim.opts = {years: 10, rounds: 5, mode: 'top', cost: 5, inputs: 'all', hold: 5};
        await simRun();
        const r = S.sim.res;
        if (!r) return {ok: false, msg: S.sim.msg};
        S.learn = Object.assign(learnLoad(), {w: r.final.slice(), a: r.anchor.slice(), use: true, from: `the ${simYear(r.at / 1000)} ten-year replay`, at: Date.now()});
        learnSave(); compute();
        const last = r.rounds[r.rounds.length - 1].test;
        return {ok: true, from: r.from, mid: r.mid, to: r.to, unseen: +last.eq.toFixed(4), hit: last.n ? +(last.hit / last.n).toFixed(4) : null, all: +r.bench.all.eq.toFixed(4), spx: +r.bench.mkt.eq.toFixed(4)};
      });
      console.log('replay: ' + JSON.stringify(sim));
      if (!sim.ok) await page.evaluate(() => { S.learn = Object.assign(learnLoad(), {use: true}); learnSave(); compute(); });   // the replay failed: trade the starting rules, still learning live
    }
    const out = await page.evaluate(([a, sim, keys]) => {
      const m = paperMarket(); if (!m) return null;
      const n = paperStep(a, m); if (!n) return {acct: null};
      if (sim) n.replay = sim;
      n.model = paperModel();
      const st = {}; keys.forEach(k => { const v = localStorage.getItem(k); if (v != null) st[k] = v; });
      return {acct: n, store: st};
    }, [acct, sim, KEYS]);
    if (!out || !out.acct) console.log('nothing to do: the account opens on the first run at least 30 minutes into a trading session');
    else {
      const a = out.acct, t = a.trades.filter(x => !acct || x.at > (acct.at || 0));
      fs.writeFileSync(path.join(dir, 'account.json'), JSON.stringify(a, null, 1) + '\n');
      fs.writeFileSync(path.join(dir, 'storage.json'), JSON.stringify(out.store) + '\n');
      const v = a.marks[a.marks.length - 1].v;
      console.log(`account $${v.toFixed(2)}, cash $${a.cash.toFixed(2)}, ${Object.keys(a.pos).length} holdings, ${t.length} trades this run`);
      t.forEach(x => console.log(`  ${x.side} ${x.s} ${x.sh} @ ${x.fill} = $${x.amt} fee $${x.fee} (${x.why})`));
      fs.writeFileSync(path.join(dir, 'last-run.txt'), `${t.length ? 'Traded' : 'Marked'}: account $${v.toFixed(2)}, ${Object.keys(a.pos).length} holdings, ${t.length} trades\n`);
    }
  } catch (e) { console.log('run failed: ' + (e && e.message || e)); code = 1; }
  if (browser) await browser.close();
  relay.kill();
  process.exit(code);
})();
