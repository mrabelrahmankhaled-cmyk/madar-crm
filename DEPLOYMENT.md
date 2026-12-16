# Deployment checklist — new Supabase + new Vercel

> This SaaS **must not** share anything with the client's (Invest) project:
> new Supabase project, new Vercel project, new keys. Never paste client keys here.

Do the steps in order. Each step has a **✅ Check** — don't move on until it passes.

---

## 0. Before you start

- [ ] Code is in its **own** GitHub repo (not the `invest-crm` repo).
- [ ] `.env.local` is **not** committed (`git ls-files | grep .env` shows only `.env.example`).
- [ ] Local checks pass (optional but recommended):
  `npm ci && npm run build`

---

## 1. Create the Supabase project

1. Supabase dashboard → **New project** (pick the region closest to your customers, e.g. Frankfurt `eu-central-1` for Egypt/Gulf).
2. Save the **database password** in your password manager.
3. Copy from **Project Settings → API Keys** (or **Data API**):
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon` / publishable key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` / secret key → `SUPABASE_SERVICE_ROLE_KEY` (**server only, never `NEXT_PUBLIC_`**)
4. Copy the **Project ref** (the `xxxx` in `https://xxxx.supabase.co`).

---

## 2. Push all migrations

From the project folder (`D:\new_crm`), with the Supabase CLI installed (`npm i -g supabase` or `npx supabase`):

```bash
npx supabase login
npx supabase link --project-ref <PROJECT_REF>          # asks for the DB password
npx supabase db push --remote --dry-run                # lists the 50 migrations it will apply
npx supabase db push --remote                          # applies them in order
npx supabase migration list --remote                   # Local and Remote columns must match
```

> Supabase CLI v3+: `db push` and `migration list` target the **local** Docker stack by default.
> Always pass `--remote` to target the linked project (older CLIs used `--linked`).

- Migrations are named `20260101000001_…` → `20260103000004_mrr_by_currency.sql` and are applied in that order.
- If a migration fails, **stop** and send me the exact error. Don't edit the DB by hand.
- Don't use the SQL editor to paste migrations one by one — `db push` records which ones ran.

**✅ Check** — run in **SQL Editor**:

```sql
-- 1) template tenant exists, nothing else yet
select id, name, status, is_template from public.tenants;
--   → 1 row: 00000000-0000-0000-0000-000000000000, is_template = true

-- 2) plans seeded
select id, seat_limit, price_monthly, price_yearly, currency, is_public from public.plans order by sort_order;
--   → trial, starter, growth, business, internal (prices NULL until step 6)

-- 3) key functions exist
select proname from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in ('current_tenant_id','provision_tenant','handle_new_user','tenant_guard',
                  'request_plan_change','get_my_subscription','admin_activate_plan',
                  'admin_platform_kpis','admin_list_tenants','admin_list_payments','admin_list_audit_log')
order by 1;
--   → 11 rows

-- 4) signup trigger is attached
select tgname from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal;
--   → includes on_auth_user_created

-- 5) RLS is on for every tenant table
select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
--   → 0 rows (or only tables with no tenant data)
```

---

## 3. Supabase Auth settings

**Authentication → URL Configuration**
- [ ] **Site URL** = your production URL, e.g. `https://app.yourdomain.com` (no trailing slash)
- [ ] **Redirect URLs** — add:
  - `https://app.yourdomain.com/auth/callback`
  - `https://<your-vercel-project>.vercel.app/auth/callback` (until the custom domain is live)
  - optional for local dev: `http://localhost:3000/auth/callback`

**Authentication → Sign In / Providers**
- [ ] **Allow new users to sign up** = **ON** (this is how companies self-register via `/signup`).
  Safe: the DB ignores any role/tenant sent by the browser; every signup gets its own new tenant on a trial, as ADMIN of that tenant only.
- [ ] **Email** provider enabled.
- [ ] **Confirm email** = **ON** (recommended). The app handles both cases:
  - ON → after `/signup` the user sees "check your email", the link goes to `/auth/callback` and logs them in.
  - OFF → the user goes straight into the app.
