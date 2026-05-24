-- Create card-photos storage bucket (public so images display without auth)
INSERT INTO storage.buckets (id, name, public)
VALUES ('card-photos', 'card-photos', true)
ON CONFLICT (id) DO NOTHING;

-- Allow authenticated users to upload
CREATE POLICY "auth_upload" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'card-photos');

-- Allow authenticated users to read/delete their uploads
CREATE POLICY "auth_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'card-photos');

CREATE POLICY "auth_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'card-photos');

-- Allow public reads so image URLs work without auth
CREATE POLICY "public_read" ON storage.objects
  FOR SELECT TO anon
  USING (bucket_id = 'card-photos');
