# First production release runbook (RAPP-1052)

Goal: real players install the real Android app `com.ramassa.app` from the internal testing track of the club's own Google Play Console (Route A, steps 0 to 12), or from a plain install link outside Google Play (Route B, its own section). Written 2026-12-11 on branch `chore/rapp-1052-build-config`.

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

If players already installed the app from the Route B link, read "Route B and the later move to Google Play" below before step 10.2. A Google-generated key means those players uninstall and install again from Play.
| 10.3 | Release notes in Catalan, save, review, roll out to internal testing | Fabián |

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

## Route B: install link outside Google Play

> [!IMPORTANT]
> Route B needs nothing from Google Play and nothing from the club's Play Console owner. No Play Console app, no tester list and no Google account per player. Players install the real app from a plain link.

Route A above is the Google Play route. Route B builds the same real app (`APP_VARIANT` unset, name Ramassà, package `com.ramassa.app`, the EAS production environment) as an APK with EAS internal distribution, the way the staging app is shared today. Added 2026-12-11 on branch `chore/rapp-1052-link-build`.

The build profile is `production-link` in `apps/mobile/eas.json`:

| Setting                       | Value        | Why                                                                                                  |
| ----------------------------- | ------------ | ---------------------------------------------------------------------------------------------------- |
| `distribution`                | `internal`   | EAS gives the build an install page and a direct APK address                                         |
| `environment`                 | `production` | the production Supabase project and the production workers                                           |
| `android.buildType`           | `apk`        | a phone installs an APK directly; an app bundle only installs through Google Play                    |
| `autoIncrement`               | `true`       | the version code comes from the same remote counter as the `production` profile (details below)      |
| `env.RAMASSA_UPDATES_CHANNEL` | `production` | over-the-air updates on, by the owner decision of 2026-12-11; see "Over-the-air updates for Route B" |

The build hook `apps/mobile/scripts/check-eas-build-env.ts` lists `production` and `production-link` as production builds (and treats any other profile whose name starts with `production` the same way). It refuses a `production-link` build that carries `EXPO_PUBLIC_TEST_SIGN_IN` or `APP_VARIANT`, that misses the Supabase address, the publishable key or the media address, that points at the staging project, a local machine or plain http, or that names an update channel other than `off` or `production`. It also refuses any build of the staging variant that carries a production address or the real app's update channel, whatever the profile is called.

### What must already be in place

| Piece                                                                                                                                                       | Where it comes from                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Production Supabase project with migrations, Vault secrets, Auth and the sign-in mail sender                                                                | Route A steps 0.2 and 0.3           |
| Media worker and translation worker deployed on the club's account with their secrets                                                                       | Route A steps 1 to 4                |
| EAS production environment with at least `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_MEDIA_WORKER_URL`, and the Sentry choice | Route A step 5. Empty on 2026-12-11 |
| Production dashboard deployed, so staff can create the players' accounts                                                                                    | Route A step 6 and step 11.3        |
| `send-push` on the production project, and the FCM V1 key assigned to `com.ramassa.app`                                                                     | Route A steps 7 and 8               |
| The join page of RAPP-1056 ready to take an Android install address                                                                                         | RAPP-1056                           |

The build hook stops the build when the EAS production environment misses a required value, so an incomplete step 5 costs one failed build and nothing else.

### Steps

Run in `apps/mobile`. Every step waits for the owner's yes.

| #   | Action                                                                                                                                                                                                                                                                                                                                                                                                                 | Approves               |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| B.1 | Updates are on for this build (owner decision of 2026-12-11, next section): `RAMASSA_UPDATES_CHANNEL` is `production` in the profile. Check the value before the build, because it is fixed into the build players install.                                                                                                                                                                                            | Fabián                 |
| B.2 | Credentials: `bunx eas-cli credentials --platform android`, profile `production-link`. If no keystore exists for `com.ramassa.app`, choose "Generate a new Android Keystore". Then choose `credentials.json`, "Download credentials from EAS to credentials.json", and keep the keystore and its passwords in the club's password manager. Delete the local copy; it never enters the repo or the vault.               | Fabián                 |
| B.3 | Build: `bunx eas-cli build --platform android --profile production-link`. Run it interactively the first time. The hook checks the environment before anything is installed. Output: an `.apk`, version 1.0.0, the next version code of the shared counter.                                                                                                                                                            | Fabián (build minutes) |
| B.4 | Find the link. The CLI prints the build page address when the build ends (`https://expo.dev/accounts/fabulous-apps/projects/ramassa/builds/<build id>`). That page shows an Install button and a QR code. The direct APK address is `artifacts.buildUrl` in `bunx eas-cli build:view <build id> --json`. `bunx eas-cli build:list --platform android --limit 3 --json` lists the newest builds with their expiry date. | none (reading)         |
| B.5 | Install it yourself on one Android phone from the link and run the Route A step 12 checks (sign in, notifications, photo upload, the name Ramassà).                                                                                                                                                                                                                                                                    | Fabián                 |
| B.6 | Give the address to the join page of RAPP-1056 as its Android install address. The build page address and the APK address both stop working when the build expires (next sections). For a link that lasts, download the APK from the build page and host it at an address the club owns; that is a separate upload or deploy and needs its own yes.                                                                    | Fabián                 |
| B.7 | Record the build id, version code, expiry date and the commit SHA in RAPP-1052.                                                                                                                                                                                                                                                                                                                                        | none                   |