- [ ] Anonymous sign-ins = OFF.

**Authentication → SMTP** (strongly recommended before real customers)
- [ ] Configure **Custom SMTP** (Resend, Postmark, SES, Brevo…). Supabase's built-in mailer is heavily rate-limited and meant for testing only — real signups will stop receiving confirmation emails without it.
- [ ] Optional: edit **Email Templates → Confirm signup** text in Arabic. Keep the `{{ .ConfirmationURL }}` link.

---

## 4. Create the Vercel project

1. Vercel → **Add New → Project** → import the **new** repo. Framework: Next.js (auto).
2. **Settings → Environment Variables** (Production + Preview):

### Required

| Variable | Value | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` | new project |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon / publishable key | |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role / secret key | **server only** |
| `NEXT_PUBLIC_SITE_URL` | `https://app.yourdomain.com` | used in confirmation emails; must match Supabase Site URL |
| `NEXT_PUBLIC_PAYMENT_INSTRUCTIONS` | e.g. `إنستاباي: name@instapay\nأو تحويل بنكي: ...` | shown before the reference field. `\n` = new line |
| `CRON_SECRET` | long random string (`openssl rand -hex 32`) | **server only**. Protects `/api/cron/daily-report`; Vercel sends it automatically. Without it no daily reports are generated |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | e.g. `support@yourdomain.com` | shown on `/privacy`, `/terms`, `/data-deletion` |

### Optional

| Variable | Default / effect |
|---|---|
| `NEXT_PUBLIC_BRAND_NAME` | `مدار` (default if empty) — product name in the logo, sidebar, browser title, PWA name |
| `NEXT_PUBLIC_BRAND_TAGLINE` | default `نظام إدارة العملاء والمبيعات لفرق المبيعات العربية` — page description |
| `NEXT_PUBLIC_APP_TIMEZONE` | default `Africa/Cairo` — time zone for all dates/times shown in the app (IANA name, e.g. `Asia/Riyadh`) |
| `NEXT_PUBLIC_COMPANY_LEGAL_NAME` | your registered company name on the legal pages (placeholder text if empty) |
| `NEXT_PUBLIC_SALES_CONTACT_URL` | e.g. `https://wa.me/2010xxxxxxx` — "تواصل معنا" link for plans without a price |
| `GEMINI_API_KEY` | AI features (lead analysis, WhatsApp reply suggestions). **Paid-tier key**, server-only. Without it the AI panel shows "غير مفعّلة" |
| `GEMINI_MODEL` | default `gemini-3.5-flash-lite` |
| `GEMINI_FALLBACK_MODELS` | ordered, comma-separated, e.g. `gemini-3.1-flash-lite,gemini-3.6-flash,gemini-3.5-flash,gemini-3.7-flash` (cheapest first) |
| `GEMINI_CALL_TIMEOUT_MS` | default `8000` (per attempt) |
| `WA_CREDENTIALS_KEY` | **required for WhatsApp**: 32 random bytes (base64) that encrypt each workspace's Meta credentials (see 7j). Same value in every environment sharing the database |
| `META_GRAPH_VERSION` | default `v26.0` |
| `WA_MEDIA_MAX_BYTES` | default 20 MB — largest inbound WhatsApp file stored |

> Each workspace enters its own Meta credentials in **Settings → WhatsApp**: there are no global `WA_VERIFY_TOKEN` / `META_APP_SECRET` / `NEXT_PUBLIC_WA_SERVICE_URL` variables any more (delete them from Vercel).

> `NEXT_PUBLIC_*` values are baked in at build time → after changing any of them, **Redeploy**.
>
> Recommended: set `NEXT_PUBLIC_BRAND_NAME=مدار` explicitly so the name is visible in Vercel settings. Leaving it empty also gives "مدار".
> Fonts are self-hosted (IBM Plex Sans Arabic via `@fontsource`), so the build needs no access to Google Fonts.

3. **Deploy**. Then add your custom domain under **Settings → Domains** and update `NEXT_PUBLIC_SITE_URL` + Supabase Site URL/Redirect URLs if the domain changed → Redeploy.

