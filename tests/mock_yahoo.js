// Mock of Yahoo's v7 spark endpoint, in the real response shape (verified against the live API),
// plus the three news sources (Google News RSS, SEC EDGAR 8-K atom, Bluesky author feed), also in their real shapes.
const http = require('http');
const regime = process.argv[3] || 'bear';
function rng(seed){let a=seed>>>0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function hash(s){let h=2166136261;for(const c of s){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return h>>>0}
function gauss(r){let u=0;while(!u)u=r();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*r())}
const now = Math.floor(Date.now()/1000), open = now - Math.max(60, Math.min(2*3600, (now - 18000) % 86400 - 60));   // the session opened today in New York time, even just after midnight
const rm = rng(42), mkt = []; for (let i=0;i<253;i++) mkt.push(gauss(rm)*0.009 + (regime==='bear' ? -0.0012 : 0.0006));
function build(sym){
  const r = rng(hash(sym)); const beta = sym.startsWith('^') ? 1 : 0.5 + r()*1.2, idio = sym.startsWith('^') ? 0.001 : 0.006 + r()*0.014;
  let p = 30 + r()*500; const c=[], t=[];
  for (let d=0; d<252; d++){ p *= Math.exp(beta*mkt[d] + gauss(r)*idio); c.push(d%97===13 ? null : +p.toFixed(2)); t.push(open - (252-d)*86400); }
  const prev = +p.toFixed(2);
  let today = beta*mkt[252] + gauss(r)*idio; if (r()<0.12) today += (r()<0.6?-1:1)*(0.04+r()*0.05);
  const intr=[], it=[]; for (let j=0;j<24;j++){ intr.push(j===5?null:+(prev*Math.exp(today*(j+1)/24 + gauss(r)*idio/8)).toFixed(2)); it.push(open+j*300); }
  const price = +(prev*Math.exp(today)).toFixed(2); intr[23]=price;
  return {c,t,prev,intr,it,price};
}
// Long daily histories (5y / 10y) for the simulation: a separate random walk per symbol, on the same weekday-less calendar.
const LONG_N = {'5y': 1260, '10y': 2520}, rl = rng(99), mktL = []; for (let i=0;i<2520;i++) mktL.push(gauss(rl)*0.009 + 0.0003);
function buildLong(sym, n){
  const r = rng(hash(sym+'long')); const beta = sym.startsWith('^') ? 1 : 0.5 + r()*1.2, idio = sym.startsWith('^') ? 0.001 : 0.006 + r()*0.014;
  let p = 20 + r()*200; const c=[], t=[];
  for (let d=0; d<n; d++){ p *= Math.exp(beta*mktL[2520-n+d] + gauss(r)*idio); c.push(+p.toFixed(2)); t.push(open - (n-d)*86400); }
  return {c, t};
}
const xe = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const ago = h => new Date(Date.now() - h*3600e3).toUTCString();
const STORIES = [   // [needle in the query, title, outlet, outlet url, hours ago]
  ['Nvidia', 'Nvidia shares jump after record data-center sales', 'Reuters', 'https://www.reuters.com', 2],
  ['Nvidia', 'Nvidia faces antitrust probe over chip bundling', 'Bloomberg.com', 'https://www.bloomberg.com', 5],
  ['Nvidia', 'Nvidia upgraded at two banks on strong demand', 'CNBC', 'https://www.cnbc.com', 9],
  ['Nvidia', '10 reasons to buy Nvidia stock right now', 'The Motley Fool', 'https://www.fool.com', 1],
  ['Apple', 'Apple wins approval for new App Store terms in Europe', 'CNBC', 'https://www.cnbc.com', 3],
  ['Microsoft', 'Microsoft cuts cloud forecast as growth slows', 'WSJ', 'https://www.wsj.com', 4],
  ['Tesla', 'Tesla recalls 200,000 vehicles over software flaw', 'AP News', 'https://apnews.com', 6],
  ['"Wall Street"', 'Wall Street rallies as Fed signals a pause', 'Reuters', 'https://www.reuters.com', 1],
  ['"Wall Street"', 'Stocks slip as bond yields climb', 'MarketWatch', 'https://www.marketwatch.com', 7],
];
function rss(q){
  const items = STORIES.filter(s => q.includes(s[0])).map(s => [s[1], s[2], s[3], s[4]]);
  if (/when:30d/.test(q) && q.includes('Nvidia')) for (let d=1; d<=30; d++) items.push([`Nvidia stock moves on day ${d} news`, 'Reuters', 'https://www.reuters.com', d*24 - 3]);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Google News</title>` +
    items.map((it,i) => `<item><title>${xe(it[0] + ' - ' + it[1])}</title><link>https://news.google.com/rss/articles/mock${i}</link><guid isPermaLink="false">mock${i}</guid><pubDate>${ago(it[3])}</pubDate><description>x</description><source url="${it[2]}">${xe(it[1])}</source></item>`).join('') + `</channel></rss>`;
}
const atom = sym => `<?xml version="1.0" encoding="ISO-8859-1" ?><feed xmlns="http://www.w3.org/2005/Atom"><title>${sym}</title>` +
  `<entry><category label="form type" scheme="https://www.sec.gov/" term="8-K"/><content type="text/xml"><accession-number>0000-26-${sym}1</accession-number><filing-date>2026-11-20</filing-date><filing-type>8-K</filing-type><items-desc>items 2.02 and 9.01</items-desc></content><link rel="alternate" type="text/html" href="https://www.sec.gov/Archives/edgar/data/1/${sym}1-index.htm"/><title>8-K  - Current report</title><updated>${new Date(Date.now()-26*3600e3).toISOString()}</updated></entry>` +
  `<entry><category label="form type" scheme="https://www.sec.gov/" term="8-K"/><content type="text/xml"><accession-number>0000-26-${sym}2</accession-number><items-desc>items 5.02 and 9.01</items-desc></content><link rel="alternate" type="text/html" href="https://www.sec.gov/Archives/edgar/data/1/${sym}2-index.htm"/><title>8-K  - Current report</title><updated>${new Date(Date.now()-5*86400e3).toISOString()}</updated></entry></feed>`;
const bsky = actor => JSON.stringify({feed: [
  {post: {uri: `at://did:plc:x/app.bsky.feed.post/${actor}1`, author: {handle: actor}, record: {text: 'Our new product launches today.', createdAt: new Date(Date.now()-3*3600e3).toISOString()}, indexedAt: new Date().toISOString()}},
  {post: {uri: `at://did:plc:y/app.bsky.feed.post/zzz`, author: {handle: 'someone.else'}, record: {text: 'A repost that should be skipped', createdAt: new Date().toISOString()}}, reason: {$type: 'app.bsky.feed.defs#reasonRepost'}},
]});
http.createServer((req,res)=>{
  const u = new URL(req.url,'http://x');
  const q = u.searchParams.get('q') || '';
  if (u.pathname === '/google') { res.setHeader('content-type','application/xml; charset=utf-8'); return res.end(rss(q)); }
  if (u.pathname === '/sec') { res.setHeader('content-type','application/atom+xml'); return res.end(atom(u.searchParams.get('CIK'))); }
  if (u.pathname === '/bsky') { res.setHeader('content-type','application/json'); return res.end(bsky(u.searchParams.get('actor'))); }
  const syms = (u.searchParams.get('symbols')||'').split(',').filter(Boolean);
  const range = u.searchParams.get('range');
  res.setHeader('content-type','application/json');
  if (!/Mozilla/.test(req.headers['user-agent']||'')) { res.statusCode=429; return res.end('Too Many Requests'); }
  if (syms.length>20){ res.statusCode=400; return res.end(JSON.stringify({spark:{result:null,error:{code:'Bad Request',description:'Too many symbols'}}})); }
  if (LONG_N[range]) return res.end(JSON.stringify({spark:{result: syms.filter(s=>s!=='PLTR').map(sym=>{ const b=buildLong(sym, LONG_N[range]);
    return {symbol:sym,response:[{meta:{currency:'USD',symbol:sym,regularMarketTime:now,gmtoffset:-18000,regularMarketPrice:b.c[b.c.length-1],
      currentTradingPeriod:{pre:{start:open-19800,end:open},regular:{start:open,end:open+23400},post:{start:open+23400,end:open+37800}}},timestamp:b.t,indicators:{quote:[{close:b.c}]}}]}; }),error:null}}));
  const result = syms.filter(s=>s!=='PLTR').map(sym=>{ const b=build(sym);
    const meta={currency:'USD',symbol:sym,regularMarketTime:now,gmtoffset:-18000,regularMarketPrice:b.price,chartPreviousClose: range==='1d'?b.prev:b.c[0],fiftyTwoWeekHigh:Math.max(...b.c.filter(Boolean),b.price),fiftyTwoWeekLow:Math.min(...b.c.filter(Boolean),b.price),regularMarketDayHigh:Math.max(...b.intr.filter(Boolean)),regularMarketDayLow:Math.min(...b.intr.filter(Boolean)),regularMarketVolume:12345678,shortName:sym+' Inc',
      currentTradingPeriod:{pre:{start:open-19800,end:open},regular:{start:open,end:open+23400},post:{start:open+23400,end:open+37800}}};
    if (range==='1d') meta.previousClose=b.prev;
    return {symbol:sym,response:[{meta, timestamp: range==='1d'?b.it:b.t.concat([open]), indicators:{quote:[{close: range==='1d'?b.intr:b.c.concat([b.price])}]}}]};
  });
  res.end(JSON.stringify({spark:{result,error:null}}));
}).listen(+process.argv[2]||9911,'127.0.0.1');
