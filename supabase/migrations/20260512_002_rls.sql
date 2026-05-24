-- ============================================================
-- 2 Kings Inventory Management — Row Level Security
-- Migration: 20260512_002_rls.sql
--
-- Single-owner pattern: all authenticated requests = owner.
-- Edge Functions and pg_cron use service_role (bypasses RLS).
-- ============================================================

ALTER TABLE cards              ENABLE ROW LEVEL SECURITY;
ALTER TABLE auctions           ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_lots       ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_bids       ENABLE ROW LEVEL SECURITY;
ALTER TABLE ebay_comps         ENABLE ROW LEVEL SECURITY;
ALTER TABLE ebay_listings      ENABLE ROW LEVEL SECURITY;
ALTER TABLE stale_capital_log  ENABLE ROW LEVEL SECURITY;
ALTER TABLE watcher_heartbeats ENABLE ROW LEVEL SECURITY;

-- Authenticated users (the single owner) can do everything
CREATE POLICY "owner_all" ON cards              FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner_all" ON auctions           FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner_all" ON auction_lots       FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner_all" ON auction_bids       FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner_all" ON ebay_comps         FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner_all" ON ebay_listings      FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner_all" ON stale_capital_log  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner_all" ON watcher_heartbeats FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Storage: card-photos bucket
-- (Run these after creating the bucket in the dashboard)
-- INSERT INTO storage.buckets (id, name, public) VALUES ('card-photos', 'card-photos', true);
-- CREATE POLICY "Public read"  ON storage.objects FOR SELECT USING (bucket_id = 'card-photos');
-- CREATE POLICY "Auth upload"  ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'card-photos');
-- CREATE POLICY "Auth delete"  ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'card-photos');
