# Vibe Options Strategist

A GitHub-ready workspace for screening Indian index options and managing paper positions. Start with **Market scanner**, choose an index, and read the strategy or **Wait** on its card. Open **View trade plan** for the exact hypothetical legs, net premium, Greeks, stress scenarios and expiry payoff.

## Recover a GitHub history batch

[Nifty history runs](https://github.com/sridharstreaks/vibe-options-strategiest/actions/workflows/backfill-2021-2026.yml) collect Nifty spot, India VIX and nearest weekly calls and puts at ATM and three strikes on each side. Jobs run in date order. Each batch is encrypted with a new AES-256-GCM key wrapped using RSA-OAEP SHA-256. Only ciphertext goes to workflow artifacts. Artifacts are temporary and expire after 30 days. Save them before expiry and follow the data provider's licence.

1. Download the artifact ZIP and extract history.vibe into a separate folder per batch. Keep the original ZIP with its unique name.
2. On a private computer with Node.js 24, put your Vibe-Dhan-Recovery.pem beside Open-Dhan-Archive.cmd in an extracted project copy. Keep this key offline and out of Git. Losing it prevents recovery.
3. Drag the extracted history.vibe onto Open-Dhan-Archive.cmd or run `node scripts/vault.mjs open history.vibe batch.zip Vibe-Dhan-Recovery.pem`. Inspect private/backfill/coverage.csv inside the decrypted ZIP. Keep each batch separate.
4. Filter non-session observations, verify special sessions and reconcile missing dates, IV and strikes before backtesting. Empty weekend requests can appear as gaps. A successful job does not guarantee complete data. Use [Nifty history](https://github.com/sridharstreaks/vibe-options-strategiest/actions/workflows/history.yml) to retry a date range up to 100 days, start inclusive and end exclusive. For an expired token, replace the GitHub secret then rerun failed jobs in the original run.

## Verify GitHub access

Run [Check Dhan access](https://github.com/sridharstreaks/vibe-options-strategiest/actions/workflows/dhan-check.yml) on main after changing the DHAN_CLIENT_ID or DHAN_ACCESS_TOKEN repository secrets. This reads a short historical sample and a chain snapshot, prints status and counts, and removes downloaded data. No raw data is published. It does not renew tokens. The local downloader uses its own .env file.

## Save historical data privately

**Windows** · Download [the main branch ZIP](https://github.com/sridharstreaks/vibe-options-strategiest/archive/refs/heads/main.zip), extract it to a private folder outside cloud sync, install [Node.js 24 LTS](https://nodejs.org/) and double-click **Dhan-Archive.cmd**. No npm install, hosted server or AI subscription is needed. Enter the client ID and access token in the local .env file, save and close it. Never paste credentials into the website, GitHub or chat. Delete the token from .env after use. A Dhan token can carry trading privileges. The downloader calls only market data routes.

Check the Data API plan and its storage and retention conditions with Dhan first. Access for a month does not establish permission to retain or redistribute data. Use the archive only as permitted. The private/ directory and .env are excluded from Git and from the Pages deployment.

| Menu | Command | What happens |
|---|---|---|
| 1 | npm run archive -- probe | Check two recent completed weekdays for Nifty, India VIX if resolved, and expired ATM calls and puts |
| 2 | npm run archive -- chain | Save one nearest-expiry chain with any available bid, ask and Greeks. Run during market hours. Receipt time cannot prove quote freshness |
| 3 | npm run archive -- core | Request 1,824 calendar days of one-minute spot, VIX and rolling weekly calls and puts at ATM and up to three strikes either side |
| 4 | npm run archive -- wide | Extend the same archive to ten strikes either side where supported |
| 5 | Edit .env | Replace expired credentials locally and rerun the same selection |
| 6 | Exit | Close the menu |

Start with 1 and review **private/dhan/probe/coverage.csv**. Check all four rows, dates, invalid prices and missing IV before scaling up. If VIX is absent from the master it will be skipped with a warning. Actual coverage depends on Dhan. Check available disk space and API limits. Core plans up to 12,900 requests, wide up to 38,436 including core, spaced at least 0.6 seconds apart. The local batch stops after 4,000 uncached chunks. Resume after checking your quota. Other example commands include `npm run archive -- probe BANKNIFTY MONTH` and `npm run archive -- core NIFTY MONTH`. Probe each series first. No schedule is installed.

**Resume and audit.** The first bulk run fixes the exclusive end date in private/dhan/end.txt to today's IST date so a retry reuses the same windows (28 days for indices and at most two inclusive dates for rolling options). Save a separate copy of the whole private directory before changing dates. Completed chunks contain the request parameters, receipt time and raw response in compressed JSON. No authentication headers are recorded. The latest run rewrites private/dhan/history/coverage.csv. Preserve that report separately per run. Review gaps and flagged observations before use. Rows counted do not prove session completeness. Validate against the trading calendar and deduplicate by timestamp at boundaries. Empty windows are retried on the next run. The archive is separate from scanner JSON imports.

**Backtest limitations.** Rolling ATM changes strike as spot changes. Reconstruct fixed positions by actual strike, option type and verified historical expiry and lot size. Stop tracking when the required contract cannot be identified. Never join ATM prices across strikes as a position. Historical IV is not a complete Greek history. Model estimates require an expiry calendar, rates and consistent IV units. Historical bid/ask depth, executable fills and actual slippage are not supplied by these rolling bars. The archive cannot supply tomorrow's quotes. The downloader has been tested with fixtures. Verify the probe against your account before relying on it.

## Try it in a minute

Open `public/index.html` in a modern browser, or install Node.js 24 and run `npm start` in this directory. Open [the local dashboard](http://127.0.0.1:8787/). The application uses the Node standard library and requires no package installation.

The first screen always uses **Simulation**. All demo spots, expiries, sizes and quotes are illustrative. Select Nifty 50, then switch **Scenario** from Bullish to Bearish or Conflicting signals. Mark **Events** as Major event to see an entry blocked. **Risk settings** applies to the new-trade scanner. Position sizing, fees and loss limits in the adjustment workspace can be edited independently.

## Free browser workflow

[Open Vibe Options](https://sridharstreaks.github.io/vibe-options-strategiest/) once Pages is enabled. You can also open the downloaded public/index.html offline.

1. Select an index and **Manual check**. Copy closed-candle readings from your own charts. For the bullish stack use close > EMA20 > EMA50 with rising EMA20. Reverse for bearish. Use near-ATM IV for your chosen expiry and 20-day annualised historical volatility in percent. Never substitute India VIX for RV.
2. This simplified screen relies on your trend classification. It does not apply the automated slope threshold or verify event data, prices, liquidity, size, expiry or exposure. It only identifies a family for research. Closing it leaves the scanner's simulation or replay unchanged. Never use simulated strikes for a real position.
3. In **Position builder** replace all sample legs and prices. Enter actual fills, units, expiry, remaining days, IV and marks. Update these and the underlying spot after a move. Use **Adjustment lab** to compare the downside and cost of alternatives with holding and exiting. Check executable quotes separately. No background alerts or paid services are required for manual analysis.
4. Keep positions and tokens out of this public repository. No strategy rule has been validated for profitability.

## Publish with GitHub Pages

In [Pages settings](https://github.com/sridharstreaks/vibe-options-strategiest/settings/pages) select **GitHub Actions**, then [run the deployment](https://github.com/sridharstreaks/vibe-options-strategiest/actions/workflows/pages.yml) on main. The workflow tests the project and publishes only public/. No secrets are required.

## Use current market data

GitHub Pages serves static assets. The same dashboard can run privately on your computer with the included read-only Node server.

1. Copy `.env.example` to `.env` in the project root. On Windows, use `Copy-Item .env.example .env`. Fill in `DHAN_CLIENT_ID` and `DHAN_ACCESS_TOKEN` locally. Keep this file out of version control. Use an active Dhan data entitlement. Restart after renewing a token.
2. Run `npm start` and open [the local app](http://127.0.0.1:8787/). The server binds to 127.0.0.1. This single-user tool assumes a trusted local machine. Keep it on loopback.
3. Select the index, then **Simulation · Data source → Fetch**. The adapter requests the broker's listed expiries, defaults to the nearest with more than 12 hours left when possible, and fetches the selected expiry's chain, contract sizes, 15-minute, hourly and daily candles, and India VIX when available. Change the expiry to compare a different contract. Use **Every 30s** to refresh the selected index while the scanner is visible.
4. Check scheduled events manually for the selected expiry. Choose **Reviewed · clear** only after that check. A major event blocks new entries. Select other index cards to fetch them individually. Each symbol has its own market reading, event review, lot size and expiry. The feed depends on the contracts Dhan makes available for the account.
5. To inspect a frozen snapshot on GitHub Pages, choose **Export snapshot** locally and **Import JSON** on the hosted dashboard. Keep licensed data private. Imported snapshots are always replay data. They cannot produce a live label. A new import replaces the current replay set. For a six-index replay, import a JSON array with one snapshot per symbol.

**Live checks.** Receipts older than 45 seconds, missing contract verification, incomplete candle history, stale intraday bars, a market outside regular weekday hours, an expiry within 12 hours or beyond 90 days, and an unchecked event calendar block live entries. The screen requires a completed hourly candle from the current session, so it normally waits during the first hour. The broker receipt time cannot verify every exchange quote. Check special sessions and holidays independently. An API failure clears the selected live result. Broker credentials and real fills were unavailable during development. The automated tests use mock broker responses.

[Option chain and expiry list](https://dhanhq.co/docs/DhanHQ-py/api/_option_chain/) · [DhanHQ documentation](https://docs.dhanhq.co/)

## How the screen matches a strategy

The 1-hour signal uses EMA 20/50 and EMA slope, Supertrend (10, 3), ADX (14) and RSI (14). Directional conditions require hourly ADX of at least 22, hourly RSI at least 53 for bullish or at most 47 for bearish, matching Supertrend direction and a closed 15-minute RSI on the same side of 50. For a range, hourly ADX must be below 18 and 15-minute ADX below 22, with RSI in 40–60 and 35–65 respectively. A conflict returns Wait. The chart switch changes the display only.

| Confirmed market | IV divided by realised volatility | Structure screened |
| --- | --- | --- |
| Bullish / bearish | Below 0.85 | Long call / long put |
| Bullish / bearish | 0.85 to below 1.15 | Bull call / bear put debit spread |
| Bullish / bearish | At least 1.15 and events clear | Bull put / bear call credit spread |
| Range | At least 1.15 and events clear | Iron condor |
| Conflict, blocked inputs or no qualifying legs | Any | Wait |

The volatility ratio uses valid option IV within 0.5% of spot and annualised standard deviation of 20 daily log returns. The lookback and expiry horizons differ. The ratio and thresholds are research assumptions. A straddle appears for comparison only. A high IV reading alone cannot establish a profitable premium sale.

The scanner considers ATM singles, vertical spreads two, four and six strike intervals wide, a condor around a one-standard-deviation move and an ATM straddle. Each leg needs positive volume, adequate open interest, two-sided depth for the selected lots and a spread within the chosen limit. It prices purchases at ask plus slippage and sales at bid less slippage. Maximum loss includes entry allowances. It chooses the smallest maximum loss within the matching family, breaking ties by stress P&L. This can favour narrow spreads. The rule does not estimate probability of profit or establish that a trade beats cash.

Greeks use supplied data with Black–Scholes fallback at strike IV. Stress tests reprice at spot moves of at least ±2% with volatility up five points, plus a flat market with volatility down five points. The model assumes 6% annual interest and zero dividends. Before expiry it anchors to midpoints and subtracts estimated exit costs. Expiry uses intrinsic values. Real fees, taxes, margin, slippage and settlement can differ. Validate the rules on historical bid/ask chains and forward paper trades before relying on performance.

## From an idea to an adjustment

- **View trade plan → Open paper position** copies hypothetical fills, strikes, expiry and entry costs to Position overview after confirmation. Save existing work first.
- **Adjustment lab** compares holding, closing, rolling, reducing and adding protection. **Opening playbook** supports equal-quantity same-expiry bull call spreads. Expand **Position data and decision rules** to select a compatible builder spread. The initial practice example is a fixed simulation.
- **Position defense** can import matching positions on the local Dhan server. Reconcile realised P&L and verify the expiry and contract size. **Stress tests** explores spot, IV and time changes.
- **Save analysis** records evidence in **Decision journal**. Settings & data provides workspace export and restore. Browser storage is specific to the site and browser. Use a private backup to move your prior workspace to the GitHub or local address.
- Optional AI review in Position defense needs local `OPENAI_API_KEY` and `OPENAI_MODEL`. Clicking the review button sends the displayed evidence packet to the model provider. Strategy matching and payoff calculations run without AI. The app has no order placement or unattended monitoring.

## Snapshot fields and verification

Use **Data source → Get example JSON** as the template. The supported keys are NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY, NIFTYNXT50 and SENSEX. Each object contains `symbol`, `expiry` (YYYY-MM-DD), `spot`, `lotSize`, `chainReceivedAt` (Unix milliseconds), optional `vix`, `candles` (1-hour), `fastCandles` (15-minute), `daily` and `chain`. Candle objects use start time in milliseconds and numeric open, high, low and close in chronological order. Supply at least 60 completed candles on each intraday timeframe and 21 completed daily closes. Chain rows use type CE/PE, strike, bid, ask, bidQty, askQty, oi, volume, iv in percent and optional delta, gamma, theta and vega.

Run `npm run check` and `npm test` from the root. Rules live in `public/market.js`, strategy generation in `public/intelligence.js`, expiry math in `public/engine.js`, the dashboard in `public/scanner.js` and Dhan adaptation in `server/desk.mjs`. The project has no external runtime dependencies.
