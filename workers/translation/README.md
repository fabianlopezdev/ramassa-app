# `@ramassa/translation-worker`

This Cloudflare Worker turns staff-authored content into machine translation
drafts. It never publishes content. Every suggestion starts in `draft`, keeps
the original machine text for comparison, and must be reviewed and approved by
staff before a later content workflow can publish it.

## Route

| Method | Path                  | Purpose                                                            |
| ------ | --------------------- | ------------------------------------------------------------------ |
| POST   | `/translations`       | Generate review drafts for requested locales                       |
| POST   | `/forum-translations` | Translate waiting forum posts and answers (called by the database) |
| GET    | `/health`             | Liveness check                                                     |

The request body is `{ text, from, to }`, using the five supported language
codes: `ca`, `es`, `en`, `ar`, and `fa`. Text is limited to 10,000 characters,
targets must be unique, and the source cannot also be a target.

The caller sends a Supabase access token. The Worker verifies the JWT against
the project JWKS, loads the caller profile through RLS, allows only `staff` and
`admin`, then applies a Cloudflare rate limit keyed by organization and user.

## Forum posts and answers (RAPP-1038)

What players write in the forum is translated once, when it is written or
edited, into every other app language, and stored on the row. Readers never
call the Worker. The database calls `POST /forum-translations` through pg_net
with the header `x-forum-translation-secret`, and once a minute while a job is
due. The Worker keeps no copy of that secret: it passes it back to
`claim_forum_translation_jobs` and `record_forum_translation_results`, which
check it, and it answers `202` at once and does the work after the response.

The database needs two Vault secrets, set by hand on each project:
`forum_translation_secret` (32 to 256 characters) and `translation_worker_url`.
Without them nothing is sent and every reader sees the text as written.

## Providers

`TRANSLATION_PROVIDER` selects the adapter without changing app code:

- `mock`: deterministic and credential-free for local development and tests
- `deepl`: production default for all supported languages
- `claude`: Claude Haiku for all requested languages
- `hybrid`: DeepL by default, with explicitly configured fallback languages sent to Claude

DeepL now supports Catalan, Arabic, and Persian directly. The default therefore
uses one provider for all four Catalan targets. The hybrid adapter remains
available for quality experiments or future provider regressions.

Provider responses are validated before any draft is returned. Logs contain
the provider name, input and output units, target count, opaque actor IDs, and
estimated USD cost. Source text and translated text are never logged.

## Local development

Local configuration uses the deterministic mock and the dedicated port `8792`:

```bash
bun run translation:dev
```

This does not launch a mobile emulator, simulator, browser, or Supabase process.
Start local Supabase separately only when exercising real JWT authentication.

## Production setup

Set non-secret production values in `wrangler.jsonc`, then store secrets through
Wrangler:

```bash
bunx wrangler secret put DEEPL_API_KEY --env production --config workers/translation/wrangler.jsonc
bunx wrangler secret put SENTRY_DSN --env production --config workers/translation/wrangler.jsonc
```

For `claude` or `hybrid`, also set:

```bash
bunx wrangler secret put ANTHROPIC_API_KEY --env production --config workers/translation/wrangler.jsonc
```

Deploy with the commit SHA as the Sentry release:

```bash
bun run --cwd workers/translation deploy:production
```

After changing Worker bindings, regenerate the runtime declarations:

```bash
bun run --cwd workers/translation types
```

Provider references:

- [DeepL supported languages](https://developers.deepl.com/docs/getting-started/supported-languages)
- [DeepL translate API](https://developers.deepl.com/api-reference/translate/request-translation)
- [Anthropic Messages API](https://platform.claude.com/docs/en/api/messages/create)
- [Cloudflare rate limit bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
