# Production database setup (RAPP-1052, RAPP-74)

The ordered steps to create and fill the production Supabase project, so real players can sign in
from the real Android app. Prepared on 2026-12-11 from the staging line (217 migrations). Nothing in
this file has been run against production.

**Approval rule.** The owner (Fabián) approves every step marked **Owner yes** before it runs. That is
every paid step and every write to production. Steps marked **Free, read only** may run without a new
yes.

Placeholders used below. Fill them at run time and never commit them:

| Placeholder              | What it is                                                      |
| ------------------------ | --------------------------------------------------------------- |
| `<PROD_REF>`             | The production project reference, shown after step 2            |
| `<ADMIN_URL>`            | The production dashboard address (open in RAPP-69)              |
| `<PLAYER_WEB_URL>`       | The production player web address, if one ships (RAPP-69)       |
| `<SMTP_*>`               | The values from the chosen email provider (RAPP-226)            |
| `$SUPABASE_ACCESS_TOKEN` | A personal access token of the operator, held in the shell only |

## What the fresh-apply dry run proved (2026-12-11)

- All 217 files in `supabase/migrations/` applied in order to an empty database, with no error, on
  an isolated local stack (Supabase CLI 2.90.0, Postgres 17.6). The only output was five
  "already exists, skipping" notices.
- After the migrations alone: 114 tables in `public` and `private`, four cron jobs, the extensions
  `pg_cron`, `pg_net`, `pgcrypto`, `supabase_vault`, `unaccent` (plus the platform defaults), no
  Vault secret, no user, no organisation, no storage bucket.
- Rows present after the migrations alone: `permissions` (47), `permission_preset_defaults` (87),
  `municipality_catalog` (947). Everything else starts empty until the organisation row exists.

## Steps

### 1. Choose the owner of the project and the email sender (Owner yes)

Two open choices from RAPP-1052: who creates and pays the production project, and which email
provider sends the sign-in codes (RAPP-226). Step 7 cannot finish without the provider, and without
step 7 no player outside the Supabase team receives a code.

### 2. Create the project (Owner yes, paid)

In the organisation "Associació Esportiva Ramassà" (Pro plan, read on 2026-12-11), create a project in
Frankfurt. Dashboard: New project, region Central EU (Frankfurt), compute Micro. CLI equivalent:

```sh
bunx supabase projects create ramassa-production --org-id rfhyaehoskdhyhjwhtjw --region eu-central-1 --size micro
```

The CLI asks for a database password. Generate it locally and store it only in the password manager
(staging uses the Keychain entry pattern `supabase-ramassa-staging-db`).

Cost: the Pro plan already includes 10 dollars a month of compute credit, and staging uses it. A second
Micro project adds about 10 dollars a month (pricing page, read 2026-12-11).

### 3. Link a separate working copy (Free, local only)

Work from a fresh worktree or a copy of `supabase/`, so the staging link in `wt-rapp-920-combined`
never changes. Then:

```sh
bunx supabase link --project-ref <PROD_REF>
cat supabase/.temp/project-ref   # must print <PROD_REF>
```

### 4. Create the Vault secrets (Owner yes, write to production)

Three secrets. The migrations read them by name and none of them is created by a migration. In the
production SQL editor:

```sql
-- Field encryption key (ADR-004). A fresh random value made locally, never the staging key.
select vault.create_secret('<FRESH_KEY>', 'app_encryption_key', 'Field-encryption key (ADR-004)');
-- Push scheduler (20260806115107_push_send_pipeline.sql): the project address and a random
-- invocation secret of 32 to 256 characters.
select vault.create_secret('https://<PROD_REF>.supabase.co', 'push_project_url', 'Push scheduler project URL');
select vault.create_secret('<FRESH_DISPATCH_SECRET>', 'push_dispatch_secret', 'Push scheduler invocation secret');
```

Make each value with `openssl rand -hex 32` in a terminal, paste it, and keep the encryption key only
in the password manager. Without `app_encryption_key`, every write of an encrypted field fails.
Without the two push secrets the cron job `ramassa-push-dispatch` runs every minute and sends nothing
(`private.invoke_push_dispatch` returns null).

Check: `select name from vault.secrets order by 1;` returns the three names.

### 5. Apply the migrations (Owner yes, write to production)

```sh
bunx supabase db push --dry-run   # lists the 217 files, changes nothing
bunx supabase db push             # never with --include-seed
```

`db push` does not run `supabase/seed.sql`. Check afterwards:

```sql
select count(*) from supabase_migrations.schema_migrations;   -- 217
select jobname, schedule from cron.job order by 1;            -- 4 jobs
select count(*) from public.permissions;                      -- 47
```

### 6. Create the organisation row (Owner yes, write to production)

```sql
insert into public.organizations (name, slug, primary_color)
values ('AE Ramassà', 'ramassa', '#001F60');
```