**✅ Check**: `https://<site>/login` opens with the "مدار" logo and the browser tab shows "مدار" with the green orbit icon; `https://<site>/super-admin` while signed out redirects to `/login`.

---

## 5. First Super Admin (once)

1. Open `https://<site>/signup` and register **your own** company/account (e.g. "مدار — الإدارة"). Confirm the email.
2. SQL Editor:

```sql
insert into public.platform_admins (user_id, note)
select id, 'owner' from auth.users where email = 'you@example.com'
on conflict (user_id) do nothing;

-- check
select pa.user_id, u.email, pa.note from public.platform_admins pa join auth.users u on u.id = pa.user_id;
```

3. Sign out and in again → you land on `/super-admin`.

> Your own tenant from step 1 is a normal trial tenant. Optionally move it to the hidden `internal` plan from `/super-admin → الشركات → إدارة` so it never locks.

---

## 6. Plan prices (USD)

Run `supabase/sql/set_plan_prices_usd.sql` in the SQL Editor (safe to re-run):

```sql
update public.plans set currency = 'USD', price_monthly =  39, price_yearly =  390 where id = 'starter';
update public.plans set currency = 'USD', price_monthly =  79, price_yearly =  790 where id = 'growth';
update public.plans set currency = 'USD', price_monthly = 149, price_yearly = 1490 where id = 'business';
update public.plans set currency = 'USD' where id in ('trial', 'internal');

select id, name_en, seat_limit, price_monthly, price_yearly, currency, is_public
from public.plans order by sort_order;
```

Expected: Starter 5 seats $39/$390 · Growth 15 seats $79/$790 · Business 35 seats $149/$1490. Yearly shows "وفّر $78 / $158 / $298".

**Egyptian customers paying by InstaPay in EGP:** the price list stays in USD. When you activate their payment in `/super-admin`, write the amount actually received and choose **عملة الدفع = جنيه مصري**. MRR then shows USD and EGP on separate lines — they are never added together.

---

## 7. Live end-to-end test (≈10 minutes)

Use a **second** email that is not a Super Admin (an incognito window helps).

| # | Action | Expected |
|---|---|---|
| 1 | `/signup` → company "Test Co", name, email, phone, password | "check your email" (or straight into the app if Confirm email is OFF) |
| 2 | Click the confirmation link | lands in the app logged in; trial banner appears only when ≤5 days left |
| 3 | `/settings/team` | seat badge `1 / 5` |
| 4 | **Force the lock** (SQL, as you): `update public.tenants set trial_ends_at = now() - interval '1 minute' where name = 'Test Co';` then refresh as Test Co | every page → `/locked`, admin view with plans in **$** ($39 / $79 / $149), logout button works, no redirect loop |
| 5 | On `/locked`: choose **Growth → monthly**, read the payment instructions, enter reference `TEST-001`, send | "request received" message; `/locked` shows the request is pending |
| 6 | As Super Admin: `/super-admin` | pending count = 1; the request shows Test Co, Growth · monthly, **$79**, reference, phone with WhatsApp button |
| 7 | Click **تفعيل** → amount `79`, currency **USD** → confirm | request disappears; Test Co shows **active** in الشركات |
| 8 | As Test Co: refresh | app opens (no `/locked`); `/billing` shows Growth, active, renewal date ≈ 1 month; team badge `1 / 15` |
| 9 | Super Admin overview | **MRR = $79** (USD line) |
| 10 | Optional EGP check: sign up a 2nd test company, lock it, request Starter, activate with amount `1900`, currency **EGP** | MRR shows **$79** and **١٬٩٠٠ ج.م.** on separate lines |
| 11 | Reject flow: request again from a test tenant, click **رفض** with a reason | reason appears on that tenant's `/billing` |
| 12 | `/super-admin/audit` | rows for activate (with currency), reject, status changes |

**Cleanup after testing** (keeps the DB clean; MRR returns to real numbers):

```sql
-- suspend test tenants (keeps history)
update public.tenants set status = 'cancelled' where name in ('Test Co', 'Test Co 2');
```

