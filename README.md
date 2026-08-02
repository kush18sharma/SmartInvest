# InvestSmart

A local, web-based investment terminal for **US equities + ETFs** and **Indian NSE/BSE stocks**, optimised for **long-term value/fundamentals investing**. All free data sources, runs entirely on your laptop.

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
| 16 | SQLite-backed cache, TanStack Query data layer, screen registry, dockable workspace, command bar | done |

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
- **Frontend**: React 18 + TypeScript + Vite + TailwindCSS, TanStack Query, dockview, TradingView Lightweight Charts, Recharts
- **Storage**: SQLite (watchlist, transactions, alerts, saved screens, research notes, workspace layout); DuckDB (fundamentals snapshots); a separate SQLite `data/cache.db` for the upstream-response cache

## Architecture

```
Browser (React)
   ↓  /api/*  (Vite proxy → FastAPI)
FastAPI
   ├─ yfinance (US + .NS + .BO + crypto)
   ├─ Alpha Vantage  (Indian-ticker fundamentals fallback — optional)
   ├─ Yahoo / Moneycontrol RSS  (news)
   ├─ SQLite  (watchlist, transactions, alerts, saved screens, notes, layout)
   ├─ SQLite  (data/cache.db — upstream responses, survives restarts)
   ├─ DuckDB  (fundamentals snapshots)
   ├─ Telegram + macOS osascript  (alert notifications — optional)
   └─ APScheduler  (nightly universe refresh + 30-min alert eval)
```

## Workspace

Screens live in a dockable workspace rather than a fixed grid. Drag a tab to split a group, stack
it beside another screen, or pull it into its own column. The arrangement is saved to SQLite through
`/api/layout` and restored on the next launch; **Reset** in the top-right restores the default
(watchlist rail, chart over fundamentals, quote over symbol news). A saved layout naming a screen
that no longer exists is discarded rather than half-applied, so renaming a screen cannot wedge the UI.

Because docked panels stay mounted, the Fundamentals and Portfolio tab selections survive switching
between screens.

Every screen is declared once in [`frontend/src/lib/screens.ts`](frontend/src/lib/screens.ts) — the
nav bar, `Alt+N` bindings, command bar and dock all read from that array, and each screen is a lazy
chunk so you only download the ones you open.

## Command bar

`/` or `Cmd/Ctrl+K` focuses it. It takes tickers and commands:

| Input | Result |
|-------|--------|
| `nvda` | switch the active symbol (retargets the focused screen, or opens Chart) |
| `fa` | focus Fundamentals — every screen's aliases work (`pf`, `scr`, `wl`, `q`, `deps`, …) |
| `news add` | open News beside the focused panel instead of replacing it |
| `msft chart` | open Chart on MSFT |
| `earnings below` | dock Earnings under the focused panel |

Placement verbs are `add`/`split`/`right`, `left`, `above`/`up`, `below`/`down` and `tab`/`here`.
`↑/↓` moves through the dropdown, `Enter` runs the highlighted row, `Esc` dismisses it.

## Keyboard shortcuts

- `/` or `Cmd/Ctrl+K`  — focus the command bar
- `Alt+1` … `Alt+9`, `Alt+0`  — Chart, Portfolio, Screener, News, Alerts, Earnings, Dependencies, Fundamentals, Watchlist, Quote
- `↑/↓` / `Enter`  — navigate / select in the dropdown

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

Covers XIRR Newton-Raphson, FIFO realized gains classification (LTCG vs STCG, US vs India), DCF + Graham, screener filter validation against allow-list injection, symbol normalization, TTL cache behavior (including survival across instances), layout persistence, and notifier safety (no-config returns False, AppleScript sanitization).

## Trade-offs to know

- **Data freshness**: yfinance gives EOD or 15-min delayed. Real-time / intraday requires broker APIs (Zerodha Kite for India, Alpaca for US) — deliberately skipped because long-term value investing doesn't need them.
- **Indian small-cap fundamentals**: yfinance is patchy below mid-cap. Alpha Vantage fallback fills sector/ratios/EPS for `.NS/.BO`; free tier = 25 calls/day, cached 24h. For Tijori/Trendlyne-grade depth, add a paid API later.
- **Free API limits**: yfinance is unofficial (it can break with Yahoo changes). All upstream calls are wrapped in caching (15-min quotes, 6h charts, 24h statements / Alpha Vantage / earnings), now persisted in `data/cache.db` so a restart no longer re-burns the Alpha Vantage daily quota.
- **Single-user, local-only**: backend binds to `127.0.0.1` only — never expose this to the internet. No auth.
- **Mixed-currency totals**: portfolio totals are kept per-currency. We don't auto-FX-convert because that quietly hides risk.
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
│   │   │                        notifications, supply_chain, layout
│   │   ├── services/            yfinance, news, analytics, portfolio,
│   │   │                        screener, alerts, peers, historical_pe,
│   │   │                        notes, earnings, alphavantage, notifier,
│   │   │                        tearsheet, performance, supply_chain, layout
│   │   ├── db/                  sqlite + duckdb schemas
│   │   ├── utils/               SQLite-backed TTL cache, symbol normalisation
│   │   └── scheduler.py         nightly universe + 30min alerts
│   ├── tests/                   pytest: symbols, xirr, dcf, realized-gains,
│   │                            screener-filters, cache, notifier
│   ├── requirements.txt
│   ├── pytest.ini
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── layout/              Terminal (chrome + nav), Dock (dockview host)
│   │   ├── screens/             one thin adapter per registered screen
│   │   ├── components/          CommandBar
│   │   ├── panels/              Watchlist, Chart, QuotePanel, Fundamentals
│   │   │                        (Ratios|Statements|Quality|Valuation|Peers|
│   │   │                         History|Supply|Notes), Portfolio (Overview|
│   │   │                         Performance|Transactions|Allocation|Tax),
│   │   │                         Screener, News, Alerts (with notifier status),
│   │   │                         Earnings, Dependencies
│   │   ├── lib/api.ts           Original typed API client
│   │   ├── lib/api-ext.ts       Extension types + endpoints (peers, history,
│   │   │                        notes, earnings, notifications, tearsheet,
│   │   │                        layout)
│   │   ├── lib/queries.ts       TanStack Query hooks — the only place panels
│   │   │                        fetch from (CI rejects raw fetch elsewhere)
│   │   ├── lib/screens.ts       Screen registry (nav, shortcuts, dock, aliases)
│   │   ├── lib/commands.ts      Command-bar grammar
│   │   ├── lib/terminal-context.tsx  Active symbol + dock navigation
│   │   ├── lib/dock-layout.ts   Default layout + restore guard
│   │   ├── lib/format.ts
│   │   └── hooks/               useDebounce, useElementSize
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

- Multiple named workspaces (the layout table is already keyed by name)
- Backtester (`vectorbt` / `backtrader`) once you explore rules-based strategies
- Currency-translated consolidated totals (with an FX-source-choice setting)
- Watchlist groups / tags
- Insider-trading + 13F overlays for US names
