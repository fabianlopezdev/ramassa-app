# First production release runbook (RAPP-1052)

Goal: real players install the real Android app `com.ramassa.app` from the internal testing track of the club's own Google Play Console. Written 2026-12-11 on branch `chore/rapp-1052-build-config`.

Every step that deploys, builds, uploads or changes a remote account waits for Fabián's own yes. The column "Approves" says whose yes it needs. Nobody prints, pastes into chat or commits a value of a secret: set secrets from the terminal prompt only.

## State read on 2026-12-11

| Piece                                                        | State                                                                                                              |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| EAS production environment                                   | Empty: `bunx eas-cli env:list --environment production` says "No variables found for this environment."            |
| EAS remote version for `com.ramassa.app`                     | None yet. Every Android build on EAS so far is the staging package.                                                |
| Android upload keystore for `com.ramassa.app`                | Unknown. No build of that package exists, so EAS has probably never made one.                                      |
| Supabase production project                                  | Does not exist. `supabase projects list` shows only staging projects.                                              |
| Club Cloudflare account (`92646a56f7615d79c2a98e3b1733d414`) | No Workers, no R2 bucket (EU or default), no KV, no queue, no D1. Zone `ramassa.org` is `pending`.                 |
| Fabulous Apps Cloudflare account                             | Holds the staging Workers and an EU bucket called `ramassa-media-production`. Production must not use that bucket. |
| GitHub                                                       | No `production` environment. The repository secrets belong to the development setup.                               |

## Addresses after this runbook

All three are on the club's `ramassa` workers.dev subdomain (claimed on 2026-10-18, RAPP-79):

| Service     | Worker                           | Address                                                      |
| ----------- | -------------------------------- | ------------------------------------------------------------ |
| Dashboard   | `ramassa-admin`                  | `https://ramassa-admin.ramassa.workers.dev`                  |
| Media       | `ramassa-media-production`       | `https://ramassa-media-production.ramassa.workers.dev`       |
| Translation | `ramassa-translation-production` | `https://ramassa-translation-production.ramassa.workers.dev` |

`app.ramassa.org` comes later, once the zone is active (RAPP-69, RAPP-1025). The phone app stores the media address inside the build, so changing it later needs a new build.

## Step 0. Before anything

| #   | Action                                                                                                                                                                                                   | Approves                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| 0.1 | Merge this branch into the line the build is made from, and pick the exact commit for the release. Write its SHA in RAPP-1052.                                                                           | Fabián                           |
| 0.2 | Production Supabase project exists in the club's organization, migrations applied, Vault secrets set, Auth set up (RAPP-74, separate runbook from the database agent). Note its URL and publishable key. | Fabián (paid plan, club account) |
| 0.3 | A mail sender for the sign-in codes is configured on that project (RAPP-226). Without it no player can sign in.                                                                                          | Fabián, the club for DNS         |

## Step 1. Sign in to the club's Cloudflare account

`wrangler whoami` reaches two Fabulous Apps accounts and not the club's. All three production configs now pin `account_id` to the club's account, so wrangler refuses to deploy anywhere else.

```sh
bunx wrangler login          # choose the club's account in the browser
bunx wrangler whoami         # the club account id must be listed
```

If the club account still does not show, the owner creates an API token on the club's account (Workers Scripts Edit, Workers R2 Storage Edit, Account Settings Read) and exports it in the shell as `CLOUDFLARE_API_TOKEN` for the session. Approves: Fabián.

## Step 2. Media storage

| #   | Action                                                                                                                                                                        | Approves |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 2.1 | Create the EU bucket on the club's account                                                                                                                                    | Fabián   |
| 2.2 | Replace the placeholder origin in `workers/media/r2-cors.production.json` with the dashboard address, commit, and apply it                                                    | Fabián   |
| 2.3 | In the Cloudflare dashboard of the club's account, create an R2 API token limited to `ramassa-media-production`, Object Read and Write. Only the dashboard issues these keys. | Fabián   |

```sh
cd workers/media
CLOUDFLARE_ACCOUNT_ID=92646a56f7615d79c2a98e3b1733d414 bunx wrangler r2 bucket create ramassa-media-production --jurisdiction eu
# after replacing the placeholder origin with https://ramassa-admin.ramassa.workers.dev
CLOUDFLARE_ACCOUNT_ID=92646a56f7615d79c2a98e3b1733d414 bun run cors:production
```

## Step 3. Worker settings in the repo (a commit, no deploy)

Fill the empty production values, commit with `(RAPP-1052)`:

- `workers/media/wrangler.jsonc`, `env.production.vars`: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (public by design), `ALLOWED_ORIGINS` = `https://ramassa-admin.ramassa.workers.dev,ramassa://`.
- `workers/translation/wrangler.jsonc`, `env.production.vars`: the same three.

Approves: Fabián (review of the diff).

