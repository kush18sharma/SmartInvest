# InvestSmart

A local, web-based investment terminal for **US equities + ETFs** and **Indian NSE/BSE stocks**, optimised for **long-term value/fundamentals investing**, with global boards (indices, FX, commodities, bonds, crypto) for context. All free data sources, runs entirely on your laptop.

Installs as `InvestSmart.app` in `~/Applications` (see [Running as a Mac app](#running-as-a-mac-app)); the project directory is still named `terminal/`.

## What's inside

| Phase | Feature | Status |
|------|---------|--------|
| 0 | Repo scaffold, dark Bloomberg-style UI, single `make dev` | done |
| 1 | Watchlist, candlestick chart, quote panel, symbol search | done |
| 2 | Financial statements, ratios, quality flags, DCF + Graham, news | done |
| 3 | Holdings + transactions (CSV import), live P&L, allocation, XIRR, realized gains | done |
| 4 | Universe loader (S&P 500 sample + NIFTY 50), screener with pre-built filters, save/load | done |
| 5 | Alerts (price / ratios), keyboard nav, scheduler | done |
| 6 | Portfolio performance vs S&P 500 / NIFTY 50 benchmark | done |
| 7 | Peer comparison (sector-mates), historical P/E chart | done |
| 8 | Research journal (per-ticker notes), earnings calendar | done |
| 9 | Alpha Vantage fallback for Indian fundamentals depth | done |
| 10 | Telegram + macOS desktop notifications on alerts | done |
| 11 | PDF tear-sheet export (reportlab) | done |
| 12 | CSV-driven universe expansion (drop your own files in `data/universes/`) | done |
| 13 | Pytest suite for XIRR / FIFO gains / DCF / screener filters / symbols | done |
| 14 | Supply-chain links per ticker + multi-lane Dependencies graph | done |
| 15 | Single-process production mode + `InvestSmart.app` launcher | done |
| 16 | SQLite-backed cache, TanStack Query data layer, screen registry, command bar | done |
| 17 | Home rundown (global indices, movers, world news) + nine-block Markets screen, all lists editable | done |
| 18 | Tabbed sections — one screen owns the work area, Research recomposed into a single view | done |
| 19 | Paper trading — simulated broker with MIS/CNC products, resting orders and real charges | done |
| 20 | Watchlist board on Home, sharing one list with Research, and paste-a-list symbol entry | done |
| 21 | Earnings calendar with announcement times, exchange-local, estimated dates flagged | done |
| 22 | Scrolling ticker strip under the tabs — indices + watchlist, on every screen | done |
| 23 | Home as a canvas — widgets you move, resize, add and remove, remembered per browser | done |
| 24 | Earnings calendar on a list of its own, editable from the panel | done |

## Quick start

You will need **Python 3.11+** and **Node.js 20+** installed locally first.

```bash
# macOS (Homebrew)
brew install python@3.11 node
```

Then:

```bash
cd terminal
make setup        # creates backend venv + installs frontend deps
make dev          # starts backend (127.0.0.1:8000) + frontend (127.0.0.1:5173)
make test         # run backend pytest suite
```

Open <http://127.0.0.1:5173>.

The first time you visit the **Screener**, click **Load Universe** to pull current fundamentals for the bundled universes into local DuckDB (takes 1–2 min the first time; cached after).

## Stack

- **Backend**: Python 3.11+, FastAPI, yfinance, DuckDB, SQLite, APScheduler, reportlab
- **Frontend**: React 18 + TypeScript + Vite + TailwindCSS, TanStack Query, TradingView Lightweight Charts, Recharts, react-grid-layout (Home canvas)
- **Storage**: SQLite (watchlist, transactions, alerts, saved screens, research notes, market boards); DuckDB (fundamentals snapshots); a separate SQLite `data/cache.db` for the upstream-response cache

## Architecture

```
Browser (React)
   ↓  /api/*  (Vite proxy → FastAPI)
FastAPI
   ├─ yfinance (US + .NS + .BO + indices + FX + futures + crypto)
   ├─ Yahoo equity screener  (regional gainers / losers)
   ├─ Alpha Vantage  (Indian-ticker fundamentals fallback — optional)
   ├─ Yahoo / CNBC / FT / Investing.com / Moneycontrol RSS  (news)
   ├─ SQLite  (watchlist, transactions, alerts, saved screens, notes, boards,
   │           paper funds / orders / fills)
   ├─ SQLite  (data/cache.db — upstream responses, survives restarts)
   ├─ DuckDB  (fundamentals snapshots)
   ├─ Telegram + macOS osascript  (alert notifications — optional)
   └─ APScheduler  (nightly universe refresh, 30-min alert eval,
                    2-min paper fill engine)
```

## Sections

The tab strip under the command bar works like a browser's: a section owns the entire work area,
and switching tabs replaces it. There is no splitting, dragging or stacking — ten sections, one
visible at a time.

**Research** is the exception that composes rather than splits: watchlist rail, chart over
fundamentals, quote over that company's headlines, all pinned to one active symbol. Below 1280px
those three columns become a single scrolling stack.

The active symbol sits top-right on every section, because Research, Paper Trading and Dependencies
follow it while you are elsewhere. It carries the company name beside the ticker — `TSM` alone tells
you nothing, and `APPL` looks enough like `AAPL` to act on by mistake — and says `not found` when
the ticker resolves to no company at all. The name comes from the quote the symbol-scoped screens
already fetch, so it is usually a cache read.

The section you were last on and the symbol you were last looking at are remembered in
`localStorage`, so a reload puts you back. Only the active section is mounted, so tabbing away and
back resets in-screen state (which Fundamentals tab was open, an unsubmitted screener form) while
the data itself comes straight back from the query cache.

Every section is declared once in [`frontend/src/lib/screens.ts`](frontend/src/lib/screens.ts) — the
tab strip, `Alt+N` bindings and command bar all read from that array, and each one is a lazy chunk
so you only download the sections you open.

## Ticker strip

Under the tabs, on every screen: the global indices then your watchlist, scrolling. Hovering stops
it — the entries are clickable and a moving target is a bad one — and clicking opens that ticker in
Research. It asks for the same two blocks Home's board widgets do, so the two share one request —
and since the strip is on every screen, it is the thing keeping those quotes warm.

The badge says `15-MIN DELAYED`, not `LIVE`. yfinance is end-of-day or a quarter-hour behind, and a
strip pinned above screens you act on is the wrong place to round that up. Next to it is the time
the quotes were fetched, and a refresh.

Readers who set `prefers-reduced-motion` get a static, horizontally scrollable strip instead.

## Command bar

`/` or `Cmd/Ctrl+K` focuses it. It takes tickers and section names:

| Input | Result |
|-------|--------|
| `nvda` | switch the active symbol (in place on Research or Dependencies, otherwise opens Research) |
| `markets` | go to Markets — every section's aliases work (`pf`, `scr`, `deps`, `cal`, …) |
| `fa` | go to Research, which is where fundamentals live (as do `chart`, `wl`, `q`) |
| `msft chart` | open Research on MSFT |

`↑/↓` moves through the dropdown, `Enter` runs the highlighted row, `Esc` dismisses it.

## Keyboard shortcuts

- `/` or `Cmd/Ctrl+K`  — focus the command bar
- `Alt+H` — Home, `Alt+M` — Markets
- `Alt+1` … `Alt+8`  — Research, Portfolio, Screener, News, Alerts, Earnings, Dependencies, Paper Trading
- `↑/↓` / `Enter`  — navigate / select in the dropdown

Bindings match on the physical key (`KeyboardEvent.code`), not the character produced, because macOS
turns Option into a compose key — Option+1 arrives as `¡`.

## Home and Markets

**Home** (`Alt+H`) is a canvas. It opens with global indices, your watchlist, the earnings calendar,
gainers and losers, and world headlines — but where those sit and how big they are is yours to set.
Drag a panel by its title bar, resize it from the bottom-right corner, and use **Widgets** to add or
remove any of the eight the catalogue offers. Three of them (chart, quote, ticker news) follow the
active ticker. Changes save as you make them, in this browser; **Reset** restores the default
arrangement. See [Home canvas](#home-canvas) for how it is put together.

The movers widget is scoped by the indices you track — the chips in its header are editable, and the
picker only offers indices the screener has coverage for. Headlines toggle between `WORLD`, `US` and
`INDIA`.

The **Watchlist** board is the same list the Research screen's watchlist panel shows, not a second
copy: it is a block like any other, but one that reads the `watchlist` table instead of
`market_block_items`. Add `NVDA` on Home and it is there in Research, and the other way round.

Every board's `+` box takes a list, so `AAPL, MSFT, RELIANCE.NS` in one paste is one request.
Symbols already tracked are reported back rather than failing the paste.

The **Earnings Calendar** widget says when each name it follows next reports. Its list is its own —
the names you want to be at your desk for are not the names you want quoted all day — so `+` and `×`
here do not touch the watchlist. It inherits the watchlist once, the first time it runs, and diverges
from there. Names with no published date, or one past the window, sit in a strip along the bottom:
tracked, and removable, rather than silently invisible. Same panel as the Earnings screen (`Alt+6`),
in a narrower variant.

**Markets** (`Alt+M`) is nine boards on one screen: indices, forex, commodities, bonds, ETFs, crypto,
India, China and the US. All nine come from a single request — the backend unions their symbols and
makes one batched call upstream — and the header carries the as-of time plus an auto-refresh toggle
(off / 60s / 10m).

Every board is editable. `+` in a block header adds a symbol, `×` on a row removes it, and the lists
live in SQLite (`market_block_items`), so they survive restarts. Anything Yahoo quotes works:
`^KS11`, `EURJPY=X`, `GC=F`, `7203.T`, `0700.HK`, `AVAX-USD`. Clicking any row on Home or Markets
opens Research on that symbol.

Two things worth knowing about movers: they come from Yahoo's screener filtered **by region**, not by
index membership, so "S&P 500 movers" means large-cap US movers — exact constituents would need a
membership list that is not free. Each region carries its own market-cap and price floor, and rows
moving more than 100% are dropped, because the raw feed is full of microcaps pinned at their circuit
limit and cross-listings with broken percentages. If the screener starts refusing requests, the
movers section empties while the boards keep working; they are separate endpoints with separate
caches.

## Home canvas

Home is the one screen with a layout instead of a design. Everywhere else the arrangement is part of
the argument the screen is making — Research puts the chart above the fundamentals because that is
the order you read them in. A landing page has no such argument: it is whatever you want in front of
you, and that differs per person and per monitor.

Widgets are declared in one place, `lib/widgets.tsx`, the way screens are declared in
`lib/screens.ts`: id, title, the size it starts at, and the size below which its panel stops being
readable. Nothing else needs editing to add one. The panels themselves are unchanged and unaware —
every panel in the terminal is already `h-full` and scrolls internally, so a widget is just a panel
handed a box.

Three decisions worth knowing:

**The drag handle is the panel's own title bar**, not a strip added above it. A second title bar on
every widget would be a row of wasted pixels and two things that look like headers. The controls
inside those bars are excluded from dragging, or the first click on refresh would start a drag
instead. Adding and removing lives in one **Widgets** checklist rather than a `×` per panel, because
those title bars are already full and a list is the only place that answers "what else is there".

**The layout is remembered in this browser**, under `investsmart.home.canvas.v1`, alongside the
session. Like the session it is cosmetic: a browser that refuses storage gets the default
arrangement every time rather than an error. Entries naming a widget that no longer exists are
dropped on read, and geometry is clamped, so a stale file cannot produce a tile that no amount of
dragging fixes.

**Below 1024px the canvas is a stack** and the grid is not mounted at all. Twelve columns of a 900px
window are 70px each, narrower than the tickers in them. The saved arrangement is left alone while
stacked, so opening the terminal on a laptop does not overwrite what the desk monitor set up.

Board widgets fetch for themselves rather than being handed rows by the screen, which is the
opposite of what Markets does. They can each be present or absent, so there is no screen-level fetch
to hang the request on — but they all ask for the same block set, so they land on one cache entry.
The ticker strip asks for that same set from every screen, which means it is already polling it: the
boards inherit its 60-second refresh and, coming back to Home, its cached answer.

## Fundamentals — tabs

Each ticker now exposes eight tabs:

1. **Ratios** — full Bloomberg-style ratios grid with color cues for value-investing thresholds
2. **Statements** — income / balance / cash-flow over the last 5 years (yfinance)
3. **Quality** — Graham-style quality flags + EPS/Revenue/FCF sparklines
4. **Valuation** — DCF (adjustable growth / discount / terminal) + Graham number + upside %
5. **Peers** — top-N sector-mates side-by-side with median row and `(diff vs median)` deltas
6. **History** — trailing P/E over 8 years with median reference line + cheap-vs-history pct
7. **Supply** — customer/supplier links you record per ticker, with a `view as graph →` jump into Dependencies
8. **Notes** — per-ticker research journal (timestamped, tagged, searchable)

A `[pdf]` link in the header downloads a one-page PDF tear-sheet of the above for the active ticker.

## Dependencies view

`Alt+7` opens a multi-lane supply-chain graph. Each lane renders one ticker's customer/supplier
network to an adjustable depth; nodes are badged with their 1-day change, fetched through the
batched `/api/quote/batch` endpoint (max 50 tickers per call) so a wide graph stays one round-trip.
Clicking a node opens an inline card with its quote and a one-month sparkline.

Links are seeded with a small default set and are otherwise yours to curate — add them from the
**Supply** tab of any ticker's Fundamentals panel.

## Paper trading

`Alt+8` opens a simulated broker: watchlist rail, chart, order ticket, and a tab bar of
Positions / Orders / Trades / Funds / Stats. It starts with ₹10,00,000 and $100,000 — one wallet per
currency, never converted between them, overridable with `PAPER_STARTING_CASH_INR` and
`PAPER_STARTING_CASH_USD` in `.env`.

**What the data allows.** Quotes are Yahoo's, roughly 15 minutes delayed and cached for 15 more.
There is no bid, no ask, no order book, and nothing in the app knows whether a market is open. So
the screen has no depth panel — a fabricated one would be a lie on a trading screen — and every fill
records what it was priced on, shown in the Trades tab:

| Basis | Meaning |
|-------|---------|
| `last price` | a market or marketable-limit order, filled at the delayed last price |
| `5m bar` | a resting order whose level was touched by a 5-minute bar's high or low |
| `trigger` | a stop that was already through its trigger when it was placed |

**Resting orders.** Limit and stop orders that cannot execute immediately sit in the book. A pass
runs every two minutes on the scheduler, and every minute while the screen is open, pulling that
day's 5-minute bars for each symbol with an open order and filling anything whose level a bar
touched after the order was placed. Matching on bar high/low rather than the close means a price
that traded between two checks still fills. Limits fill at the limit — the bar proves the price was
available, not how far through it went — and a triggered stop-market fills at the bar close.

**Products.** `MIS` is intraday and may be sold short; `CNC` is delivery and may not. The same
symbol held in both is two separate positions, as it would be at a real broker. There is no
leverage: a short has to be funded in full, and resting buy orders reserve their cash so the same
rupee cannot fund two of them. There is no auto-square-off at the close either — `Square off all`
is a button, not a clock.

**Charges** follow the standard Indian discount-broker tariff, and the ticket shows the number
before you commit: intraday brokerage of 0.03% capped at ₹20, STT 0.025% on intraday sells and 0.1%
on both delivery legs, exchange 0.00297%, SEBI 0.0001%, stamp duty on the buy, and 18% GST on the
brokerage and regulator lines. US trades are commission-free.

**Fills flow into Portfolio.** Each fill writes a transaction tagged `PAPER`, so paper trades pick
up positions, allocation, XIRR, realized gains and the tax report for free — they are badged in the
Transactions tab and can only be removed by resetting the paper account. What gets mirrored is the
change in *long* exposure rather than the fill itself: the portfolio's FIFO aggregation is long-only,
so mirroring a short verbatim would book the proceeds as a gain and leave a phantom lot behind on the
cover. Shorts live in the paper positions view, which understands signed quantities.

## Running as a Mac app

```bash
make build        # bundle the frontend into frontend/dist/
make app          # install ~/Applications/InvestSmart.app
```

The `.app` is a thin launcher: it runs `make start` (idempotent) to bring up a single FastAPI
process on `127.0.0.1:8000` serving both the API and the built frontend, then opens your browser.
Launch it from Spotlight with `Cmd+Space` → `InvestSmart`.

```bash
make start / stop / restart / status / logs   # manage the background server
make uninstall-app                            # remove the .app
```

## Optional integrations (add to `terminal/backend/.env`)

```ini
# Indian fundamentals depth — used only when yfinance returns nulls for .NS/.BO
ALPHAVANTAGE_API_KEY=...

# Telegram bot — see https://core.telegram.org/bots#how-do-i-create-a-bot
TELEGRAM_BOT_TOKEN=...
TELEGRAM_CHAT_ID=...

# macOS-only desktop banner via osascript
DESKTOP_NOTIFICATIONS=1
```

Configured channels are auto-fired when alerts trigger. The **Alerts** view shows live channel status and a `Send Test` button.

## CSV import format (Portfolio → Transactions)

Required columns: `symbol, side, quantity, price, trade_date`
Optional: `fees, currency, notes`

```csv
symbol,side,quantity,price,trade_date,fees,currency,notes
RELIANCE.NS,BUY,10,2500,2024-01-15,5,INR,
AAPL,BUY,5,180.50,2024-03-22,1,USD,
INFY.NS,BUY,20,1450,2024-04-10,8,INR,
AAPL,SELL,2,195.00,2024-09-12,1,USD,partial trim
```

## Custom universes

Drop CSV files into `terminal/data/universes/`. Files are auto-discovered at module load time.

```csv
symbol,name
AAPL,Apple Inc.
MSFT,Microsoft Corporation
…
```

Filename (uppercase, no extension) becomes the universe name. Two starter expansions are bundled:

- `sp500_expanded.csv` — ~100 large/mid-cap US names beyond the built-in sample
- `nifty_expanded.csv` — ~100 NIFTY 50 + Next 50 + popular Indian large-mid names

## Pre-built screens

- **Graham Value** — P/E < 15, P/B < 1.5, D/E < 100
- **GARP** (Growth at Reasonable Price) — P/E < 25, ROE > 15%
- **Dividend Growth** — Yield > 2%, Payout < 70%
- **Deep Value** — P/B < 1, EV/EBITDA < 8
- **High Quality Compounders** — ROE > 20%, D/E < 75, FCF Yield > 4%

## Tests

```bash
make test
```

Covers XIRR Newton-Raphson, FIFO realized gains classification (LTCG vs STCG, US vs India), DCF + Graham, screener filter validation against allow-list injection, symbol normalization, TTL cache behavior (including survival across instances), market boards (block CRUD, pasted-list adds with partial success, the watchlist block reading the watchlist table in both directions, the earnings list inheriting the watchlist exactly once and never again, quote shaping against both yfinance frame layouts, the movers sanity filter), the paper broker (charge arithmetic for both products, buying-power and delivery-short rejections, limit and stop fills against synthetic 5-minute bars, square-off, cash round-tripping, ledger mirroring), earnings dates (which of Yahoo's three disagreeing sources wins, exchange-timezone rendering, past quarters skipped, undated names kept where they can still be removed), and notifier safety (no-config returns False, AppleScript sanitization).

## Trade-offs to know

- **Data freshness**: yfinance gives EOD or 15-min delayed. Real-time / intraday requires broker APIs (Zerodha Kite for India, Alpaca for US) — deliberately skipped because long-term value investing doesn't need them.
- **Indian small-cap fundamentals**: yfinance is patchy below mid-cap. Alpha Vantage fallback fills sector/ratios/EPS for `.NS/.BO`; free tier = 25 calls/day, cached 24h. For Tijori/Trendlyne-grade depth, add a paid API later.
- **Free API limits**: yfinance is unofficial (it can break with Yahoo changes). All upstream calls are wrapped in caching (15-min quotes, 6h charts, 24h statements / Alpha Vantage / earnings, 60s market boards, 5-min movers), now persisted in `data/cache.db` so a restart no longer re-burns the Alpha Vantage daily quota.
- **Cold Markets screen**: about 90 symbols in one batched call, so 3–8 seconds on the first paint, then instant for the next minute from the server cache.
- **Earnings dates are often projections**: Yahoo publishes a date for the next quarter long before the company confirms one, and marks it `isEarningsDateEstimate`. Rows carry that through as an `est` tag — treat a tagged date as "roughly this week", not a diary entry. Three upstream calls per ticker, run four at a time and cached 6h, so a cold calendar for a dozen names takes a few seconds.
- **Single-user, local-only**: backend binds to `127.0.0.1` only — never expose this to the internet. No auth.
- **Mixed-currency totals**: portfolio totals are kept per-currency. We don't auto-FX-convert because that quietly hides risk. The paper broker funds each currency separately for the same reason.
- **Paper fills are approximations**: on 15-minute-delayed quotes and 5-minute bars, a market order fills at a price that has already moved and a resting order fills at the level rather than at what actually traded there. Good enough to practise sizing, products and charges; not a backtester.
- **Telegram + desktop**: optional. Telegram works on any OS; the desktop banner is macOS-only (osascript with sanitized inputs, no shell invocation).

## Repo layout

```
terminal/
├── backend/
│   ├── app/
│   │   ├── main.py              FastAPI entry + CORS + lifespan + scheduler
│   │   ├── config.py            Pydantic settings from .env
│   │   ├── routes/              quotes, watchlist, fundamentals, portfolio,
│   │   │                        screener, alerts, news, notes, earnings,
│   │   │                        notifications, supply_chain, markets, paper
│   │   ├── services/            yfinance, news, analytics, portfolio,
│   │   │                        screener, alerts, peers, historical_pe,
│   │   │                        notes, earnings, alphavantage, notifier,
│   │   │                        tearsheet, performance, supply_chain,
│   │   │                        markets (boards + regional movers),
│   │   │                        paper (simulated broker + fill engine)
│   │   ├── db/                  sqlite + duckdb schemas
│   │   ├── utils/               SQLite-backed TTL cache, symbol normalisation
│   │   └── scheduler.py         nightly universe, 30min alerts, 2min fills
│   ├── tests/                   pytest: symbols, xirr, dcf, realized-gains,
│   │                            screener-filters, cache, notifier, markets,
│   │                            paper
│   ├── requirements.txt
│   ├── pytest.ini
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── layout/              Terminal (header, tab strip, ticker strip,
│   │   │                        active section)
│   │   ├── screens/             one per tab — Research composes five panels,
│   │   │                        the rest are thin adapters over one
│   │   ├── components/          CommandBar, TickerTape, ActiveSymbol,
│   │   │                        AddSymbols
│   │   ├── panels/              Home (widget canvas), Markets, MarketTable
│   │   │                        (shared board), BoardBlock, Movers,
│   │   │                        MarketNews,
│   │   │                        Watchlist, Chart, QuotePanel, Fundamentals
│   │   │                        (Ratios|Statements|Quality|Valuation|Peers|
│   │   │                         History|Supply|Notes), Portfolio (Overview|
│   │   │                         Performance|Transactions|Allocation|Tax),
│   │   │                         Screener, News + NewsList, Alerts (with
│   │   │                         notifier status), Earnings, Dependencies,
│   │   │                         PaperTrading (ticket + Positions|Orders|
│   │   │                         Trades|Funds|Stats)
│   │   ├── lib/api.ts           Original typed API client
│   │   ├── lib/api-ext.ts       Extension types + endpoints (peers, history,
│   │   │                        notes, earnings, notifications, tearsheet,
│   │   │                        markets, paper)
│   │   ├── lib/queries.ts       TanStack Query hooks — the only place panels
│   │   │                        fetch from (CI rejects raw fetch elsewhere)
│   │   ├── lib/screens.ts       Section registry (tabs, shortcuts, aliases)
│   │   ├── lib/widgets.tsx      Home widget catalogue + default canvas
│   │   ├── lib/dashboard.ts     Canvas layout, read/written per browser
│   │   ├── lib/commands.ts      Command-bar grammar
│   │   ├── lib/terminal-context.tsx  Active section + symbol, remembered
│   │   ├── lib/format.ts
│   │   └── hooks/               useDebounce, useElementSize, useMediaQuery
│   └── package.json
├── data/
│   ├── universes/               CSV-loadable screener universes (auto-discovered)
│   ├── sample_transactions.csv
│   ├── terminal.db              SQLite (gitignored)
│   ├── cache.db                 SQLite upstream cache (gitignored)
│   └── analytics.duckdb         DuckDB (gitignored)
├── scripts/
│   ├── check-data-layer.sh      CI guard: no fetch() outside src/lib/
│   └── install-mac-app.sh       Builds ~/Applications/InvestSmart.app
└── Makefile                     setup, dev, build, start/stop, app, test, clean
```

## Future ideas

- Backtester (`vectorbt` / `backtrader`) once you explore rules-based strategies
- Currency-translated consolidated totals (with an FX-source-choice setting)
- Watchlist groups / tags
- Insider-trading + 13F overlays for US names
