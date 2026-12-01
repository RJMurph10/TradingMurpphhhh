-- TradingMurpphhhh · Stage 1 · stored market data
-- Paste into Lovable (see docs/database/README.md). Lovable owns the database, so this file is
-- documentation for Lovable to apply; it is not run automatically from the repo.
--
-- Who can do what:
--   * Anyone (signed in or not) may READ market data, since the site shows it publicly already.
--   * Only the server (service role) may WRITE it. Browsers can never change prices.

-- Companies and funds the platform knows about.
CREATE TABLE public.securities (
  ticker text PRIMARY KEY CHECK (ticker ~ '^[A-Z][A-Z.]{0,9}$'),
  name text NOT NULL,
  exchange text,
  asset_class text NOT NULL DEFAULT 'us_equity',
  sector text,
  industry text,
  market_cap numeric CHECK (market_cap IS NULL OR market_cap >= 0),
  active boolean NOT NULL DEFAULT true,
  source text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Which stocks were in the screening universe on each rebuild date (kept for every date, so backtests
-- can use the universe as it was then, not as it is today).
CREATE TABLE public.universe_members (
  as_of date NOT NULL,
  ticker text NOT NULL REFERENCES public.securities(ticker),
  rank integer NOT NULL CHECK (rank > 0),
  avg_dollar_volume numeric NOT NULL CHECK (avg_dollar_volume >= 0),
  last_close numeric NOT NULL CHECK (last_close > 0),
  PRIMARY KEY (as_of, ticker)
);

-- One row per stock per trading day. Prices are split- and dividend-adjusted as delivered by the source.
CREATE TABLE public.daily_bars (
  ticker text NOT NULL REFERENCES public.securities(ticker),
  date date NOT NULL,
  open numeric NOT NULL CHECK (open > 0),
  high numeric NOT NULL CHECK (high > 0),
  low numeric NOT NULL CHECK (low > 0),
  close numeric NOT NULL CHECK (close > 0),
  volume numeric NOT NULL CHECK (volume >= 0),
  source text NOT NULL,
  ingested_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ticker, date),
  CHECK (high >= low)
);
CREATE INDEX daily_bars_date_idx ON public.daily_bars (date);

-- Quarterly and annual financial statements. filed_at is when the numbers became public, so a
-- backtest never uses a figure before investors could have seen it.
CREATE TABLE public.financials (
  ticker text NOT NULL REFERENCES public.securities(ticker),
  period_end date NOT NULL,
  fiscal_period text NOT NULL CHECK (fiscal_period IN ('Q1','Q2','Q3','Q4','FY')),
  fiscal_year integer NOT NULL,
  filed_at date,
  revenue numeric,
  gross_profit numeric,
  operating_income numeric,
  net_income numeric,
  eps_diluted numeric,
  operating_cash_flow numeric,
  capital_expenditure numeric,
  total_debt numeric,
  cash numeric,
  total_equity numeric,
  shares_outstanding numeric,
  source text NOT NULL,
  ingested_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ticker, period_end, fiscal_period)
);

-- Earnings reports. Estimates stay empty unless a licensed source provides them.
CREATE TABLE public.earnings_reports (
  ticker text NOT NULL REFERENCES public.securities(ticker),
  report_date date NOT NULL,
  period_end date,
  eps_actual numeric,
  eps_estimate numeric,
  revenue_actual numeric,
  revenue_estimate numeric,
  source text NOT NULL,
  ingested_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ticker, report_date)
);

-- Splits and dividends.
CREATE TABLE public.corporate_actions (
  ticker text NOT NULL REFERENCES public.securities(ticker),
  ex_date date NOT NULL,
  action text NOT NULL CHECK (action IN ('split','dividend')),
  ratio numeric,
  amount numeric,
  source text NOT NULL,
  ingested_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ticker, ex_date, action)
);

-- Every data job run: when, what, how it went.
CREATE TABLE public.data_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','ok','partial','failed')),
  rows_written integer NOT NULL DEFAULT 0,
  message text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX data_runs_started_idx ON public.data_runs (job, started_at DESC);

-- Problems found by the data-quality checks (missing days, impossible prices, unexplained jumps).
CREATE TABLE public.data_quality_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid REFERENCES public.data_runs(id) ON DELETE SET NULL,
  ticker text NOT NULL,
  date date,
  kind text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('warning','error')),
  detail text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX data_quality_issues_ticker_idx ON public.data_quality_issues (ticker, created_at DESC);

-- Latest stored bar per stock, for the data-health page and the refresh job.
CREATE VIEW public.latest_bars WITH (security_invoker = true) AS
  SELECT ticker, max(date) AS last_date, count(*) AS bar_count
  FROM public.daily_bars GROUP BY ticker;

-- Permissions: read for everyone, write for the server only.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['securities','universe_members','daily_bars','financials','earnings_reports',
                           'corporate_actions','data_runs','data_quality_issues']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT ON public.%I TO anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO anon, authenticated USING (true)', t || '_read', t);
  END LOOP;
END $$;
GRANT SELECT ON public.latest_bars TO anon, authenticated, service_role;