> `tenants` is write-protected for app users, but the SQL Editor runs as the database owner, so this works. Use it only for test tenants.

---

## 7b. AI check (after setting `GEMINI_API_KEY` and redeploying)

1. Open any lead → **المساعد الذكي** → **تحليل العميل**: a summary, interest badge and next step appear; the usage counter goes up by 1.
2. **اقتراح رسالة واتساب** → choose a goal → **اكتب الرسالة** → **فتح في واتساب** opens WhatsApp with the text.
3. Vercel → Logs, search `"scope":"ai"`: `ai_model_not_found` means a model name in `GEMINI_MODEL` / `GEMINI_FALLBACK_MODELS` is wrong or retired — fix the env var; `ai_served_by_fallback` means the primary model failed and a fallback answered.
4. Monthly AI limits per plan: `plans.ai_monthly_limit` (trial 50, starter 300, growth 1000, business 3000, internal unlimited). Change with SQL, e.g. `update plans set ai_monthly_limit = 500 where id = 'starter';`

## 7c. Manager assistant & daily report check

1. Migration `20260105000001_manager_assistant.sql` must be applied (`npx supabase db push --remote`).
2. Sign in as the workspace admin → sidebar **اسأل مدار** → click a suggested question: a short answer appears with collapsible data tables underneath. Employees with the role permission `view_reports` (team leaders, branch managers) see only their own scope; sales reps get "متاح للمديرين والمشرفين".
3. Sidebar **التقرير اليومي** → **إنشاء تقرير اليوم الآن**: a written summary + tables appear and are saved in the history list.
4. Scheduled report: `vercel.json` runs `/api/cron/daily-report` once a day at **18:00 UTC** (≈ 20:00 Cairo in winter, 21:00 in summer; Riyadh 21:00). On the Hobby plan Vercel may fire it any time within that hour. Vercel → **Settings → Cron Jobs** shows it after the deploy; you can press **Run** there to test. Admins get a notification «تقرير اليوم جاهز». Re-running the same day does not create duplicates.
5. Logs: search `"scope":"cron"` → `daily_report_done` shows `created / skipped / failed` per run.
6. Each written report / question uses 1 AI request from the workspace's monthly quota. A day with no activity gets a fixed text without using AI. If the quota is used up, the report is still saved with the numbers only.

## 7d. Legal pages

`/privacy`, `/terms` and `/data-deletion` are public (no sign-in) and linked from the login and signup pages. They are **templates**: set `NEXT_PUBLIC_SUPPORT_EMAIL` and `NEXT_PUBLIC_COMPANY_LEGAL_NAME`, replace `[الدولة]/[المدينة]` / `[Country]/[City]` in `src/app/terms/page.tsx`, and have a lawyer review them before relying on them. Meta's app review asks for the Privacy Policy URL and the Data Deletion Instructions URL.

## 7e. WhatsApp media bucket (private, per workspace)

Migration `20260107000001_private_whatsapp_media.sql` makes the `whatsapp_media` bucket **private** and lets a signed-in user read / upload only inside `<their tenant_id>/...`. The inbox shows media through short-lived signed URLs.

**Before pushing**, check the bucket in the SQL Editor (files outside a workspace folder become unreadable for users after the migration):

```sql
SELECT count(*) AS total,
       count(*) FILTER (WHERE coalesce((storage.foldername(name))[1], '') !~ '^[0-9a-f-]{36}$') AS outside_workspace_folders
FROM storage.objects WHERE bucket_id = 'whatsapp_media';
```

Expected on the SaaS project: `0 | 0`. If not, stop and review those files first.

**After** `npx supabase db push --remote`:

```sql
SELECT public FROM storage.buckets WHERE id = 'whatsapp_media';          -- false
SELECT policyname, cmd FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'whatsapp_media%';
-- whatsapp_media: read own workspace      | SELECT
-- whatsapp_media: upload to own workspace | INSERT
```

Inbound WhatsApp files are stored by the webhook under `<tenant_id>/inbound/<number id>/...` (see 7k).

## 7f. Session context & team performance (performance)

Migration `20260108000001_session_context_and_team_performance.sql` adds:

