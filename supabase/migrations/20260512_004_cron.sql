-- ============================================================
-- 2 Kings Inventory Management — pg_cron Automation Jobs
-- Migration: 20260512_004_cron.sql
--
-- PREREQUISITES:
--   1. Supabase Dashboard → Database → Extensions → enable pg_cron
--   2. Supabase Dashboard → Database → Extensions → enable pg_net
-- ============================================================

-- JOB 1: 25-day stale capital WARNING (8:00 AM UTC daily)
SELECT cron.schedule(
  'stale-capital-warning',
  '0 8 * * *',
  $$
    INSERT INTO stale_capital_log (card_id, event_type, age_days)
    SELECT
      id,
      'warning_25d',
      EXTRACT(DAY FROM now() - ingested_at)::INTEGER
    FROM cards
    WHERE
      status = 'in_inventory'
      AND ingested_at <= now() - INTERVAL '25 days'
      AND id NOT IN (
        SELECT card_id FROM stale_capital_log
        WHERE event_type = 'warning_25d'
          AND triggered_at > now() - INTERVAL '1 day'
      );
  $$
);

-- JOB 2: 30-day AUTO-LIST on eBay (8:05 AM UTC daily)
-- URL and key are hardcoded — Supabase does not allow ALTER DATABASE in the SQL editor.
SELECT cron.schedule(
  'stale-capital-auto-list',
  '5 8 * * *',
  $$
    SELECT net.http_post(
      url     := 'https://hdejbdrniwmtlxlnowgy.supabase.co/functions/v1/create-ebay-listing',
      headers := jsonb_build_object(
        'Content-Type',  'application/json',
        'Authorization', 'Bearer <YOUR_SUPABASE_SERVICE_ROLE_KEY>'
      ),
      body    := jsonb_build_object('card_id', id::TEXT)::TEXT
    )
    FROM cards
    WHERE
      status = 'in_inventory'
      AND ingested_at <= now() - INTERVAL '30 days';
  $$
);

-- JOB 3: Hourly eBay comp cache cleanup
-- Removes expired comp cache entries older than 7 days.
SELECT cron.schedule(
  'ebay-comp-cleanup',
  '0 * * * *',
  $$
    DELETE FROM ebay_comps
    WHERE expires_at < now() - INTERVAL '7 days';
  $$
);
