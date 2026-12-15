# CRM SaaS

Arabic sales CRM (Next.js 14 + Supabase), converted from a single-company build
into a multi-tenant SaaS. Each subscribing organisation is a **tenant**; its data
is isolated from every other tenant at the database level.

## Brand & design system

- Product name: `NEXT_PUBLIC_BRAND_NAME` (default **مدار**). Logo: `src/components/brand/Logo.tsx` (`<Logo />`, `<LogoMark />`); favicon: `src/app/icon.svg`.
- Colours are design tokens: CSS variables in `src/app/globals.css`, exposed in `tailwind.config.ts` as `primary` (`hover`, `ink`, `soft`, `border`), `canvas`, `surface`, `subtle`, `line`, `ink`, `muted`, `success`, `warning`, `danger`, `console`. Use these names; don't hard-code hex values or dark backgrounds.
- `bg-primary-solid` (#047857, hover `bg-primary-solid-hover` #065F46) for every button/badge with **white text** (WCAG AA 5.5:1). `bg-primary` (#059669) only for fills without text (logo, dots, progress bars, borders, focus rings). `text-primary-ink` (#047857) for green text.
- `/super-admin` uses the dark `bg-console` (#18181B) header so the platform console is never mistaken for a tenant workspace.
- Font: IBM Plex Sans Arabic, self-hosted via `@fontsource/ibm-plex-sans-arabic` (no Google Fonts request at build).

## AI (Gemini)

- Client: `src/lib/ai/gemini.ts` — ordered fallback chain (`GEMINI_MODEL` + `GEMINI_FALLBACK_MODELS`), per-attempt timeout, 5-minute cooldown of failing models, JSON logs with `"scope":"ai"` (`ai_model_not_found` = wrong/retired model name).
- Features (`src/app/actions/ai.ts`, UI `src/components/ai/LeadAiPanel.tsx` on the lead page): lead analysis (summary + interest hot/warm/cold + next step, stored in `lead_ai_insights`) and a suggested WhatsApp reply (not stored, never sent automatically).
- The model only receives what the signed-in user can see (all reads use the user's RLS client); phone / e-mail fields are not sent.
- Quota: `plans.ai_monthly_limit` per workspace per month, reserved atomically with `ai_consume()` before each call and refunded on failure.

### Manager assistant («اسأل مدار») & daily report

- Numbers always come from SQL, never from the model. `supabase/migrations/20260105000001_manager_assistant.sql` adds `mgr_*` functions (team activity, status changes from `sys_audit_logs`, employee timeline, stale leads, pipeline). Each checks the caller: ADMIN = whole workspace, `view_reports` permission = `get_users_in_my_scope`, others refused.
- `src/lib/ai/manager.ts`: question → JSON plan (which reports, period, employee) → runs the reports with the caller's client → model writes a short Arabic answer from the results. Page: `/assistant`.
- Daily report: `src/lib/reports/daily.ts`, page `/reports/daily` (ADMIN), cron `src/app/api/cron/daily-report/route.ts` (`vercel.json`, needs `CRON_SECRET`), stored in `manager_reports`.
- Legal pages: `/privacy`, `/terms`, `/data-deletion` (public).

## Deploying

See **[DEPLOYMENT.md](DEPLOYMENT.md)** — ordered checklist for a new Supabase + Vercel project, Auth settings, first Super Admin, USD plan prices (`supabase/sql/set_plan_prices_usd.sql`) and a live end-to-end test.

**Currencies:** plan prices are in USD; a payment can be recorded in the currency actually received (e.g. EGP via InstaPay). `/super-admin` shows MRR per currency, never summed across currencies.

## Getting started

```bash
cp .env.example .env.local      # fill in a NEW Supabase project's keys
npm install
supabase link --project-ref <your-project-ref>
supabase db push                # applies supabase/migrations in order
npm run dev
```

Signups: a new organisation is created when a user signs up with
`options.data.company_name` (Supabase `auth.signUp`). Employees are added from
**Settings → Team** by an admin; they are placed in the admin's tenant automatically.

## How tenant isolation works

| Layer | What it does |
|---|---|
| `tenants` table | One row per customer account: status (`trial`/`active`/`suspended`/`cancelled`), plan, seat limit, trial end. |
| `tenant_id` column | On every business table, `NOT NULL`, indexed. |
| `current_tenant_id()` | Tenant of the signed-in user, or `NULL` if the account is suspended / trial expired. |
| Restrictive RLS `tenant_isolation` | AND-ed with all existing policies: rows outside your tenant are invisible and unwritable. |
| `tenant_guard` trigger | Fills `tenant_id` automatically, rejects cross-tenant links (e.g. a lead owned by another tenant's user) and any change of `tenant_id`, including by the service role. |
| `provision_tenant()` | Creates a tenant and copies default roles, permissions, fields and settings from the hidden template tenant. |
| `handle_new_user()` | Trusts only `app_metadata` (server-set) for tenant and role; enforces the seat limit. |

`companies → countries → branches → teams` is still each tenant's internal org chart.

### Rules for app code

* **Never** create a Supabase client with `SUPABASE_SERVICE_ROLE_KEY` directly.
* Use the user's client (`createClient()` from `@/lib/supabase/server`) whenever RLS allows it.
* When you must bypass RLS, use `getTenantAdmin()` (signed-in user) or
  `createTenantAdminClient(tenantId)` (webhooks/jobs) from `@/lib/supabase/tenant`.
  They add `tenant_id` filters to every query and restrict `auth.admin` to the tenant's users.

## Billing & platform admin (Phase 2.1)

`tenants` is the single source of truth for access. Billing is manual for now
(bank transfer / InstaPay), gateway-ready.

| Object | Purpose |
|---|---|
| `plans` | Seat tiers: `starter` 5, `growth` 15, `business` 35 (+ hidden `trial`, `internal`). Prices are NULL until you set them. |
| `tenants.seat_limit` | Always derived: `seat_limit_override` if set, else the plan's limit. |
| `tenants.status` | `trial` → `active` → `past_due` (still has access) → `suspended` / `cancelled` (locked). |
| `payment_records` | Tenant admin files a `pending` request via `request_plan_change()`; you confirm it with `admin_activate_plan()`. |
| `platform_admins` | Who owns the SaaS. Invisible to the API. |
| `platform_audit_log` | Every platform action, with the actor. |

Tenant-side RPCs: `get_my_subscription()` (works even when locked, for the paywall), `request_plan_change()`.

Platform RPCs (each checks `is_platform_admin()` and writes the audit log):
`admin_list_tenants`, `admin_platform_kpis`, `admin_list_payments`, `admin_activate_plan`,
`admin_reject_payment`, `admin_extend_trial`, `admin_set_tenant_status`, `admin_set_seat_override`.

### First Super Admin (do this once)

1. Create your own account at **`/signup`** (any company name, e.g. "Platform HQ").
   Do not use Supabase Dashboard → *Add user*: the signup trigger requires a company
   name or an invitation, so dashboard-created users are rejected.
2. In the Supabase **SQL Editor**, run (with your email):

```sql
insert into public.platform_admins (user_id, note)
select id, 'owner' from auth.users where email = 'you@example.com'
on conflict (user_id) do nothing;

-- check
select u.email from public.platform_admins pa join auth.users u on u.id = pa.user_id;
```

3. Log in. Platform admins land on **`/super-admin`** automatically.

To remove someone: `delete from public.platform_admins where user_id = '<id>';`

Set prices:

```sql
update public.plans set price_monthly = 1500, price_yearly = 15000 where id = 'growth';
```

## Signup, paywall & billing pages (Phase 2.2)

| Route | What it does |
|---|---|
| `/signup` | Company name, admin name, email, mobile, password (validated). Creates a 14-day trial workspace. Handles email confirmation ON (check-inbox screen + resend) and OFF (straight in). |
| `/auth/callback` | Landing page for confirmation links (`?code=` PKCE or `?token_hash=&type=`). |
| `/locked` | Shown when the workspace has no access. Admin: plans + renewal request. Employee: "contact your manager". Logout always available. |
| `/billing` | Workspace admin: current plan, seats usage, plans (NULL price → «تواصل معنا»), request modal with transfer instructions, history. |

* The middleware gates every app page on `get_my_subscription().has_access` (one RPC per navigation). It fails open on RPC errors; data stays protected by RLS.
* Trial banner: workspace admin only, at 5 days or fewer; also shown when `past_due`.
* Seat limit: the team page shows `used / limit`; "Add user" opens an upgrade dialog at the limit. The server action and the DB trigger enforce it too (including re-activating users).

**Supabase settings for the SaaS project:** keep *Allow new users to sign up* ON, add `<NEXT_PUBLIC_SITE_URL>/auth/callback` to Auth → URL Configuration → Redirect URLs, and set the env vars in `.env.example`.

## Super Admin panel (Phase 2.3) — `/super-admin`

| Tab | Contents |
|---|---|
| نظرة عامة والطلبات | Pending-payments counter, KPIs (tenants, paying, trials, ending in 3 days, past due, suspended, MRR), pending queue: company, requested plan/cycle, method + reference, contact + WhatsApp link, **Activate** (editable plan/cycle/amount/period) or **Reject** (reason required, shown to the tenant admin in `/billing`). |
| الشركات | Search by name / email / phone, status filters, "ending within 3 days". Columns: company, contact (+WhatsApp), plan & status, seats used/limit (+ "استثنائي" when overridden), end date. **إدارة** dialog: activate/change plan with payment, extend trial (+7 / +14 / custom), seat override / reset, suspend (with confirmation) / reactivate / mark past due. |
| سجل النشاط | Last 200 platform actions (read-only). |

Isolation: the middleware lets `/super-admin` through **only** when `is_platform_admin()` is true
(fails closed), and skips the workspace lock for it, so a platform admin whose own workspace is
locked can still use the panel. The layout re-checks server-side, and every platform RPC checks
again inside the database. Platform admins do **not** get access to tenants' CRM data.

## Tests

The tenant isolation suite runs all migrations on a throwaway Postgres and
tries to read, write and link data across tenants:

```bash
# needs a local Postgres listening on /tmp/pg:5433 (or set PGHOST / PGPORT)
./supabase/tests/run_tests.sh     # isolation, billing, AI quota, manager assistant suites
```

Run it before every deploy that touches `supabase/migrations`.

## Not done yet

* `whatsapp-service/` still uses one WhatsApp number from env vars. Per-tenant
  numbers and tokens are the next WhatsApp milestone.
* The `whatsapp_media` storage bucket is public. Make it private and prefix
  paths with `tenant_id`.
* Phase 2.3: `/super-admin` UI on top of the platform RPCs.
