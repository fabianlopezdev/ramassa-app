# Production requirements

Source: Fabulous Apps production requirements checklist, version 2026-10-16.
Profile: mobile-app, web-app (staff dashboard), api (media and translation workers), backend, accounts, shared-data, multi-tenant, personal-data, health-data, eu-users, uploads, email, push, background-jobs, integrations, localized, forms, client-owned.
Tags left out: payments and money (no payments), ai-features (production translation mode is `deepl`, `workers/translation/wrangler.jsonc:65`), tracking (no analytics or ads SDK in `apps/mobile/package.json`), website (no marketing site in this repo), minors (not checked: whether any player is under 18; if so, PRIV-05 applies).
Design pass: never · Verify pass: 2026-12-11 (code on commit `4dcc8f1d`, branch `feat/rapp-920-android-zoom-with-cards`)
Release judged: Android app to named testers through Google Play internal testing on 2026-12-14. Production database, email sender and production deploys did not exist on the day of the pass.
Launch gate: 88 T1 rows apply. 24 are done, platform or n/a. 64 are open: 30 with evidence of a gap, 10 not built yet, 24 not checked in this pass.
Other tiers: 41 T2 rows (6 done or platform, 35 open), 1 T3 row (open).

Statuses: `todo` · `decided` · `done` · `platform` · `n/a` · `accepted-risk`. In this pass, `todo (not built)` means production infrastructure that does not exist yet, and `todo (not checked)` means this pass did not gather evidence.

## Findings that could expose a player's data to the wrong person

These come first, whatever their tier.