* `get_session_context()` — role, permissions, data scope, tenant and subscription in one call. The app layouts and the leads / lead profile / reports pages read it once per request.
* `get_team_performance(uuid[], timestamptz)` — the `/reports` employee table in one grouped query.
* index `idx_audit_logs_tenant_action_created`.

**Order matters:** push the migration **before** the code (the new pages call `get_session_context`; without it they show an error page).

After `npx supabase db push --remote`, check in the SQL Editor:

```sql
SELECT proname, prosecdef AS security_definer FROM pg_proc
WHERE proname IN ('get_session_context', 'get_team_performance');      -- both rows, security_definer = false
SELECT indexname FROM pg_indexes WHERE indexname = 'idx_audit_logs_tenant_action_created';  -- 1 row
SELECT has_function_privilege('anon', 'public.get_session_context()', 'execute');            -- false
```

## 7g. Audit actions, indexes, RLS initPlan

Migration `20260109000001_audit_actions_indexes_rls.sql`:

* `audit_logs.action` now also allows `PHONE_CALL`, `WHATSAPP_CHAT`, `RESTORE`, `MASS_TRANSFER`, `PERMANENT_DELETE` (before, these log entries were rejected and lost).
* Enables `pg_trgm` if missing (schema `extensions`) and adds trigram + composite indexes on `leads`, `lead_tasks`, `profiles`, `audit_logs`.
* Rewrites the RLS policies of `lead_notes`, `lead_tasks`, `audit_logs`, `call_logs`, `profiles` so `current_user_role()` / `auth.uid()` run once per query. Same rules, built from the live policy definitions; safe to re-run.

The index builds briefly block writes on those tables (seconds at ~10k leads): push at a quiet time. The code does not depend on this migration, but push it first anyway.

Verify in the SQL Editor:

```sql
SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'audit_logs_action_check';   -- includes PHONE_CALL ... PERMANENT_DELETE
SELECT indexname FROM pg_indexes WHERE indexname IN ('idx_leads_lead_name_trgm','idx_leads_unified_phone_trgm',
  'idx_leads_tenant_created_active','idx_lead_tasks_owner_open_due','idx_profiles_team_id',
  'idx_audit_logs_tenant_user_action_created');                                                -- 6 rows
SELECT count(*) FROM pg_policies WHERE schemaname = 'public'
  AND tablename IN ('lead_notes','lead_tasks','audit_logs','call_logs','profiles')
  AND (coalesce(qual,'') || coalesce(with_check,'')) ~ '(?<!SELECT )(current_user_role|auth\.uid)\(\)';   -- 0
```

Backup (`/settings/backup`): the file is streamed and paginated; it ends with `"row_counts"` and `"complete": true`. A file ending with `"complete": false` is incomplete (the `error` field says why).

## 7h. Hardening (code only, no migration)

* **Security headers** on every response: `X-Frame-Options: DENY`, `nosniff`, HSTS, `Referrer-Policy`, `Permissions-Policy`, COOP. CSP is sent as **`Content-Security-Policy-Report-Only`**: it blocks nothing, browsers only log violations in the console. After a week with no violations in normal use (DevTools → Console on `/leads`, `/reports`, `/whatsapp-inbox`, `/assistant`), rename the header to `Content-Security-Policy` in `next.config.mjs`. If you add a third-party script, image host or API, add its origin to the CSP first.
* **Server Action body limit is 2 MB.** Lead imports are sent in chunks of ≤1 MB / ≤1,500 rows under one import batch (one history entry). Very large files still work; the browser just sends more requests.
* **Import:** `.xlsx` and `.csv` only. Old `.xls` files are refused with a message asking to save as `.xlsx`.
* **Exports:** cells starting with `= + - @` (or tab/CR) get a leading `'` so Excel won't run them as formulas; phone numbers like `+963…` and negative numbers are left as they are. Excel export is capped at 100,000 rows.
* The old Groq chat assistant was removed (`/api/chat`). `GROQ_API_KEY` can be deleted from Vercel.
* After pulling: run `npm install` (packages `xlsx`, `ai`, `@ai-sdk/groq`, `@ai-sdk/google` were removed).

