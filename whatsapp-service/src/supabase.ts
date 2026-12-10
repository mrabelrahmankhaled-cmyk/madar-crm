import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { logger } from './logger.js';

const log = logger.child({ module: 'SupabaseAdmin' });

// ─────────────────────────────────────────────────────────────────────────────
//  Admin Supabase Client (Service Role — bypasses RLS)
//
//  IMPORTANT: This client uses the `service_role` key which has god-mode access
//  to every table. It is intentionally used here because:
//
//  1. The sync worker operates outside any user auth context.
//  2. When inserting inbound messages from a customer's phone, there is no
//     authenticated CRM user to scope the request to.
//  3. RLS on the messages table would block these inserts if we used the anon key.
//
//  To prevent abuse, this module is only imported server-side in this isolated
//  process. It is NEVER bundled into the Next.js frontend.
// ─────────────────────────────────────────────────────────────────────────────

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  log.fatal(
    'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables. ' +
    'Copy .env.example to .env and fill in your Supabase credentials.',
  );
  process.exit(1);
}

export const supabase: SupabaseClient = createClient(supabaseUrl, supabaseServiceKey, {
  auth: {
    // No session persistence — this is a machine-to-machine client
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
  db: {
    // Always use the public schema
    schema: 'public',
  },
});

log.info({ url: supabaseUrl }, 'Supabase admin client initialized');
