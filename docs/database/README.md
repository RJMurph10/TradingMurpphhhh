# Database changes

Lovable owns this project's database, so schema changes are written here as SQL and applied by
pasting a prompt into Lovable chat. Each file is applied once, in order.

| File | Stage | What it adds |
| --- | --- | --- |
| `0001_market_data.sql` | 1 | Stored prices, companies, the screening universe, financials, earnings, splits/dividends, job runs and data-quality issues |

## Applying 0001 (Stage 1)

Paste this into Lovable chat, then paste the whole contents of `0001_market_data.sql` after it:

> Please run this SQL as a new database migration exactly as written, without changing it. Then
> regenerate the Supabase types. Then add a scheduled job (cron) that sends a POST request to
> `/api/jobs/market-data` on the published site every 15 minutes, using the project's cron secret
> for authorization. Don't change any other files.

After it's applied:

1. Publish the site (Publish → Update) so the new job endpoint is live.
2. Open `/data-health` on the site. Within about an hour it should show the universe being built and
   prices filling in. The first fill backfills five years for roughly 550 tickers, 200 per run, so it
   takes three or four runs; after that each run only adds the newest day.

## Notes

- The cron job runs every 15 minutes but only does work when something is behind, so most runs finish
  in a second.
- The universe (the 500 most traded US stocks by average daily dollar volume, price at least $5) is
  built automatically on the first run and rebuilt once a month.
- Funds, warrants and preferred shares are left out of the universe by name, because Alpaca doesn't
  label them. A Massive adapter can use the provider's own security type instead.