## 7i. Team scope on notes/tasks/calls, tenant user list, audit actor

Migration `20260110000001_scope_rls_tenant_users_audit_actor.sql`. **Push it before the code.**

* Notes, tasks and call logs follow the same scope as leads: a team leader sees only their team's records (before: every sales rep's in the company). Branch / country managers see their branch / country; roles with "view all clients" or scope ALL see the whole workspace.
* `tenant_auth_users(p_tenant)` (service role only) returns the auth users of one workspace. The team page and lead import use it instead of listing every user of the platform.
* Service-role writes made for a signed-in user send the header `x-madar-actor`; the audit trigger records that user in `sys_audit_logs` at insert time (the old "fix the last 2 minutes" update is gone). Cron and webhooks stay `system`.
* The tenant admin client only allows `mgr_daily_snapshot_service` and `ai_consume_for_tenant` RPCs (always for its own workspace) and blocks `.storage`, `.schema()` and `.channel()`.

After deploying, add a test lead from **Leads → Add**, then:

```sql
SELECT action, user_name, created_at FROM sys_audit_logs
WHERE table_name = 'leads' ORDER BY created_at DESC LIMIT 3;   -- newest CREATE shows your name, not 'system'
```

## 7j. WhatsApp Cloud API numbers, self-serve (W1)

Migration `20260111000001_whatsapp_meta_credentials.sql`. **Push it before the code** (the settings page reads the new columns).