The slug must equal the apps' `EXPO_PUBLIC_ORGANIZATION_SLUG` value. Triggers then create, for this
organisation: 4 permission presets with 87 grants, 12 equipment item types, app terms version 1
(published), 1 authorization version, 8 consents and 2 placements, 28 profile fields in 7 sections
with 50 placements, the onboarding form chain, 6 system forms (app terms, season authorization,
referral, feedback, incident, mentoring) with 11 screens and 36 options, and 4 form blocks. Proved
on the local fresh apply. The logo is uploaded later from the dashboard.

### 7. Auth settings (Owner yes, write to production)

Do **not** run a plain `supabase config push` against production: `supabase/config.toml` holds the
local values (`site_url` on localhost, `email_sent = 2`, localhost redirects). Use the Management API
with exactly the fields below.

7a. Email template and code. Build the body from the repository, then send it:

```sh
bun -e 'const c=(await import("./supabase/config.toml")).default; const t=c.auth.email.template.magic_link;
await Bun.write("/tmp/auth-template.json", JSON.stringify({
  mailer_subjects_magic_link: t.subject,
  mailer_templates_magic_link_content: await Bun.file(t.content_path).text(),
  mailer_otp_length: 6,
  mailer_otp_exp: 3600
}))'
curl -X PATCH "https://api.supabase.com/v1/projects/<PROD_REF>/config/auth" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" \
  --data @/tmp/auth-template.json
```

`mailer_otp_exp` 3600 seconds and length 6 are the values staging has today (read 2026-12-11). A
shorter expiry is an owner choice.

7b. Addresses, second factor, refresh tokens:

```json
{
  "site_url": "<ADMIN_URL>",
  "uri_allow_list": "<ADMIN_URL>/**,<PLAYER_WEB_URL>/**",
  "mfa_totp_enroll_enabled": true,
  "mfa_totp_verify_enabled": true,
  "refresh_token_rotation_enabled": true,
  "security_refresh_token_reuse_interval": 10,
  "jwt_exp": 3600
}
```

The invitation button in the email uses the Site URL, so it must be the dashboard address (README).

7c. Custom SMTP, after the provider's sending domain is verified (SPF, DKIM, DMARC):

```json
{
  "smtp_host": "<SMTP_HOST>",
  "smtp_port": "<SMTP_PORT>",
  "smtp_user": "<SMTP_USER>",
  "smtp_pass": "<SMTP_PASSWORD>",
  "smtp_admin_email": "<SENDER_ADDRESS_ON_THE_CLUB_DOMAIN>",
  "smtp_sender_name": "Ramassà"
}
```

Send these from a file outside the repository, delete the file afterwards, and never paste the
password into a log.

7d. Rate limits for a training session. Supabase limits code requests and code checks **per network
address**: 30 each per 5 minutes by default. A whole team on one Wi-Fi shares one address. Proposed
values, for the owner to confirm:

```json
{
  "rate_limit_email_sent": 200,
  "rate_limit_otp": 150,
  "rate_limit_verify": 150
}
```

`rate_limit_email_sent` is per hour and can only be raised once custom SMTP is on. Supabase also makes one person wait 60 seconds between two code requests (rate limits page).

7e. Session controls (RAPP-74 acceptance list). Dashboard: Authentication, Sessions. Three settings:
time-box, inactivity timeout, single session per user. Values are an owner choice and are not
recorded anywhere yet. Note before turning on "single session per user": a person signed in on her
phone and in the player web would lose one of the two sessions. The Management API field names
(read from staging) are `sessions_timebox`, `sessions_inactivity_timeout`, `sessions_single_per_user`.

Check: `GET /v1/projects/<PROD_REF>/config/auth` and compare these fields only.

### 8. Edge Function and its secrets (Owner yes, deploy to production)

```sh
bunx supabase functions deploy send-push --project-ref <PROD_REF>
```

