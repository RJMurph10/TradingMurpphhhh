# Research bench

Plain Python that answers one question honestly: **would this way of picking
stocks have made money, after costs, on data it had never seen?** It also
produces the weekly ranked list.

Nothing here places orders. Nothing here uses Claude to make a number.

## What it does

| Step | Command | What happens |
| --- | --- | --- |
| Fetch | `python -m bench fetch` | Alpaca stock list (including delisted names) and daily prices since 2016, the published momentum factor from the Kenneth French Data Library, and quarterly revenue and profit from SEC EDGAR |
| Validate | `python -m bench validate` | Builds momentum from our own prices and checks it moves with the published factor (pass mark: 0.6 correlation) |
| Backtest | `python -m bench backtest` | Tests six scoring recipes, then a walk-forward strategy that only ever picks a recipe using the past |
| Rank | `python -m bench rank` | Today's top 25 stocks under the current recipe, with the reasons for each |
| All | `python -m bench all` | Validate, backtest and rank |

## The honesty rules, in code

- Scores use prices up to the close of the scoring day; trades fill at the **next day's open**.
- Company numbers count only **60 days after the quarter ends** (when they are surely public).
- Every trade pays a cost: 0.05% to 0.30% each way depending on how heavily the stock trades.
- Delisted stocks are kept. One that stops trading while held exits at its last price.
- The **last 18 months are held back**. Nothing is tuned on them; `--final` shows them, once per phase.
- Six recipes are tried, and the report discounts the best result for that (the deflated Sharpe ratio).
- Tests (`pytest`) check that changing future prices never changes a past score.

## Where it runs

On GitHub Actions (`.github/workflows/research.yml`): on every push to a `claude/` branch, by
hand from the Actions tab, and every Sunday evening. Reports are attached to each run as
`bench-reports`. It needs three repository secrets (Settings > Secrets and variables > Actions):

- `ALPACA_API_KEY_ID`, `ALPACA_API_SECRET_KEY`: the same free Alpaca keys the app uses
- `SEC_USER_AGENT`: your name and an email address, which SEC requires on every request (optional; without it the growth and profit factors are skipped)

## Known limits

- History starts in 2016 (Alpaca free plan), so the test covers one long bull market, the 2020 crash and 2022.
  `quantconnect/momentum_12_1.py` runs the same momentum idea from 2000 on QuantConnect's free tier as a cross-check.
- Delisted stocks' final returns are approximated by their last price; real delisting losses can be worse.
- SEC company numbers are matched to today's tickers, so delisted companies lack growth and profit scores.