1. Generate the encryption key **once** (PowerShell or any terminal with Node):
   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```
2. Add it as `WA_CREDENTIALS_KEY` in `.env.local` and in Vercel (Production + Preview), then redeploy. Use the **same value** everywhere that shares this database: a different key makes saved numbers unreadable (they must be re-entered). Without it the page shows a warning and nothing can be saved (fail closed).
3. Optional: `META_GRAPH_VERSION` (default `v26.0`).

Each workspace enters its own Phone Number ID, WABA ID, permanent System User token and App Secret in **Settings → WhatsApp**. Token, app secret and webhook verify token are encrypted (AES-256-GCM) in `phone_account_credentials`, which signed-in users cannot read at all; the page shows hints only (`EAA•••9x2a`). Each number has its own webhook URL `/api/webhook/whatsapp/<id>`. "Test & activate" checks the data with Meta and subscribes the app (with the callback URL when Meta allows it).

W1 stores and verifies numbers only: incoming messages are acknowledged but not saved until W2, so don't connect a number that customers already use.

## 7k. Inbound WhatsApp messages (W2)

Migration `20260112000001_whatsapp_inbound.sql`. **Push it before the code** (the webhook calls the new functions and the settings page reads `default_owner_id`). If the code goes first, webhooks answer 500 and Meta retries them later, so nothing is lost, but the settings page fails until the migration is pushed.

* `/api/webhook/whatsapp/<id>` stores every message and status of each webhook. A message is stored once per Meta id (wamid), so Meta's retries never duplicate it. The route answers 500 only when the database refused a message, and Meta then retries.
* Images, voice notes, video, documents and stickers are downloaded from Meta (max `WA_MEDIA_MAX_BYTES`, default 20 MB) into the private `whatsapp_media` bucket at `<tenant_id>/inbound/<number id>/<yyyy-mm>/...`. A failed download keeps the message with a note in `error_details`.
* Delivery statuses only move forward (a late "delivered" never replaces "read"); failures keep Meta's error code.
* `chats.last_inbound_at` is the start of the 24-hour reply window.
* Senders are matched to non-deleted leads of the same workspace (international number, +/00 forms, or a unique local number). Unknown senders stay unlinked unless the number has **auto create lead** on; the new lead goes to the number's "owner of new leads" (else the admin who connected it).

Check after deploying: send a WhatsApp message to the connected number, then

```sql
SELECT c.customer_phone, c.lead_id, c.unread_count, c.last_inbound_at, m.content_type, m.media_url, m.error_details
FROM messages m JOIN chats c ON c.id = m.chat_id
WHERE m.sender_type = 'customer' ORDER BY m.created_at DESC LIMIT 5;
```

## 7l. WhatsApp inbox (W3)

Migration `20260113000001_whatsapp_inbox.sql`. **Push it before the code** (the inbox reads `chats.assigned_to` and sending calls the new functions). The old inbox could not send anyway (Graph v20.0 was removed by Meta), so nothing working breaks in between.

* New permissions **view_whatsapp_chats** and **reply_whatsapp_chats** (granted to every role above OWN and to roles with edit_clients / manage_whatsapp; change them per role in Settings → Roles).
* Who sees a chat: WhatsApp admins (ADMIN / manage_whatsapp) and company-wide roles see all, including unlinked chats; others see chats whose lead owner or assigned agent is in their scope (a team leader sees their team). Messages follow their chat.
* Browsers can no longer write `chats` / `messages`. Sending, take-over, read state, convert / link go through the server: `/api/whatsapp/send` and the inbox actions check the chat (RLS) and the reply permission.
* Sending (text, image, video, audio, document, approved templates) uses Graph v26.0 with the number's own token. The message is saved as **pending** first, then gets Meta's id (**sent**) or **failed** with Meta's reason. A status that arrives before Meta's reply is kept in `wa_status_buffer` and applied right after.
* Free text / media only within 24 hours of the customer's last message; after that (or before the customer ever wrote) only approved templates. Templates are read from `/{WABA_ID}/message_templates?status=APPROVED` and cached 10 minutes (refresh button in the picker). Templates with media headers or dynamic URL buttons are listed but not sendable yet.
* Attachments are uploaded to the private bucket at `<tenant_id>/outbound/<number id>/...`; Meta receives a 1-hour signed link. Everything in the inbox is shown through short-lived signed URLs.

## 7m. WhatsApp paid add-on and legacy cleanup (W4)

Migration `20260114000001_whatsapp_addon_cleanup.sql`. **Push it before the code** (the new code reads `tenants.whatsapp_addon_enabled` and calls `admin_set_whatsapp_addon`).

* **Add-on per workspace:** `tenants.whatsapp_addon_enabled` (default off) and `max_whatsapp_numbers` (default 1, 0..100), set only by the platform admin in **/super-admin/tenants → إدارة → واتساب** (logged in the platform audit log and in the workspace's own audit log). Workspaces that already had a connected number are switched on by the migration (limit = their number count).
* **When the add-on is off:** Settings → WhatsApp and the inbox show "ميزة مدفوعة"; adding / activating numbers, sending, templates, convert / link answer 403 on the server; the webhook answers 200 to Meta but stores nothing (no messages, no media). Numbers and chats are kept and work again when the add-on is switched back on.
* **Number limit:** enforced on the server and by a database trigger that locks the workspace row (two simultaneous "add number" requests cannot both pass). Lowering the limit keeps existing numbers; only new ones are refused.
* **/billing** shows the add-on status and "used / limit".
* `wa_status_buffer`: statuses that never matched a message are deleted after 24 hours (when new statuses arrive and in the daily cron).
* **Removed:** the `whatsapp-service/` app (QR sessions), the QR settings screens, the old global `/api/webhook/whatsapp` route, the `wa_accounts` / `wa_conversations` / `wa_messages` tables (the migration stops if any of them still has rows), and the `whatsapp-service` origin from the CSP.
* **Vercel env vars you can delete:** `WA_VERIFY_TOKEN`, `META_APP_SECRET`, `NEXT_PUBLIC_WA_SERVICE_URL`, `GROQ_API_KEY` (if still there). If you ever hosted `whatsapp-service`, shut that server down and revoke its `INTERNAL_API_KEY` / Meta token.

## 8. After go-live




- [ ] Supabase → **Database → Backups**: confirm daily backups (Pro plan) before taking real customers' data.
- [ ] Supabase → **Advisors** (Security & Performance): review any warnings.
- [ ] Keep `SUPABASE_SERVICE_ROLE_KEY` only in Vercel; rotate it if it ever leaks.
- [ ] Every new DB change = a new migration file + `npx supabase db push`. Never edit production tables by hand.
