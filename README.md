# market-watcher
Small and lightweight vibe coded market watching app

![The compact ticker](docs/compact-ticker.png)

![Full-screen analysis](docs/analysis.png)

*Screenshots use the built-in demo mode, so the prices shown are simulated.*

A very small app for watching the major US stocks. One window, two forms:

- **Compact ticker.** A small strip with the indexes and a scrolling tape of about 70 large US stocks. Every ninth cell is a headline about one of them, from a trusted outlet or an SEC filing, and the headlines rotate each refresh.
- **Full-screen analysis.** Expand the same window and it becomes a dashboard: biggest movers, sector performance, predicted next moves, and the counterpoints to each prediction.

No account, no API key. The whole app is `index.html` plus a tiny local relay that fetches prices and news.

## Install it on Windows

Download **`Ticker-Setup-<version>.exe`** from the [latest release](https://github.com/klippaul/market-watcher/releases/latest) and run it. It installs for your Windows account only (no administrator prompt), adds **Ticker** to the Start menu, and can add a desktop shortcut and start Ticker when you sign in. Uninstall it from Settings > Apps > Installed apps.

Ticker.exe is about 0.2 MB plus Microsoft's WebView2 libraries (about 1 MB in all). It uses the Microsoft Edge WebView2 Runtime that ships with Windows 10 and 11, and .NET Framework 4.8, which is part of Windows, so nothing else is downloaded. No PowerShell or command window is involved. The release also has a portable zip: unzip it anywhere and run `Ticker.exe`.

Windows SmartScreen may warn the first time, because the app is not code-signed: click **More info**, then **Run anyway**.

The first time it runs on Windows 11, Ticker asks for its tray icon to be shown on the taskbar rather than hidden under the `^` arrow. You can change that in Settings > Personalization > Taskbar > Other system tray icons. Right-click the tray icon and pick **Start with Windows** to switch starting at sign-in on or off.

## Run it from the source

Download this repository (green **Code** button, then **Download ZIP**) and unzip it, or clone it.

**Windows (script version):** double-click `Start Ticker.cmd`. It uses the PowerShell that ships with Windows and opens a frameless window (Microsoft Edge WebView2, built into Windows 10 and 11) with no title bar: minimize, close and expand are drawn in the bar itself. The first launch downloads Microsoft's WebView2 SDK package once (about 9 MB from nuget.org, checked against a pinned checksum) into `%LOCALAPPDATA%\Ticker`. If that ever fails, it opens a small Edge or Chrome window instead and writes the reason to `window.log`.

On Windows, Ticker lives in the notification area (the tray, or "hidden icons" under the `^` arrow) with its own icon, a green rising line on a dark tile, instead of a taskbar button. Click the icon to show or hide the ticker; right-click it for **Compact ticker**, **Analysis view**, **Start with Windows** (installed app), and **Exit Ticker**. Minimizing hides the window to the tray, and starting Ticker again while it runs brings the window back. To keep the icon always visible, drag it from the hidden icons onto the taskbar (or turn it on in Settings > Personalization > Taskbar > Other system tray icons).

**Mac or Linux:** run `python3 server.py` (Python 3.8 or newer, standard library only).

The server (or the relay inside Ticker.exe) listens on `http://localhost:17872` (your machine only; it moves to the next free port if that one is taken) and shuts itself down about three minutes after you close the window.

## Use it

| Do this | To get this |
|---|---|
| Click the expand button, press `F`, or maximize the window | Full-screen analysis |
| Press `Esc`, press `F` again, or click **Compact** | Back to the small ticker |
| Click any stock, sector, or index | Its detail sheet: one-year chart, statistics, prediction, counterpoints, and for stocks the headlines behind its biggest recent moves |
| Click a news cell in the tape, or any headline | The article opens in your normal browser |
| Press `R` | Refresh now |
| Click the tray icon (Windows) | Show or hide the ticker; right-click for compact, analysis, and exit |
| Drag the bar (Windows window) | Move the window |
| Click the thin bar, click the ↕ button, or press `T` (Windows window) | Throw the window to the top or bottom edge of the screen |
| Make the window 30 px tall | The thin bar: one row of prices plus the window buttons |
| Make the small window taller | A heat board of every stock appears under the tape |
| Click **Watchlist** or press `W` (analysis view) | The watchlist editor: add or remove stocks |
| Click **Alerts** or press `A` (analysis view) | Move alerts: choose how large a move gets flagged in the compact ticker, and whether to get a desktop notification |

The window picks its form from its size, so resizing it by hand works too. Prices refresh every minute while the market is open and every ten minutes when it is closed.

Tip: on Windows, PowerToys "Always on Top" (`Win+Ctrl+T`) will pin the compact ticker above other windows.

## What the analysis shows

- **Pre-market and after-hours moves:** while the regular session is closed, the latest trade outside regular hours for each stock, against its last close. See [Pre-market and after-hours prices](#pre-market-and-after-hours-prices).
- **Biggest movers:** top gainers, top losers, and the most unusual moves (each stock's move measured against its own typical day).
- **Sectors:** all 11 sectors ranked over 1 day, 5 days, 1 month, or 3 months, with the best and worst stock in each, plus a cyclical-versus-defensive rotation read.
- **Sector outlook:** predicted winning and losing sectors versus the S&P 500 over the short term (1 to 2 weeks), medium term (1 to 3 months), and long term (6 to 12 months), each with its reasons, a counterpoint, a full ranking of all 11 sectors, and horizon-level caveats.
- **Sector detail:** click any sector to open its sheet. Below the chart it shows that sector's outlook for each of the three horizons, signal by signal (the reading, and whether it points to beating or trailing the S&P 500), its rank among the 11 sectors, the reasons and the counterpoints. Under that is a table of the watched stocks in the sector, each with its move, its one-month return against the sector fund, and its own lean. Click a stock to open it, and click the sector name in a stock's sheet to come back.
- **Predicted next moves:** a one-week lean (up, down, or no clear edge) for the overall market and the ten biggest movers, the reasons behind it, a typical one-week price range, and what would change the read.
- **Counterpoints:** every prediction lists the strongest arguments against itself.
- **News behind the moves:** the latest trusted headlines and SEC filings next to the session's biggest movers, plus market headlines. When a mover has no headline, it says whether the move was mostly the market or the sector.
- **News check:** each prediction gets a short check against the news: a fresh earnings filing or leadership change, unusually heavy coverage, or headline wording that agrees with or cuts against the lean. It is shown beside the lean and never changes it or the scorecard.
- **What moved it:** in a stock's detail sheet, its three biggest sessions of the past month, each with the headlines published from the previous close to that evening.
- **Prediction scorecard:** how the past leans actually turned out. The app remembers each session's leans and checks them against the close five sessions later, then shows the hit rate overall, for each of the six signals on its own, and for the overall market lean, next to the share of stocks that rose anyway.
- **Full statistics:** a sortable table of every stock with returns, RSI, volatility, beta, distance from the 52-week high, and volume.

### How the predictions work, and their limits

The "lean" is a weighted blend of six simple, well-known price signals: trend (50-day and 200-day averages), one-month momentum, RSI (overbought or oversold), the size of the latest move, the sector's recent strength, and the broad market's state. The sector outlook works the same way but compares each sector with the S&P 500: one-month relative strength, RSI, and breadth for the short term; three- and six-month relative strength, trend, and market regime for the medium term; twelve-month relative strength, a two-year reversal measure, distance from the 52-week high, the 200-day trend, and volatility for the long term. Signals that agree with the lean are shown as reasons. Signals that disagree are shown as counterpoints, along with structural objections such as "a move this large probably has a news catalyst the model cannot see."

**This is speculative and is not financial advice.** The model sees only prices. News is shown next to it as a check but is never an input, and it knows nothing about valuations or your circumstances. The numbers such as "56/44" are a rough score, not a calibrated probability. Expect it to be wrong often.

### The scorecard

The scorecard is the model's real track record, kept next to its claims. While the app shows live prices it records every watched stock's lean for the session (the last one it saw that day). Each lean is a call on the coming week, so five sessions later it compares the lean with where the stock closed, measured from the price at the time of the lean. Results kept before the leans became one-week calls (December 2026) were next-session results. They are shown separately for reference and are not mixed in. "No clear edge" reads are not scored.

- It only counts sessions when the app was open with live prices. Saved and demo prices are never recorded.
- It lives in this browser's storage on your machine and is not sent anywhere. **Clear record** (two clicks) erases it.
- It keeps about a year of per-session totals, not every individual lean.
- A few sessions prove nothing. Stocks move together, so the number of sessions matters much more than the number of leans, and a good stretch is not a reason to trade on the leans.

### Learning

The lean blends six price signals with hand-set weights (the starting rules). The **Learning** section keeps its own copy of those weights and adjusts it after every scored session:

- A signal that pointed the way the stock then moved gains weight. One that pointed the wrong way loses it, and confident misses move it the most.
- A signal that keeps pointing the wrong way can drop below zero. It then counts the other way, and the lean says so ("read in reverse").
- If every signal keeps missing, all the weights shrink and more stocks show "No clear edge". That is the honest outcome when the signals have no edge.
- A steady pull back toward the starting point keeps one lucky stretch from taking over.

The learning also has five extra price inputs that the starting rules ignore: 11-month momentum (skipping the latest month), the past week's move, strength against its own sector over a month, the sector's 3-month trend against the S&P 500, and distance from the 1-year high. They start at a weight of zero, so they only count once the learning gives them one.

**Use the learned weights for the stock leans** switches the leans over to the learned weights. While it is off, learning carries on in the background. Either way, the section compares the starting rules with the learned weights on the same live sessions. **Reset to starting rules** (two clicks) forgets what was learned. The weights are kept in this browser only. News never feeds into them.

### Simulation

The **Simulation** section tests whether the learned weights would have made money, using 2, 5 or 10 years of real daily closes for the watched stocks:

1. For every past session it rebuilds the six signals from the prices known on that day, with the same code the live leans use.
2. The older 70% of the history is practice and the newest 30% is kept unseen.
3. Each repeat starts from what the one before it learned, practises once more on the older years, then trades the unseen years while it keeps learning, the same way it would live.
4. Inputs: the six signals alone, or with the five extra inputs.
5. Holding period: 1 session, 1 week or 1 month. Each lean is judged and learned from on that period, and the trades are rebalanced that often.
6. Trading: buy the stocks it leans up on (cash when there are none), buy the fifth with the highest scores (always invested), or buy the up leans and short the down ones. Positions are equal-weighted, and the chosen cost is paid on every change.

The results show each repeat's hit rate on the practice and unseen years, how many leans it still made, its return and worst drop, next to the starting rules, holding every watched stock, and the S&P 500. A chart follows $1 through the unseen years. **Use these weights for the stock leans** makes the simulation's weights the starting point for live learning. It is only offered for one-week holds, because the live leans are one-week calls.

Read the results with care. The watchlist is today's list, which favors stocks that did well, so holding all of them is a hard bar to beat and looks better than it would have at the time. Repeats reuse the same years. Returns are price only, without dividends, slippage or taxes. What real data showed in December 2026 (10 years of prices, unseen stretch March 2024 to December 2026, 0.05% cost):

- **Next-session calls have no edge.** No input called the next session right much more than half the time, and learning only moved the hit rate from about 50.2% to 51%. Returns swung from repeat to repeat.
- **One-week calls with all eleven inputs did better.** Over five repeats, $1 grew to between $1.57 and $1.93, against $1.41 for holding every watched stock and $1.15 for the starting rules. The hit rate rose from 50.1% to 52.0%.
- **It does not hold everywhere.** In a separate check on two earlier stretches, the same setup beat holding everything from late 2020 to 2023 ($1.50 against $1.28) but not from late 2017 to mid 2020 ($1.34 against $1.54). That check practised partly on years after the ones it was tested on, and it counted dividends.
- **Two other inputs were dropped.** Daily trading volume was tested and showed no edge, so it is not used. It would also have needed a slower, per-stock price feed. News tone cannot be tested, because there is no free archive of ten years of headlines, so news stays context only.

### Paper account

The **Paper account** section follows $1,000 of pretend money that trades the one-week leans from the day it opened, going forward only. The app on your computer does not trade. A scheduled GitHub Actions job (`.github/workflows/paper.yml`) runs `paper/run.js` every hour of the trading day: it opens this same app headless, lets it load live prices and make its leans, and then trades or just updates the value. Every run is committed to the `paper-trading` branch, so each decision is public and timestamped before its outcome is known. The section reads `paper/account.json` from that branch.

- **When it trades:** once a week, on the first run at least 30 minutes after the open. The very first run that can trade opens the account and buys straight away.
- **What it holds:** the fifth of watched stocks with the highest lean scores, in equal slices. A holding stays while it remains in the top two-fifths, which saves costs. A stock that leans down is never bought, and its slice stays in cash. Trades smaller than $5, or than a tenth of a slice, are skipped.
- **Which leans:** on its first run it replays ten years of prices (the Simulation below, with one-week holds, eleven inputs and top-fifth trading) and starts from the weights that replay learned. After that it keeps learning from its own scored live leans. The replay only uses prices from before the account opened.
- **Costs:** a commission-free US broker with fractional shares. That means $0 commission and no account fee. Each buy fills 0.05% above the quote and each sale 0.05% below, for spread and slippage. Each sale also pays the SEC Section 31 fee ($20.60 per million dollars sold, the rate since April 4, 2026) and the FINRA trading activity fee ($0.000195 a share, capped at $9.79). Both fees are rounded up to the cent.
- **The comparison:** the same $1,000 put into the S&P 500 at the same moment, paying the same spread. Both are price only, without dividends.
- **The bar for real money:** at least 26 weeks of results, ahead of the S&P 500 after costs, with weekly gains steady enough that luck is an unlikely explanation (a t-score of 2 or more on the weekly margin over the index). The section says whether that bar has been met.

## Where the data comes from

Prices come from Yahoo Finance's public chart feed, which needs no API key. It is an unofficial feed: quotes can lag, and Yahoo could change or limit it at any time.

If the feed cannot be reached, the app falls back in this order and always tells you which one you are looking at:

1. **Live** prices (green badge).
2. **Saved prices** from the last successful update, with the time they were saved.
3. **Demo** mode with clearly labelled simulated prices, so the app still opens. It switches back to live data by itself when the feed returns.

Add `?demo` to the address to force demo mode.

### Pre-market and after-hours prices

US stocks also trade before the open (4:00 to 9:30 AM Eastern) and after the close (4:00 to 8:00 PM). While the regular session is closed, the app asks the same feed for those trades and shows each stock's latest one next to its regular figures:

- **Compact ticker:** a small `Pre ▲0.42%` or `After ▼1.10%` after the regular change, in the tape and on the heat board. Hover for the price and the time of the trade.
- **Analysis view:** a "Pre-market moves" or "After-hours moves" card above the movers lists the eight largest, and says how many watched stocks have traded.
- **Detail sheet:** one line under the name with the price, the change, and the time.

The change is measured from the last regular close. Overnight and at the weekend, the last after-hours trades stay on show. Things to know:

- Few shares change hands outside regular hours, so a price can jump on one small trade or sit unchanged for a long time. The time of the trade is always shown.
- A stock that has not traded outside regular hours shows nothing, and so do the indexes, which only exist during the regular session.
- It is context only. The statistics, the leans, the scorecard, the learning and the move alerts keep using regular-session prices.
- Saved prices and demo prices never show extended hours.
- If you run the script version, the local server (`server.ps1` or `server.py`) has to be the one that came with this `index.html`. An older server answers with regular hours only, and the app says so.

### News

Everything here is free and needs no key. The local server relays three fixed sources and nothing else:

| Source | What it gives | Limits |
|---|---|---|
| Google News RSS search, limited with `site:` filters to Reuters, AP, Bloomberg, WSJ, Financial Times, CNBC, MarketWatch, Barron's, The New York Times and Axios | Headlines, outlet, time, link | Up to 100 results per search, so companies are searched four at a time. Google allows the feed for personal, non-commercial reading. Paywalled outlets show the headline but may not let you read the article. |
| SEC EDGAR 8-K filings | The company's own official disclosures, translated from item numbers (for example 2.02 = results, 5.02 = executive change) | Fetched for the session's biggest movers and any stock you open, at most every few hours. |
| Bluesky posts from company accounts whose handle is the company's own web domain (Bluesky verifies that) | Official posts | Only Microsoft, Netflix and Cisco have such an account among the watched stocks, and they rarely post. |

Headlines are matched to stocks by company name (edit `NEWS_TERMS` in `index.html` to tune that), so an occasional one will be off, like a story about the fruit. Headlines refresh every 30 minutes around market hours and every 90 minutes otherwise, one request at a time, and the last month is kept in browser storage so past big moves keep their headlines. News is hidden while prices are simulated, so real headlines are never paired with made-up moves.

What is not included, because it is not free or not reachable without an account: X (Twitter), Truth Social, LinkedIn, Threads, Facebook and Instagram all need paid API access or an app review, so posts by executives on those platforms are not shown. Their news usually reaches the outlets above or an 8-K within hours.

## Change the watchlist

In the analysis view, click **Watchlist** (or press `W`). To add a stock, type its symbol, choose its sector, and click **Add**. The app checks the symbol against the price feed first, so a symbol with no prices is refused, and it fills in the company name if you leave it empty. Click the × on any stock to remove it. **Save and reload** applies the changes, and **Restore the built-in list** undoes all of them.

- Use Yahoo's symbols. `BRK.B` is accepted and stored as `BRK-B`.
- The sector you choose decides where the stock is grouped and which sector fund it is compared with. The feed does not report sectors, so the app cannot choose it for you.
- Stocks can only be added while prices are live. Removing works at any time.
- The list holds between 5 and 150 stocks. It is kept in this browser's storage on your machine, for the address the app runs on (normally `localhost:17872`). Another browser, another computer, or a different port starts from the built-in list.
- The scorecard keeps the results it already has when the list changes.

The built-in list is the `WATCHLIST` block near the top of the script in `index.html`. Each line is a sector followed by `SYMBOL Name` pairs separated by `|`. Edit it only if you want to change what a fresh browser starts with.

## Move alerts

A stock that has an unusually large day gets a small amber flag next to it in the compact ticker (in the tape and on the heat board), such as `2.4×`. The number is the size of today's move in multiples of that stock's typical day, which is the standard deviation of its daily moves over the last 30 sessions. So a quiet stock is flagged by a smaller move than a jumpy one. It is the same figure the tables call "Vs. typical". A flag describes a move that already happened. It is not a prediction, and it never changes a lean or the scorecard.

In the analysis view, click **Alerts** (or press `A`) to change it. The badge on the button counts the stocks flagged right now.

- **Size:** 1.5, 2, 2.5, 3 or 4 times the typical day. It starts at 2. You can also switch the flags off.
- **Desktop notification (off until you turn it on):** one notification per stock per session, the first time it passes the size. Several stocks crossing at once arrive as one notification. In the Windows app it appears from the tray icon, and clicking it brings the window back. In a browser, the browser asks for permission first.
- Notifications are only sent for live prices while the market is open. Saved prices and demo prices are flagged on screen but never announced.
- **Send a test notification** shows one right away, so you can check that your system lets them through. If nothing appears on Windows, look at Settings > System > Notifications and at Do Not Disturb.
- A stock with too little price history has no typical day to compare with, so it is never flagged, and the Alerts sheet says how many stocks that applies to.
- The settings are kept in this browser's storage on your machine, like the watchlist.

If you run the script version on Windows, notifications need the `window.ps1` that came with this `index.html`. An older `window.ps1` ignores the request, and the test button shows nothing.

## Files

| File | Purpose |
|---|---|
| `index.html` | The whole app: layout, statistics, prediction rules |
| `Start Ticker.cmd` | Windows launcher (double-click) |
| `server.ps1` | Windows local server, run by the launcher |
| `window.ps1` | Windows frameless window, started by the server |
| `server.py` | Local server for Mac, Linux, or Windows with Python |
| `windows/` | The installed Windows app: `Ticker.exe` source (C#, WebView2), its icon, and the Inno Setup installer script |
| `.github/workflows/windows.yml` | Builds, self-tests and packages the Windows app on every push; a `v*` tag publishes a release |
| `.github/workflows/tests.yml` | Runs the browser tests on every pull request and on every change merged into `main` |
| `paper/run.js`, `.github/workflows/paper.yml` | The paper account's hourly run, and the schedule that starts it |
| `tests/` | Browser tests and a mock price and news feed |
| `IMPROVEMENTS.md` | The backlog the weekly improvement run works from |

Both servers accept `--port`/`-Port` to change the port, `--no-open`/`-NoOpen` to skip opening a window, and `--stay`/`-Stay` to keep running after the window closes.

## Development

`tests/run.sh` starts two local servers (one against a mock price feed) and runs about 145 browser checks with Playwright. It needs Python 3, Node, and Playwright with Chromium. Run it before sending a change. GitHub Actions runs the same script on every pull request and on every change merged into `main`, so a broken check shows as a red mark on the pull request before it is merged. The checks use the mock feed and fixed clocks, so the result does not depend on the day or hour they run.

The Windows app builds with `dotnet build windows/Ticker.csproj -c Release` (the .NET SDK can build it on Linux or Mac too). GitHub Actions also runs `Ticker.exe --selftest` on a Windows machine, which checks the relay, loads the page in WebView2 and saves screenshots of both views, then builds the installer with Inno Setup and installs and uninstalls it. Every change merged into `main` is published as a new release automatically (a pushed `v*` tag also publishes one).

Planned improvements live in [IMPROVEMENTS.md](IMPROVEMENTS.md). A scheduled Claude run picks one item from that list each week and opens a pull request, so editing the list is the way to steer what gets built next.
