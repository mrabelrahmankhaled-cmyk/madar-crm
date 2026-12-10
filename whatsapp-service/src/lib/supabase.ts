/**
 * Re-export the shared Supabase admin client from its canonical location.
 *
 * Both import paths resolve to the same singleton:
 *   - `../supabase.js`      (used by existing modules in src/)
 *   - `../lib/supabase.js`  (preferred path for new modules inside src/services/, etc.)
 */
export { supabase } from '../supabase.js';
export type { SupabaseClient } from '@supabase/supabase-js';