Secret names the functions read: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_PUBLISHABLE_KEY(S)`,
`SUPABASE_SECRET_KEYS`, `SUPABASE_SERVICE_ROLE_KEY` (all set by the platform), and
`EXPO_ACCESS_TOKEN` (optional, only if Expo push security is on; staging does not set it).

**Do not deploy `test-sign-in`** and never set `TEST_SIGN_IN_ENABLED` or `TEST_SIGN_IN_CODE` on
production. If it is never deployed, `/functions/v1/test-sign-in` simply does not exist and the
production app build (which must not carry `EXPO_PUBLIC_TEST_SIGN_IN`) never calls it. If it were
deployed by mistake, it answers 404 to everything while the two secrets are absent.

### 9. The first administrator (Owner yes, write to production)

No migration, function or screen creates the first admin. Staff and entity accounts are created by
invitations that need an existing admin (ADR-022), and the app signs in with `shouldCreateUser: false`.
On staging the first admin was made by hand (RAPP-546). The path, proved on the local fresh apply:

1. Dashboard, Authentication, Users, Add user, Create new user: the admin's address, "Auto confirm"
   on, no password.
2. SQL editor:

   ```sql
   insert into public.profiles (id, org_id, role, first_name, last_name)
   select u.id, o.id, 'admin', '<FIRST_NAME>', '<LAST_NAME>'
   from auth.users as u cross join public.organizations as o
   where u.email = '<ADMIN_ADDRESS>' and o.slug = 'ramassa';
   ```

   The trigger `profiles_sync_role_permissions` gives the profile the Admin preset: all 47
   permissions and one `team_member_access` row.

3. The admin signs in at `<ADMIN_URL>` with the emailed code (needs step 7c) and sets up the
   authenticator at that first sign-in. Every permission check needs the second factor.

Check: `select count(*) from public.team_member_permissions;` returns 47.

### 10. Content that must be entered again (Owner yes, writes through the dashboard)

The fresh apply plus step 6 gives every system table the app needs. Staging holds more, entered by
hand or by the tester tool:

| Table                                                            | Staging | Fresh + org row | Where the difference comes from                        | In production                               |
| ---------------------------------------------------------------- | ------- | --------------- | ------------------------------------------------------ | ------------------------------------------- |
| `profile_fields`                                                 | 40      | 28              | 12 questions added in the onboarding design            | Re-enter, or a fixed import (see below)     |
| `field_placements`                                               | 63      | 50              | placements of those questions                          | Same                                        |
| `custom_form_screens`                                            | 17      | 11              | screens of staff forms and the onboarding design       | Same                                        |
| `custom_question_options`                                        | 46      | 36              | options of the added questions                         | Same                                        |
| `custom_forms`                                                   | 11      | 6               | 5 staff test forms (one archived, one titled "knknkj") | Leave behind                                |
| `custom_form_versions`                                           | 5       | 0               | published versions of those test forms                 | Leave behind                                |
| `app_terms_versions`                                             | 2       | 1               | one unpublished draft of the app terms                 | Re-enter if the draft is the final text     |
| `event_categories`                                               | 7       | 0               | tester tool (`scripts/tester-ground`, activitats)      | Create in the dashboard (category manager)  |
| `forum_categories`                                               | 5       | 0               | tester tool (comunitat)                                | Create in the dashboard                     |
| `knowledge_categories`                                           | 6       | 0               | tester tool (comunitat, ajuda)                         | Create in the dashboard                     |
| `service_categories`                                             | 8       | 0               | tester tool (ajuda)                                    | Create in the dashboard                     |
| `intake_screens`, `intake_builtin_screens`, `intake_flow_orders` | 2, 2, 1 | 0               | the old onboarding model                               | Not read by the apps any more; leave behind |

Unchanged between staging and fresh: permissions, presets and their grants, consents and placements,
authorization version, form blocks, onboarding form chain, equipment item types, profile sections,
municipality catalogue.

**The onboarding export and import is broken today.** `export_onboarding_setup` and
`import_onboarding_setup` (RAPP-621) were written to move the design from staging to production. On
the current schema `import_onboarding_setup` refuses every new organisation: the triggers of step 6
already create the authorization and the signature blocks, and the import's emptiness check reports
`ONBOARDING_SETUP/NOT_EMPTY ... (authorization, signature_blocks)`. Proved on the local fresh apply
with `private.onboarding_setup_blockers`, and by the pgTAP files 0116 and 0124. The functions were last
changed on 2026-11-04, before the forms moved onto the form engine. Either fix and re-test the import
(a code change with its own issue), or re-enter the club's onboarding questions by hand in the
production dashboard.

### 11. Final checks (Free, read only)

```sql
select count(*) from supabase_migrations.schema_migrations;                       -- 217
select name from vault.secrets order by 1;                                         -- 3 names
select * from private.staging_switches;                                            -- no row
select count(*) from public.profiles where is_test_account;                        -- 0
select count(*) from auth.users;                                                   -- the admins only
```

And through the Management API: the function list shows `send-push` only, and the secret list holds
no `TEST_SIGN_IN_*` name.

## Must never reach production

- `supabase/seed.sql`: fake roster, fake organisation, a throwaway encryption key, accounts with a
  password committed to the repository, seeded authenticator secrets. `db push` skips it; never add
  `--include-seed`, and never run `bun run db:reset` against a linked project.
- `scripts/tester-ground`: twelve test accounts, categories and content. It refuses any project other
  than staging, but do not point `TESTER_GROUND_SUPABASE_WORKDIR` at the production copy.
- `scripts/media-placeholders-backfill`, `scripts/create-local-user.ts`,
  `scripts/configure-local-push-scheduler.ts` (local container only).
- The Edge Function `test-sign-in`, its two secrets, and `EXPO_PUBLIC_TEST_SIGN_IN` in any production
  build or deploy.
- A row in `private.staging_switches` (staging has `test_accounts_skip_second_factor` on). The
  migration creates the table with no row.
- Any data copied from staging: its profiles, answers, signatures, audit log, test sign-in attempts,
  media placeholders.

The migrations themselves contain no project address, no staging reference and no fixed account: a
search for URLs, addresses and seed ids found only format checks. The test-account machinery
(`is_test_account`, the onboarding design role) is created by migrations, but it stays inert while no
account is marked as a test account.

## Who approves what

| Step                       | Approval                 |
| -------------------------- | ------------------------ |
| 1, 2, 4, 5, 6, 7, 8, 9, 10 | Owner yes before running |
| 3, 11                      | Free, read only or local |