## Step 4. Deploy the two workers and set their secrets

```sh
cd workers/media
bun run deploy:production
bunx wrangler secret put R2_ACCESS_KEY_ID --env production
bunx wrangler secret put R2_SECRET_ACCESS_KEY --env production
bunx wrangler secret put SENTRY_DSN --env production          # optional, see decision on Sentry
bunx wrangler secret list --env production                    # names only

cd ../translation
bun run deploy:production
bunx wrangler secret put DEEPL_API_KEY --env production       # the club's DeepL key
bunx wrangler secret put SENTRY_DSN --env production          # optional
bunx wrangler secret list --env production
```

Approves: Fabián, once for each deploy and once for the secrets.

Smoke check: open each address; an unauthenticated request must be refused with a JSON error, never a stack trace.

## Step 5. EAS production environment (no build yet)

Run in `apps/mobile`. Leave out `--value`, so the CLI asks for it and the value stays out of the shell history. Use `--visibility sensitive` for the anon key so it stays readable by `env:exec` in step 6.

```sh
bunx eas-cli env:set --environment production --name EXPO_PUBLIC_SUPABASE_URL --visibility plaintext
bunx eas-cli env:set --environment production --name EXPO_PUBLIC_SUPABASE_ANON_KEY --visibility sensitive
bunx eas-cli env:set --environment production --name EXPO_PUBLIC_MEDIA_WORKER_URL --visibility plaintext
bunx eas-cli env:set --environment production --name EXPO_PUBLIC_TRANSLATION_WORKER_URL --visibility plaintext
bunx eas-cli env:set --environment production --name EXPO_PUBLIC_ORGANIZATION_SLUG --visibility plaintext
# Sentry, one of the two (decision below):
bunx eas-cli env:set --environment production --name SENTRY_DISABLE_AUTO_UPLOAD --visibility plaintext   # value true
bunx eas-cli env:set --environment production --name SENTRY_AUTH_TOKEN --visibility secret
# optional: EXPO_PUBLIC_SENTRY_DSN
bunx eas-cli env:list --environment production --format short | sed 's/=.*//'   # names only
```

Never create `EXPO_PUBLIC_TEST_SIGN_IN` or `APP_VARIANT` there. The build hook `apps/mobile/scripts/check-eas-build-env.ts` stops a production build that carries either one, that misses the Supabase or media address, or that points at the staging project, a local machine or plain http.

Approves: Fabián.

## Step 6. Deploy the dashboard

The dashboard bakes its addresses in at build time. Reuse the EAS production values so both apps point at the same services:

```sh
cd apps/mobile
bunx eas-cli env:exec production 'cd ../admin && CLOUDFLARE_ENV=production bunx vite build && bunx wrangler deploy'
```

The deploy goes to the club's account because `apps/admin/wrangler.jsonc` pins it in `env.production`. Approves: Fabián.

Then in the production Supabase project: Auth site URL and redirect URLs to `https://ramassa-admin.ramassa.workers.dev` (RAPP-74 runbook). Approves: Fabián.

Do not use the GitHub "Deploy" workflow with `production` yet: no `production` environment exists, so the run would fall back to the repository secrets, which belong to the development setup. See the decision on CI below.

## Step 7. Edge Functions on the production project

Deploy `send-push` by name only. `test-sign-in` is a staging tool and must never reach production; a bare `functions deploy` would ship it too.

```sh
bunx supabase functions deploy send-push --project-ref <production-ref>
bunx supabase secrets list --project-ref <production-ref>     # names and digests only
```

`EXPO_ACCESS_TOKEN` is needed only if push security is turned on for the Expo project. Never set `TEST_SIGN_IN_ENABLED` or `TEST_SIGN_IN_CODE` there. Approves: Fabián.

## Step 8. Android credentials on EAS

```sh
cd apps/mobile
bunx eas-cli credentials --platform android      # profile: production
```

- Keystore: if none exists, choose "Generate a new Android Keystore". EAS stores it, encrypted, on Expo's servers. With Play App Signing, Google holds the app signing key and this keystore is only the upload key. If it is ever lost, the Play Console can reset the upload key; the app keeps its identity.
- FCM V1 key for `com.ramassa.app`: check it is assigned (RAPP-978 records the key in the account; its assignment to the real package is not confirmed). Without it, notifications do not reach the real app.
- Google Service Account for submissions: none is configured (`submit.production` has no key path and none was found on EAS). Not needed for Monday.

Approves: Fabián.

## Step 9. The store build

```sh
cd apps/mobile
bunx eas-cli build --platform android --profile production
```

Run it interactively the first time so EAS can create the keystore. Output: an `.aab`, version 1.0.0, version code set by Expo (the remote counter starts at 1). The profile has no update channel and the app config has no update address, so the built app has `expo.modules.updates.ENABLED` set to `false`: no over-the-air update can reach it.

