# Improvement backlog

A scheduled Claude run takes the top unchecked item each week, builds it, and opens a pull request.
Reorder, edit, or add items to steer it. Anything under "Ground rules" applies to every change.

## Ground rules

- Stay lightweight: one `index.html`, no dependencies, no build step, no accounts or API keys.
- News stays context. It is shown beside the leans and never becomes an input to them, to the scorecard, or to the learning.
- The simulation stays separate from the live scorecard. Replayed results are never mixed into the live record.
- Every prediction keeps its "speculative, not financial advice" label and its counterpoints.
- Never invent data. If something cannot be computed, say so in the interface.
- `tests/run.sh` must pass, and new behavior gets a new check.
- One focused change per pull request.

## Next up

- [ ] **Accessibility pass.** Full keyboard navigation, screen-reader labels, and a table view for each chart.
- [ ] **Lighter refresh.** Update only the numbers that changed instead of redrawing the whole analysis view each minute.
- [ ] **Light and dark toggle.** Let the viewer override the system theme.

## Ideas that need a decision first

- Commentary written by Claude on top of the rule-based leans. Needs an Anthropic API key from the owner.
- A second price source as a backup to Yahoo. Every free one tried so far needs an API key.

## Done

- [x] Tests on every pull request: GitHub Actions runs `tests/run.sh` on each pull request and on each change merged into `main`, so a broken check shows before the change is merged.
- [x] Pre-market and after-hours prices: while the regular session is closed, each stock's latest trade outside regular hours is shown against its last close, in the compact ticker, the analysis view and the detail sheet. Context only.
- [x] One-week leans: every stock and market lean is a call on the coming week, scored five sessions later, and learned from one-week outcomes, so one-week simulation weights can drive them.
- [x] Extra inputs and holding periods: five more price inputs that start at zero weight and are learned, and a simulation that can hold for a session, a week or a month, or buy the top fifth. Volume and news tone were checked and left out.
- [x] Learning and simulation: the six signal weights learn from each scored session, and a simulation replays up to 10 years of real prices, practising on the older years and trading the unseen ones, against the starting rules, every watched stock and the S&P 500. The live scorecard stays separate from the replay.
- [x] Move alerts: a stock is flagged in the compact ticker when its move passes a chosen multiple of its typical day, with an optional desktop notification (once per stock per session, live prices only).
- [x] Compact ticker and full-screen analysis in one window.
- [x] Biggest movers, sector performance, predicted next moves with counterpoints.
- [x] Sector outlook over short, medium, and long term.
- [x] Fallback to saved prices, then labelled demo data, when the feed is unreachable.
- [x] Sector detail sheet: a sector's sheet shows its signals for the short, medium, and long term, and its watched stocks.
- [x] Editable watchlist: add and remove stocks from the interface, checked against the price feed and kept between sessions.
- [x] Windows tray icon: Ticker sits in the notification area with its own icon instead of the taskbar.
- [x] Prediction scorecard: each session's leans are remembered in the browser and checked against the next close, overall and per signal.
- [x] News: a rotating headline cell in the ticker, news behind the moves, a news check on each lean, and "what moved it" in the detail sheet, from trusted outlets, SEC filings and official Bluesky accounts.
