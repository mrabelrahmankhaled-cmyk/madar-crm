-- =============================================================================
--  Migration : 20260107000001_private_whatsapp_media.sql
--  WhatsApp media: private bucket, one folder per workspace.
--
--  Before: the bucket was public and any signed-in user (of ANY workspace —
--  signup is open) could list and read every file in it.
--
--  After:
--    * bucket is private: files are served only through signed URLs;
--    * object paths start with the workspace id:  <tenant_id>/outbound/...
--    * a signed-in user can read and upload ONLY inside their own workspace
--      folder (and only while the workspace has access: current_tenant_id()
--      is NULL for locked workspaces);
--    * no UPDATE / DELETE for users (uploads never overwrite);
--    * the service role (whatsapp-service, server code) is unaffected.
--
--  Files stored before this migration outside a <tenant_id>/ folder become
--  unreadable for users. The SaaS has not gone live with WhatsApp yet, so the
--  bucket is expected to be empty — see the verification query in DEPLOYMENT.md.
-- =============================================================================

UPDATE storage.buckets SET public = FALSE WHERE id = 'whatsapp_media';

DROP POLICY IF EXISTS "Public Access for whatsapp_media"            ON storage.objects;
DROP POLICY IF EXISTS "whatsapp_media read for signed-in users"     ON storage.objects;
DROP POLICY IF EXISTS "whatsapp_media: read own workspace"          ON storage.objects;
DROP POLICY IF EXISTS "whatsapp_media: upload to own workspace"     ON storage.objects;

CREATE POLICY "whatsapp_media: read own workspace"
    ON storage.objects FOR SELECT TO authenticated
    USING (
        bucket_id = 'whatsapp_media'
        AND (storage.foldername(name))[1] = (SELECT public.current_tenant_id())::text
    );

CREATE POLICY "whatsapp_media: upload to own workspace"
    ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'whatsapp_media'
        AND (storage.foldername(name))[1] = (SELECT public.current_tenant_id())::text
    );