| # | Finding | Evidence | Fix |
|---|---|---|---|
| P1 | A holder of the onboarding design permission can lower the privacy level of any field, including document number. Every answer to that field is then stored in plain text and shown to every coach with basic access, in search and in the default export. | `save_profile_field` asks only `private.require_question_builder()` (`supabase/migrations/20261024000000_remove_the_old_question_model.sql:1070-1081`), which passes for `settings.organization` or `onboarding.design` (`20261021190000_onboarding_design_role.sql:208-234`). `private.write_profile_field` accepts any level (`20261125090000_remove_activity_sign_up_questions.sql`, function at line 83, level check at line 137). Lowering the level decrypts every answer (`20261025220000_edit_every_field.sql:352-354`). No pgTAP test covers it. | Allow privacy changes only with `settings.organization`, with a pgTAP test. Until then, give nobody the onboarding design permission in production. |
| P2 | Android shows player screens in the recent apps view and allows screenshots. Players have no cover at all. | No secure-window flag in `apps/mobile` (searched for FLAG_SECURE, preventScreenCapture, ScreenCapture). The JS cover exists only with the app lock (`apps/mobile/src/components/auth/app-lock.tsx:186`), which is on by default for team members only (`apps/mobile/src/lib/app-lock.ts:34`). | Block screen capture on screens with personal data, or app wide, in the store build. |
| P3 | Crash reports can carry identifiers in breadcrumbs. | `beforeSend` redacts extra, message and exception (`apps/mobile/src/lib/observability.ts:45-58`). There is no `beforeBreadcrumb`, so fetch breadcrumbs with full Supabase URLs and query filters go out as they are. | Add `beforeBreadcrumb` that strips query strings and runs the shared redactor. |
| P4 | Partner entity staff, and staff with referral management, read a referred player's phone, email and notes without the permission for sensitive data. | `private.referral_private_fields` decrypts them for `referrals.manage` (`20261025230000_app_question_settings_on_fields_and_placements.sql:1328-1348`). The Staff preset holds `referrals.manage` (`20261010170000_permission_catalog.sql:120`). On the profile, phone is a sensitive field (`20261025230000...:76`). | Require `participants.view_sensitive` for the referral contact fields, or record the club's decision that referral staff may see them. |
| P5 | The default participant export includes personal fields (birth date and place, nationality, document type, municipality) without checking `participants.view_personal`. | `public.create_data_export` (`20261123170000_surveys_on_the_form_engine.sql:734-760, 840, 900`). Only matters for a custom role that has export without personal access. | Require `participants.view_personal` for the default scope, with a test. |
| P6 | Private files stay in the browser cache of a shared staff computer for an hour, intake answers and documents included. | `Cache-Control: private, max-age=3600` on every private object (`workers/media/src/serve-media-object.ts:274`). | Use `no-store` for intake answers, documents and profile photos. |
| P7 | Some media folders are served on an organization check alone: forum, stories, profile banners, announcements, events, knowledge, services, branding. Any signed-in profile of the same organization can fetch them with the key. Keys are random and only visible to someone who can read the row, so this is a second barrier. | `serve-media-object.ts:167` checks the organization prefix; per-object checks exist for six folders only (lines 171-228). | Per-object checks for forum, stories and profile banners. |
| P8 | When a player is anonymized, her referral row keeps her first and last name in plain text, plus encrypted phone, email and notes that the referring entity can still decrypt. Her messages and forum posts also stay until the hard delete. | `public.anonymize_participant` (`20261027010000_custom_forms_audience_repeat_drafts.sql:1173-1330`) never touches `entity_referrals`; names are plain columns (`20260814110000_entity_referrals.sql:9-10`). | Clear or anonymize the referral row in the same function, with a test. |
| P9 | The 24-month referral purge never runs. | `purge_expired_entity_referrals` exists (`20261010190000_permission_rules.sql:3528`). No `cron.schedule` calls it; the scheduled jobs are push dispatch, unjoined participants, stale walk-ins and form renewals. | Schedule it. |
| P10 | The test sign-in function is enabled in the function config and answers with wildcard CORS. Its only guard is two secrets that production must never hold. It can sign in staff test accounts. | `supabase/config.toml:430-435`; `supabase/functions/test-sign-in/handler.ts:50-62`. | Deploy only `send-push` to production and confirm the two secrets are absent there. |
| P11 | The in-app terms say only the Ramassà team sees the data and that it is never shared outside the program. Referring entities see the player's status and an updates thread that includes health and documentation topics. No privacy policy is linked in the app. | `packages/shared/i18n/locales/en/onboarding.json:58, 60, 64`; `packages/shared/i18n/locales/en/referrals.json`. No privacy URL in `apps/mobile/src` or `packages/shared`. | The club's lawyer writes the terms and the privacy policy. |
| P12 | Text sent for translation goes to DeepL, and the staging key is a Free key. The provider is picked from the key, so nothing forces a Pro key in production. The text is staff-written content and can contain a player's name or situation. | `workers/translation/wrangler.jsonc:34`; `workers/translation/src/providers.ts:73-75`; `workers/translation/src/translate.ts:12-23`. | Use a Pro key in production, or leave translation off until one exists. |
| P13 | The staff dashboard sends no security headers, so an injection or framing hole has no second barrier on screens that show document numbers and health data. | No CSP, HSTS, X-Frame-Options, frame-ancestors, Referrer-Policy or nosniff in `apps/admin/src`, no `_headers` file in `apps/admin/public`. | Set the headers in the admin Worker. |

## Rows