Approves: Fabián (an EAS build costs build minutes).

## Step 10. Play Console: the app record and the first upload (by hand)

| #    | Action                                                                                                                                                    | Approves |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 10.1 | Create app: name Ramassà, default language Catalan, App, Free, declarations on the form (RAPP-540)                                                        | Fabián   |
| 10.2 | Testing, Internal testing, Create new release. Accept Play App Signing with a Google-generated key. Upload the `.aab` downloaded from the EAS build page. | Fabián   |
| 10.3 | Release notes in Catalan, save, review, roll out to internal testing                                                                                      | Fabián   |

Google allows an internal test before the app setup is finished, up to 100 testers. The first link can take several hours to work.

## Step 11. Testers

| #    | Action                                                                                                                                                           | Approves         |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| 11.1 | Internal testing, Testers: create an email list with each player's Google account address (the club collects them; they never go into the repo or the vault)     | Fabián, the club |
| 11.2 | Copy the opt-in link and give it to the players at the session. Each player opens it signed in with the listed Google account, accepts, then installs from Play. | Fabián           |
| 11.3 | Staff create the players' accounts in the production dashboard, so the sign-in code reaches them (RAPP-1050)                                                     | The club         |

## Step 12. Check on a real phone

- Install from the opt-in link, sign in with an emailed code, accept notifications.
- A `push_tokens` row with platform `android` appears on the production project.
- A photo upload works (media worker and bucket).
- The home screen name is Ramassà, and the email step shows no "I already have a code" link.

Record the results in RAPP-1052.

## Production variables, by name

Checked on 2026-12-11 with `eas env:list`, `gh secret list` and `gh variable list`, and the club's Cloudflare account. "Missing" means it does not exist in that place today.

| Variable                                                                               | Used by                              | Set in                                           | Today                                                                                            |
| -------------------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `EXPO_PUBLIC_SUPABASE_URL`                                                             | phone app, dashboard                 | EAS production environment                       | Missing                                                                                          |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY`                                                        | phone app, dashboard                 | EAS production environment                       | Missing                                                                                          |
| `EXPO_PUBLIC_MEDIA_WORKER_URL`                                                         | phone app, dashboard                 | EAS production environment                       | Missing                                                                                          |
| `EXPO_PUBLIC_TRANSLATION_WORKER_URL`                                                   | phone app, dashboard (staff drafts)  | EAS production environment                       | Missing (optional)                                                                               |
| `EXPO_PUBLIC_ORGANIZATION_SLUG`                                                        | phone app, dashboard                 | EAS production environment                       | Missing (defaults to `ramassa`)                                                                  |
| `EXPO_PUBLIC_SENTRY_DSN`                                                               | phone app                            | EAS production environment                       | Missing (optional; reporting off without it)                                                     |
| `SENTRY_AUTH_TOKEN` or `SENTRY_DISABLE_AUTO_UPLOAD`                                    | phone app build                      | EAS production environment                       | Missing (one of the two)                                                                         |
| `EXPO_PUBLIC_COMMIT_SHA`                                                               | phone app (Sentry release)           | EAS production environment                       | Missing; nothing in the repo injects it (RAPP-68)                                                |
| `EXPO_PUBLIC_PLAYER_WEB_URL`                                                           | dashboard (player preview button)    | build shell or GitHub `production`               | Missing (optional)                                                                               |
| `VITE_SENTRY_DSN`, `VITE_COMMIT_SHA`                                                   | dashboard                            | build shell or GitHub `production`               | Missing (optional)                                                                               |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`                                        | dashboard and worker deploys from CI | GitHub `production` environment                  | Missing; the environment does not exist. Repository-level ones belong to the development account |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `ALLOWED_ORIGINS`                          | media worker, translation worker     | `wrangler.jsonc` production vars (public values) | Empty in the repo                                                                                |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`                                             | media worker                         | wrangler secret, `--env production`              | Missing; the Worker does not exist                                                               |
| `DEEPL_API_KEY`                                                                        | translation worker                   | wrangler secret, `--env production`              | Missing; the Worker does not exist                                                               |
| `SENTRY_DSN`                                                                           | media worker, translation worker     | wrangler secret, `--env production`              | Missing (optional)                                                                               |
| `EXPO_ACCESS_TOKEN`                                                                    | `send-push` Edge Function            | Supabase secret on the production project        | Missing (optional; only with Expo push security on); the project does not exist                  |
| `app_encryption_key`, `push_project_url`, `push_dispatch_secret`                       | database                             | Supabase Vault on the production project         | Missing; RAPP-74                                                                                 |
| `EXPO_PUBLIC_TEST_SIGN_IN`, `APP_VARIANT`, `TEST_SIGN_IN_ENABLED`, `TEST_SIGN_IN_CODE` | staging only                         | nowhere in production                            | Absent, and must stay absent                                                                     |