Internal distribution build addresses open for anybody who has the address, unless the project setting "Unauthenticated access to internal builds" is turned off ([Expo, internal distribution](https://docs.expo.dev/build/internal-distribution/)). Leave it on for Route B: players have no Expo account. The app itself still needs an account that staff created.

A later fix without over-the-air updates is a new B.3 build. Players install the new APK from the new link over the old app. Android keeps the app's data because the package and the signing key match and the version code is higher ([Android, how app updates work](https://developer.android.com/google/play/app-updates)).

### Over-the-air updates for Route B

What the app does today, read in `apps/mobile/app.config.ts` and with `bunx expo config --type introspect` on 2026-12-11:

- Only the staging variant sets `updates.url` and the `fingerprint` runtime version policy, and only the `staging` profile has a channel (`staging`).
- The real app has no `updates.url`. Its Android manifest gets `expo.modules.updates.ENABLED` set to `false`, so no update can reach it. The `production` profile has no channel.

Decision of 2026-12-11: the owner chose (b), updates on, for the Route B build. The `production-link` profile in `apps/mobile/eas.json` carries `"RAMASSA_UPDATES_CHANNEL": "production"`. The two choices, set with that one line:

| Choice | The line                                  | What happens                                                                                                                                                                                                                                                                                                                                                   |
| ------ | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (a)    | `"RAMASSA_UPDATES_CHANNEL": "off"`        | The first prepared value. The built app is exactly the real app of app.json with updates off. Every fix is a new build and a new install link.                                                                                                                                                                                                                 |
| (b)    | `"RAMASSA_UPDATES_CHANNEL": "production"` | `app.config.ts` adds the EAS Update address, the request header `expo-channel-name: production` and the `fingerprint` runtime version. The manifest then has `expo.modules.updates.ENABLED` set to `true`, the update address and the channel header. A JavaScript fix can then reach installed phones without a reinstall, as long as no native code changed. |

Why (a) was prepared first: (b) changes the native configuration of the real app (the Android manifest entries above), and the update path has only ever run in the staging app. It needs no new native module, because `expo-updates` is already part of every build. The choice is fixed at build time: a phone with an (a) build never takes an update, and moving it to (b) means a new install. To turn updates off for a future Route B build, set the line back to `"off"` in the `production-link` profile and commit before that build. Phones that installed a (b) build keep taking updates until they install the new build.

Updates being on does not publish anything. Each published update is a separate step that needs the owner's yes each time. The first update also creates the `production` channel on Expo. The command must carry the same variable, so the update's runtime fingerprint matches the build:

```sh
cd apps/mobile
RAMASSA_UPDATES_CHANNEL=production bunx eas-cli update --channel production --environment production --platform android --message "<what changed>"
```

The build hook does not run for `eas update`. Check `bunx eas-cli env:list production --format short | sed 's/=.*//'` lists the production names before publishing. The `production` store profile keeps updates off; if the Play build should take updates too, it needs the same line in its own `env`, decided before its first build.

Sources: [Expo, EAS Update getting started](https://docs.expo.dev/eas-update/getting-started/) (`updates.requestHeaders` sets the channel), [Expo, runtime versions](https://docs.expo.dev/eas-update/runtime-versions/), [Expo, eas.json](https://docs.expo.dev/eas/json/).

### Signing

- The APK is signed with the Android keystore that EAS keeps for `com.ramassa.app` on Expo's servers. EAS creates it at the first build or in `eas credentials` when none exists ([Expo, internal distribution](https://docs.expo.dev/build/internal-distribution/): "Expo Build will generate a new Android keystore"; [Expo, app credentials](https://docs.expo.dev/app-signing/app-credentials/)).
- EAS looks Android credentials up by account, project and application identifier, and uses the default build credentials. So `production` and `production-link` sign with the same keystore. Read in the eas-cli 28.2.0 source (`credentials/android/actions/BuildCredentialsUtils.js`); the Expo docs do not state it.
- The staging app `com.ramassa.app.staging` has its own keystore and plays no part here.
- Back up the keystore (step B.2). Without it no later APK or Play upload can update the phones that installed Route B.

### Version codes

`cli.appVersionSource` is `remote`, and eas-cli keeps one counter per application identifier (read in the eas-cli 28.2.0 source, `build/android/version.js`: the latest version is looked up by project, platform and application identifier). Both production profiles build `com.ramassa.app`, so they raise the same counter: every Route B build and every Play build gets a higher code than the one before. On 2026-12-11 `bunx eas-cli build:version:get -p android -e production` returned no value, so the first build starts the counter from the project (1). This matters for the move to Play: Google Play only updates an installed app when the Play version code is higher ([Android, how app updates work](https://developer.android.com/google/play/app-updates)).

### Route B and the later move to Google Play

Android accepts an update only when the application id matches, the signing certificate matches (or carries a valid proof of rotation), and the version code is the same or higher. Otherwise the player uninstalls first, which deletes the app's data on the phone. Google Play applies the same certificate rule ([Android, how app updates work](https://developer.android.com/google/play/app-updates)). The player's account and club data live on the server, so after a reinstall they sign in again with an emailed code.

With Play App Signing, Google signs the APKs it delivers with the app signing key ([Play Console Help, use Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756)). So:

- **Google-generated app signing key (the default, Route A step 10.2):** the Play version is signed with a key the Route B APK does not have. Phones with the Route B app cannot update in place. Each player uninstalls and installs again from Play.
- **The EAS keystore's key as the app signing key:** the Play version is signed with the same key as the Route B APK, so the update in place is possible.

What keeps the in-place update possible, at app creation in the Play Console, before the first bundle is uploaded:

1. Download the keystore from EAS (step B.2).
2. In the new app: Protected with Play, Play Store distribution, Go to Play app signing (or Play Store protection, Manage Play app signing). Choose **Change key**, then **provide a copy of your app signing key**, and follow Google's PEPK tool instructions with the downloaded keystore.
3. Do this before any release reaches the open testing or production track. Google allows changing the default key only until then ([Play Console Help](https://support.google.com/googleplay/android-developer/answer/9842756)). Doing it before the first upload is the safe moment.
4. Keep the shared version code counter, so the Play version code is higher than every Route B build.

Then each player opens the Play listing once and taps the button there. A Route B install is not part of the player's Play library, so Play does not update it on its own until the player has installed or updated it from Play once ([Android, how app updates work](https://developer.android.com/google/play/app-updates), "Part of user's library").

Open points on this path:

- Google recommends a different upload key from the app signing key. EAS signs both profiles with the one keystore of `com.ramassa.app`. Whether the Play Console accepts upload bundles signed with the app signing key itself, or how to give the `production` profile a second keystore while `production-link` keeps the first, is unknown.
- New Play apps are enrolled in "quantum-ready, hybrid signing" by default. How that applies when the developer provides the app signing key, and how phones on Android 17 or later treat an update from a classical-key APK, is unknown.

### Expiry of the link and the build

- Every Android build of this project on EAS so far carries an expiry date 14 days after it was created (`bunx eas-cli build:list` on 2026-12-11: the staging build of 2026-12-01 expires 2026-12-15). After that date the build page and the APK address stop serving the file. Expo's docs do not state the period or whether it depends on the plan.
- An installed app keeps running after the link expires: the APK is installed on the phone, and nothing in the built app reads the build page or the artifact. No Expo or Android page states this outright.
- A player who needs the app after expiry needs a new link (a new build, or the APK hosted at an address the club owns, step B.6).

### What a player sees on Android

For a one-page player instruction:

1. Open the link on the Android phone, in Chrome. Tap the install button. The phone downloads a file called something like `ramassa.apk`. Chrome may warn that the file can harm the device; tap to keep or download it.
2. Open the downloaded file from the notification or from Downloads.
3. The first time, Android says Chrome is not allowed to install unknown apps. Tap **Settings**, turn on **Allow from this source**, and go back. On Android 8 and later this permission is given per app, in "Install unknown apps" ([Android, alternative distribution](https://developer.android.com/distribute/marketing-tools/alternative-distribution)).
4. Tap **Install**.
5. Google Play Protect may ask to scan an app it has not seen before. Tap to scan, then install. It sends the app's details to Google and then says whether the app looks safe ([Google Play Help, Play Protect](https://support.google.com/googleplay/answer/2812853)).
6. Tap **Open**. The home screen shows Ramassà.
7. Optional: turn **Allow from this source** off again for Chrome.

The exact wording of the Chrome and Play Protect screens differs between phones and Android versions; the screens were not captured for this runbook. Some mobile networks block installs from unknown sources ([Android, alternative distribution](https://developer.android.com/distribute/marketing-tools/alternative-distribution)).

### Android developer verification (later)

Google requires apps installed outside Google Play on certified Android phones to come from a verified developer. It took effect on 2026-09-30 in Indonesia, Singapore and Thailand and expands worldwide in 2027 ([Android Developer Console Help, developer verification](https://support.google.com/android-developer-console/answer/16561738)). Spain and Andorra are not in the first group. Before the worldwide date, either the club's developer identity and `com.ramassa.app` are registered, or players have moved to Google Play. The exact 2027 date for Spain and Andorra, and what happens to apps already installed, are unknown.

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