### ARCH

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| ARCH-01 | Data model designed as a whole | T1 | Design | done | `SPEC.md`; one field model for every answer (`docs/adr/031-one-field-model-for-every-answer.md`) | 2026-12-11 |
| ARCH-02 | Model survives change | T1 | Design | todo (not checked) | | 2026-12-11 |
| ARCH-03 | Owner field on every user-owned record | T1 | Design | done | `org_id` on records (`docs/adr/010-white-label-org-id.md`); readers filter by organization (`20261026210000` `get_participant_profile`, lines 808-856) | 2026-12-11 |
| ARCH-04 | Decisions written down | T1 | Design | done | 32 records in `docs/adr/` | 2026-12-11 |
| ARCH-05 | Dev, preview and production environments | T1 | Design | todo (not built) | Local, staging and preview exist (README lines 153-229). Production config is empty: `workers/media/wrangler.jsonc:99-113`, `workers/translation/wrangler.jsonc:63-69`, `apps/admin/wrangler.jsonc:33-36` | 2026-12-11 |
| ARCH-06 | Running cost estimated | T1 | Design | todo | No cost table tracked in the repo (`git ls-files` has no cost document) | 2026-12-11 |
| ARCH-07 | Accounts owned by the right entity | T1 | Design | todo (not built) | Production Supabase, Cloudflare account for production workers (`media/wrangler.jsonc:105-106` says the client's account, empty) and the push project owner are not settled | 2026-12-11 |
| ARCH-08 | Offline and sync model | T1 | Design | todo (not checked) | Offline banner exists (`apps/mobile/src/components/layout/shell-offline-banner.tsx`); mutations never retry (`apps/mobile/src/lib/query-client.ts:37-43`); conflict rule not checked | 2026-12-11 |
| ARCH-09 | URL and API contracts fixed | T1 | Design | todo | Production worker URLs and admin domain are not chosen (`apps/admin/wrangler.jsonc:25-36`, workers.dev only). The first store build fixes the URLs it ships with | 2026-12-11 |

### AUTH

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| AUTH-01 | Proven auth provider | T1 | Design | done | Supabase Auth with emailed code (`docs/adr/005-magic-link-auth.md`) | 2026-12-11 |
| AUTH-02 | Emails normalized and unique | T1 | Build | todo (not checked) | | |
| AUTH-03 | Codes expire and work once | T1 | Build | platform | Supabase Auth. Local `otp_expiry = 3600` (`supabase/config.toml:228`); the production value is not set yet | 2026-12-11 |
| AUTH-04 | Sign in with Apple | T1 | Design | n/a | No social sign-in exists; email code only | 2026-12-11 |
| AUTH-05 | Anonymous users keep data | T1 | Build | n/a | Accounts are created by staff (`docs/adr/022-account-creation-without-service-role-key.md`); no anonymous use found | 2026-12-11 |
| AUTH-06 | Account deletion inside the app | T1 | Build | todo | In-app request exists (`apps/mobile/src/app/(app)/profile-delete-data.tsx`), staff complete it; hard delete proves every registered table is empty (`20261011150000_step_up_checks.sql:420-505`, test `0011_rgpd_lifecycle_test.sql`). Gaps: no web deletion path for the Play form, anonymize keeps referral data (P8), third parties (crash reports, translation provider) not in the map | 2026-12-11 |
| AUTH-07 | Login rate limits | T1 | Build | todo (not built) | Local limits in `supabase/config.toml:191-203`; `email_sent = 2` must be raised once a sender exists. Production values not set | 2026-12-11 |
| AUTH-08 | Sessions expire, revoke all | T2 | Build | todo (not built) | Remote sign-out exists (test `0051_remote_sign_out_test.sql`); time-boxing and inactivity timeout are commented out (`supabase/config.toml:277-279`) | 2026-12-11 |
| AUTH-09 | View as user with audit | T2 | Build | todo (not checked) | A player preview account exists (`docs/adr/027-preview-player-account.md`); audit not checked | |
| AUTH-10 | MFA and recovery | T2 | Build | todo | Staff need a second factor (`apps/admin/src/lib/staff-route-guard.ts:129-156`, test `0050_second_factor_test.sql`). Recovery path not checked | 2026-12-11 |

### AUTHZ

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| AUTHZ-01 | Every read and write checks access | T1 | Build | todo | Readers check level and organization (tests `0048`, `0143`, `0160`, `0030`, `0176`). Open: P1, P4, P5, P7 | 2026-12-11 |
| AUTHZ-02 | Deny by default, rules tested | T1 | Build | todo | RLS on every public table with pgTAP tests (182 files in `supabase/tests`). The pgTAP suite does not run in CI (`.github/workflows/ci.yml` has no `db:test` step) and was not run in this pass | 2026-12-11 |
| AUTHZ-03 | Membership changes designed | T1 | Design | todo (not checked) | `docs/adr/025-stable-collaborating-entity-membership.md` exists; behaviour not checked | |
| AUTHZ-04 | Tenant isolation | T1 | Design | done | Organization filter in every reader; second organization excluded in test `0048` | 2026-12-11 |
| AUTHZ-05 | Roles beyond admin | T2 | Design | done | Permission catalog and matrix (`20261010170000_permission_catalog.sql`, tests `0045`, `0047`) | 2026-12-11 |
| AUTHZ-06 | Admin tools have own auth and log | T1 | Build | done | Second factor guard and step-up on sensitive screens (`apps/admin/src/components/auth/step-up.tsx`); `audit_log` written by admin RPCs | 2026-12-11 |
| AUTHZ-07 | Least privilege for tokens | T1 | Ops | todo (not built) | No service-role key in `apps/admin` or `workers` (searched). Production and CI token scopes not listed | 2026-12-11 |
| AUTHZ-08 | Audit of who viewed a sensitive record | T3 | Build | todo | Opening a profile writes `profile.view` or `profile.view_sensitive` (`20261026210000`, lines 820-830). Lists, answer readers, incident and mentoring lists, survey results and referral reads leave no view row | 2026-12-11 |

### DATA

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| DATA-01 | Server validates every input | T1 | Build | done | Zod in `packages/shared/schemas`, RPC checks (for example the level check in `write_profile_field`), worker schema validation | 2026-12-11 |
| DATA-02 | Time stored correctly | T1 | Design | todo (not checked) | | |
| DATA-03 | Text works everywhere | T1 | Build | todo (not checked) | Arabic and Persian fonts embedded (`apps/mobile/app.json:82-123`) | |
| DATA-05 | Idempotency on create and send | T1 | Build | todo (not checked) | Race scripts exist (`db:test:signup-race`, `db:test:draft-publish-race`); not run | |
| DATA-06 | Double-submit protection | T1 | Build | todo (not checked) | | |
| DATA-07 | Soft delete or undo | T2 | Design | todo (not checked) | | |
| DATA-08 | Cursor pagination | T2 | Build | todo (not checked) | | |
| DATA-09 | Users can export their data | T2 | Build | todo (not checked) | | |
| DATA-11 | Retention rules match code | T2 | Design | todo | Walk-ins purged daily after 60 days (`20261016230000_tablet_signing.sql:565-579`). Referral purge not scheduled (P9) | 2026-12-11 |

### DB

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| DB-01 | Migrations versioned, rollback plan | T1 | Build | todo | 217 migrations in `supabase/migrations`. No rollback plan found; never run on a copy of production data (no production) | 2026-12-11 |
| DB-02 | Expand then contract | T2 | Build | todo (not checked) | | |
| DB-03 | Indexes for hot queries | T2 | Build | todo (not checked) | | |
| DB-04 | Serverless-safe access | T2 | Build | platform | Clients and workers use the Supabase REST API | 2026-12-11 |
| DB-05 | Daily backups | T1 | Ops | todo (not built) | Comes with the paid plan; no production project yet | 2026-12-11 |
| DB-06 | Restore tested | T1 | Ops | todo (not built) | Runbook ready, drill never run (`security-audit-findings/BACKUP-RESTORE-RUNBOOK.md`) | 2026-12-11 |
| DB-07 | Point-in-time recovery | T2 | Ops | todo (not built) | | |
| DB-08 | Crons read only what changed | T2 | Build | todo (not checked) | | |
| DB-09 | Caches cleared on change | T2 | Build | todo (not checked) | | |

### PAY

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| PAY-06 | Webhooks verified and idempotent | T1 | Build | todo (not checked) | No payments. Whether any inbound third-party webhook exists was not checked | |

### SEC

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| SEC-01 | Secrets out of code and uploads | T1 | Build | done | No secret patterns in tracked files (searched service role, private keys, provider key formats). `.env*` and `.dev.vars` ignored (`.gitignore:7-9, 24`). No `.easignore`, so EAS uses `.gitignore`. Public client variables hold no secret (`packages/shared/env.ts:46-55`) | 2026-12-11 |
| SEC-02 | Pasted keys rotated | T1 | Ops | todo (not checked) | | |
| SEC-03 | Packages real and maintained, lockfile | T1 | Build | done | `bun.lock` committed; dependency review `security-audit-findings/2026-10-01-dependency-review.md` | 2026-12-11 |
| SEC-04 | Secret scanning hook and CI | T1 | Ops | todo | No gitleaks in `lefthook.yml` or `.github/workflows` | 2026-12-11 |
| SEC-05 | Dependency scanning in CI | T2 | Ops | todo | The step exists (`ci.yml:25-26`) and fails: `bun run security:audit` reports cross-spawn, css-what, glob, minimatch, node-forge, terser, unzipper and ws without exceptions | 2026-12-11 |
| SEC-06 | OWASP basics | T1 | Build | todo | Part of SEC-12 | 2026-12-11 |
| SEC-07 | Upload limits and checks | T1 | Build | todo | Size limits signed into the URL, allowlisted types, separate host, nosniff (`packages/shared/schemas/upload.ts:117-229`, `serve-media-object.ts:271-275`). File bytes are never checked against the type | 2026-12-11 |
| SEC-08 | CORS lists known origins | T1 | Build | done | Exact allowlists (`workers/media/src/http.ts:59-73`). Test sign-in has a wildcard and is credential-free before a session (P10) | 2026-12-11 |
| SEC-09 | Security headers | T1 | Build | todo | None on the admin (P13) | 2026-12-11 |
| SEC-10 | HTTPS and encryption at rest | T1 | Build | platform | HTTPS endpoints only; providers encrypt at rest; sensitive answers also encrypted in the database (`20261021220000_field_encryption_access.sql:53-55`, test `0091`) | 2026-12-11 |
| SEC-11 | Rate limits on expensive endpoints | T1 | Build | todo | Upload minting 20 per minute per user, translation 20 per minute. None on `GET /objects/*`, the public logo route, or the admin server function. No translation spend cap | 2026-12-11 |
| SEC-12 | Security audit before launch | T1 | Ops | todo | Last audit 2026-08-24 (`security-audit-findings/SUMMARY.md`). Since then 1,475 commits and 174 migrations | 2026-12-11 |
| SEC-13 | Security contact | T2 | Ops | todo (not checked) | | |
| SEC-14 | Stolen-laptop plan | T2 | Ops | todo (not checked) | | |

### PRIV

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| PRIV-01 | Policy and terms match the code | T1 | Build | todo | No privacy policy; terms contradict entity access (P11); Data safety form not filled | 2026-12-11 |
| PRIV-02 | Consent banner, tracking consent | T1 | Build | n/a | No analytics, ads or tracking SDK in the mobile app; the admin sets no tracking cookies (not checked beyond the package list) | 2026-12-11 |
| PRIV-03 | Deletion reaches everything | T1 | Design | todo | Registry and hard delete exist (test `0011`). Gaps: P8, P9, third parties not mapped | 2026-12-11 |
| PRIV-04 | No secrets or health data in logs | T1 | Build | todo | Shared redacting logger (`packages/shared/logger/redact.ts:10-45`). Mobile breadcrumbs unredacted (P3) | 2026-12-11 |
| PRIV-06 | Health data regime decided | T1 | Design | todo | Health answers are a special category under GDPR. No written legal decision; the club's lawyer has not reviewed the app | 2026-12-11 |

### OPS

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| OPS-01 | Config in repo, no deploy from uncommitted code | T1 | Build | todo | README deploys player web with `--commit-dirty=true` (line 183); media and translation workers are deployed by hand from a laptop | 2026-12-11 |
| OPS-02 | Pipeline runs checks before production | T1 | Ops | todo | CI on this branch failed on 2026-12-08 at the dependency audit, so lint, typecheck and tests never ran there. Locally on 2026-12-11: typecheck passes, `bun test` 3,222 pass and 3 fail. A manual production dispatch in `deploy.yml` skips CI | 2026-12-11 |
| OPS-03 | One-step rollback | T1 | Ops | todo | No rollback step in `deploy.yml`; no OTA in production; never rehearsed | 2026-12-11 |
| OPS-04 | Zero downtime, old client works | T2 | Build | todo (not checked) | | |
| OPS-05 | Feature flags | T2 | Build | todo (not checked) | | |
| OPS-06 | Domains and SSL renew | T1 | Ops | todo (not built) | Admin has no domain yet | 2026-12-11 |
| OPS-07 | CDN for static assets | T1 | Ops | platform | Cloudflare Workers and Pages | 2026-12-11 |
| OPS-08 | Cost alerts | T1 | Ops | todo (not built) | | |
| OPS-09 | Storage lifecycle rules | T2 | Ops | todo (not checked) | | |
| OPS-10 | Disaster recovery written | T2 | Ops | todo | Restore runbook only | 2026-12-11 |

### JOBS

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| JOBS-01 | Slow work in a queue | T2 | Build | todo (not checked) | | |
| JOBS-02 | Retries and dead letters | T2 | Build | todo (not checked) | | |
| JOBS-03 | Crons idempotent | T1 | Build | todo (not checked) | | |
| JOBS-04 | SPF, DKIM, DMARC, MX | T1 | Ops | todo (not built) | No production sender. Every sign-in depends on it | 2026-12-11 |
| JOBS-05 | Bounces and complaints | T2 | Build | todo (not built) | | |
| JOBS-06 | Emails render everywhere | T2 | Build | todo (not checked) | Templates in `supabase/templates` | |
| JOBS-07 | Turn off each notification type | T1 | Build | todo | One switch for all push (`apps/mobile/src/app/(app)/profile-notifications.tsx:1-6`). Email is the sign-in code only | 2026-12-11 |
| JOBS-08 | Push asked at a good moment | T1 | Design | done | Asked after an in-app explanation (`apps/mobile/src/lib/use-push-registration.tsx:17-22, 75`). Push bodies carry no personal data (`supabase/functions/_shared/push.ts:115-200`). Quiet hours not checked | 2026-12-11 |

### OBS

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| OBS-01 | Error tracking with source maps | T1 | Ops | todo | Mobile Sentry configured with PII off (`observability.ts:40`). Admin DSN and commit are not passed by `deploy.yml` (lines 75-87); workers upload no source maps; mobile release SHA is not set in the repo | 2026-12-11 |
| OBS-02 | Product analytics without personal data | T1 | Build | todo | No analytics SDK | 2026-12-11 |
| OBS-03 | Uptime checks | T1 | Ops | todo (not built) | | |
| OBS-04 | Structured logs | T2 | Build | done | Shared structured logger in `packages/shared/logger` | 2026-12-11 |
| OBS-05 | Alerts reach a human | T2 | Ops | todo (not built) | | |
| OBS-06 | Dashboards | T2 | Ops | todo (not built) | | |
| OBS-07 | Runbooks and postmortems | T2 | Ops | todo (not checked) | | |

### TEST

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| TEST-01 | Unit tests for business logic | T1 | Build | todo | 3,222 pass, 3 fail locally with the CI environment values: "no regular test file mocks a module", "the Phase 3 smoke flows prove their durable player outcomes", "the notification workspace has the same complete catalog in all five languages" | 2026-12-11 |
| TEST-02 | Two-user authorization tests | T1 | Build | done | pgTAP files `0030`, `0048`, `0091`, `0092`, `0143`, `0144`, `0145`, `0160`, `0176` (not run in this pass). Gaps for P1, P4, P5 | 2026-12-11 |
| TEST-03 | End-to-end tests for key flows | T1 | Build | todo | 22 Maestro flows in `.maestro/`; none for account deletion or the app lock; not run | 2026-12-11 |
| TEST-04 | Regression test per fixed bug | T1 | Build | todo (not checked) | | |
| TEST-05 | Third-party API tests | T2 | Build | todo (not checked) | | |
| TEST-06 | Load test | T2 | Ops | todo | | |
| TEST-07 | Production-like test data | T2 | Build | done | Seed and factories (`supabase/seed.sql`, `packages/shared/testing/factories.ts`) | 2026-12-11 |
| TEST-08 | Real old devices, slow networks | T1 | Build | todo | Real low-cost Android check still open | 2026-12-11 |

### UX

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| UX-01 | Empty, loading, error states | T1 | Build | todo (not checked) | | |
| UX-02 | Errors say what to do | T1 | Build | todo (not checked) | | |
| UX-03 | Forms keep input | T1 | Build | todo (not checked) | | |
| UX-04 | Slow networks | T1 | Build | todo (not checked) | Offline banner exists | |
| UX-05 | Back button and deep links | T1 | Build | todo (not checked) | | |
| UX-06 | Basic accessibility | T1 | Build | todo (not checked) | `docs/accessibility-conformance.md` exists; the CI accessibility job timed out on 2026-12-08 | 2026-12-11 |
| UX-07 | Strings externalized, RTL | T1 | Design | done | Five languages with RTL (`docs/adr/006-five-languages-rtl.md`), key check in CI (`qa:i18n-keys`). One catalog test fails (TEST-01) | 2026-12-11 |
| UX-08 | Undo for destructive actions | T2 | Build | todo (not checked) | | |

### MOB

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| MOB-01 | Old versions keep working, forced update | T1 | Design | todo | No minimum version or forced-update mechanism (searched) | 2026-12-11 |
| MOB-02 | OTA gated by runtime | T1 | Design | done | OTA is off in production builds; the staging variant uses a fingerprint runtime (`apps/mobile/app.config.ts:127-131`) | 2026-12-11 |
| MOB-03 | Store compliance check | T1 | Ops | todo | Not run. The App Store check applies when the iPhone build ships; the Play declarations are still open | 2026-12-11 |
| MOB-04 | Android parity | T1 | Build | todo | Fonts embedded at build (`app.json:82-123`); real device check open | 2026-12-11 |
| MOB-05 | Crash reporting with symbols | T1 | Ops | todo | Production profile lacks `SENTRY_DISABLE_AUTO_UPLOAD`, so the build needs an upload token in the EAS production environment (not checked) | 2026-12-11 |
| MOB-06 | Remote content and config known | T1 | Design | todo (not checked) | | |
| MOB-07 | Signing keys out of repo and uploads | T1 | Build | done | No keystores tracked; key files ignored (`apps/mobile/.gitignore:15-18, 31`). `google-services.json` is tracked client config | 2026-12-11 |
| MOB-08 | Dev menu | T2 | Build | done | `apps/mobile/src/app/dev-menu.tsx`, redirects in release (lines 29-35) | 2026-12-11 |
| MOB-09 | Deep links tested | T2 | Build | todo (not checked) | | |
| MOB-10 | Size and cold start budget | T2 | Build | todo (not checked) | | |

### WEB

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| WEB-01 | Core Web Vitals | T1 | Build | todo (not checked) | | |
| WEB-03 | Analytics verified live | T1 | Ops | n/a | The dashboard is a staff tool with no analytics by choice (no analytics package in `apps/admin`, not checked beyond that) | 2026-12-11 |
| WEB-04 | Forms spam protection | T1 | Build | todo (not checked) | | |

### CODE

| ID | Requirement | Tier | Phase | Status | Evidence or decision | Checked |
|---|---|---|---|---|---|---|
| CODE-01 | Every change reviewed | T1 | Ops | todo (not checked) | | |
| CODE-02 | Strict TypeScript and lint in CI | T1 | Ops | done | Steps in `ci.yml:31-35`; `bun run typecheck` passes locally on 2026-12-11. CI stops earlier at the audit (OPS-02) | 2026-12-11 |
| CODE-03 | Dead code deleted, big files split | T1 | Build | todo | Dead-code check in CI (`qa:deadcode`). 50 tracked source files over 500 lines, for example `apps/admin/src/components/onboarding/screen-board.tsx` (1,577) | 2026-12-11 |
| CODE-04 | README and CLAUDE.md | T1 | Build | done | `README.md`, `CLAUDE.md`; fresh-clone test not run | 2026-12-11 |
| CODE-05 | AI never weakens tests | T1 | Ops | todo (not checked) | | |
| CODE-06 | Agents least privilege | T1 | Ops | todo (not checked) | | |
| CODE-07 | Protected main branch | T2 | Ops | todo (not checked) | | |
| CODE-08 | Monthly upgrades | T2 | Ops | todo (not checked) | | |
| CODE-09 | Admin and support tooling | T2 | Build | done | Staff dashboard in `apps/admin` | 2026-12-11 |
| CODE-10 | Release notes | T2 | Ops | todo (not checked) | | |
| CODE-11 | Bus factor above one | T2 | Ops | todo (not checked) | | |
