# Player import (RAPP-1068)

The club sends a list of its players (Excel or CSV) with what it already knows of each one. This tool
creates one invitation per player with those answers already saved, so her onboarding in the phone app
asks only what is still missing.

For each row it does what a team member does in the dashboard: "Convida una participant" with her
name, address and entity, "Completa ara el que ja saps d'ella", and the question preset "Només el que
falta" (every question on Auto, so a question with an answer is not asked). It writes nothing itself:
every change goes through the database function the dashboard calls.

## Commands

From the repository root. Without `--apply` nothing is written (a dry run).

```sh
# Dry run: counts, refused rows and why, the column-to-question list
bun run player-import players.xlsx --mapping mapping.json --as team.member@example.org \
  --url https://<project>.supabase.co --key <publishable key>

# Real run: the same command with --apply; it asks you to type the number of invitations first
bun run player-import players.xlsx --mapping mapping.json --as team.member@example.org \
  --url https://<project>.supabase.co --key <publishable key> --apply
```

| Flag               | What it does                                                                                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--mapping <file>` | The mapping file (below). Required.                                                                                                                                                             |
| `--as <email>`     | The team member who signs in. Required.                                                                                                                                                         |
| `--apply`          | Creates the invitations. Without it, a dry run.                                                                                                                                                 |
| `--sheet <name>`   | The workbook sheet to read. Default: the first one.                                                                                                                                             |
| `--url`, `--key`   | The Supabase project URL and its publishable key (the public values the dashboard build uses). Default: `PLAYER_IMPORT_SUPABASE_URL` and `PLAYER_IMPORT_PUBLISHABLE_KEY`, else the local stack. |
| `--result <file>`  | Where the real run writes its counts. Default `./player-import-result-<time>.json`.                                                                                                             |

Try it on the local stack (`bunx supabase start`) with the made-up players in `examples/`:

```sh
bun run player-import scripts/player-import/examples/invented-players.csv \
  --mapping scripts/player-import/examples/mapping.example.json --as <a seeded admin address>
```

## How it signs in

The tool signs in as one team member exactly as the dashboard does: it asks for the code sent to her
email, then the code of her authenticator app. Only that session reaches the second factor level that
the database's permission check (`public.has_permission`) requires, so every function checks her
permissions as it does for her clicks. The tool uses no password, no service key and no database
connection.

Before a load, the team member who runs it needs:

- an active staff or admin account in the organization, with `participants.invite` and
  `participants.view_personal`, plus `participants.view_sensitive` when a column fills a Sensitive
  question (and a question's own extra permission, such as `participants.view_health`);
- her authenticator set up: she signs in to the dashboard once first.

Supabase sends at most one sign-in email per address per minute, so wait a minute between two runs.

## What each row does

One call per row, `public.create_participant_invite(payload)`, in one transaction: her empty account,
the invitation (open 30 days), her profile with role `invited`, her answers through
`private.apply_profile_prefill` and `private.write_field_answers` (recorded as given by the team member,
Sensitive answers stored encrypted), and the `invite.create` line of the audit list. A refusal leaves
nothing behind. The payload is the dashboard's own (`buildCreateParticipantInvitePayload`, with her
entity also as her answer to the entity question) plus her answers by field. It carries no
`question_states`, which is what "Només el que falta" sends.

Reads, before anything is written: `intake_catalog` (her record's questions), `has_permission`, the
`invites` list and the current season.

## The mapping file

Every column of the file is named, the ones not loaded as `"ignore"`. Column names match without
regard to case.

```json
{
  "columns": {
    "Nom": "first_name",
    "Cognoms": "last_name",
    "Correu": "email",
    "Entitat": "reference_entity",
    "Temporades": "season_number",
    "Talla": { "field": "clothing_size", "values": { "Talla mitjana": "M" } },
    "Data de naixement": { "field": "date_of_birth", "dateOrder": "DMY" },
    "Necessitats": { "field": "specific_needs", "separator": ";" },
    "Observacions": "ignore"
  }
}
```

- `first_name`, `last_name`, `email` are required. `reference_entity` is her entity, `season_number`
  her season count (1 to 5).
- `{ "field": ... }` is her answer to one question, by its key (`clothing_size`, `date_of_birth`,
  `phone`...) or, for a question the club created, by its id. The dry run lists every mapped question
  with its type and privacy level.
- `values` turns the club's words into the app's; `separator` (default `;`) splits several choices or
  list items in one cell; `dateOrder` (`DMY` default, `MDY`, `YMD`) reads dates written with slashes.

What it can fill: short and long text, yes/no, yes/no/maybe, one choice, several choices, searchable
choice (a choice by its key, its label in any language, or its id), number, date, phone (a Spanish
number without +34 gets it), email, list of items, country and municipality (by name in any of the
app's languages). Sensitive questions too, stored encrypted by the database. It cannot fill a file
question (hers to give), her first and last name as questions (they come from the name columns), or
a survey question.

## What it refuses

The whole load stops on: a column the mapping does not name, a mapped column missing from the file,
a required column missing, two columns for one question, an unknown question, a question the team
member may not answer, and a per-season question when the organization has no current season.

A row is refused (and the others still load) for: no valid address, a missing name, an address on
more than one row, an address already invited or already joined, a value outside a question's
choices, a value the question does not accept, a follow-up answer without the answer that opens it,
and cells past the last named column (usually a separator inside an unquoted CSV cell).

The real run stops at the first unexpected database error; that row is not created and nothing after
it is tried.

## Running it twice

Safe. A row whose address already has an invitation is skipped and counted, and so is an address
that belongs to an account without an invitation (the database refuses it; the dry run cannot see
those). The database allows 30 invitations per team member per hour: the real run stops cleanly at
that ceiling, and the same command an hour later continues where it stopped.

## Keep in mind

- An invitation stays open 30 days. The nightly job removes a profile still `invited` whose
  invitation has expired, with her answers. Load close to the day players get the app, or renew the
  invitations from the dashboard.
- The output holds row numbers, counts, column names and question names only, never a name, an
  address or an answer.
