-- =============================================================================
--  Plan prices in USD (yearly = 10 x monthly: two months free).
--  Run in the Supabase SQL Editor. Safe to re-run.
--  Note: this is business data, not a migration. Change prices any time;
--  existing payment records keep the amount/currency they were made with.
-- =============================================================================
update public.plans set currency = 'USD', price_monthly =  39, price_yearly =  390 where id = 'starter';
update public.plans set currency = 'USD', price_monthly =  79, price_yearly =  790 where id = 'growth';
update public.plans set currency = 'USD', price_monthly = 149, price_yearly = 1490 where id = 'business';
-- hidden plans: keep the same currency for consistent reporting
update public.plans set currency = 'USD' where id in ('trial', 'internal');

-- check
select id, name_en, seat_limit, price_monthly, price_yearly, currency, is_public
from public.plans order by sort_order;
