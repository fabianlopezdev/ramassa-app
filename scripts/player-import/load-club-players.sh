#!/usr/bin/env bash
# Loads the club's players into production with the player import (RAPP-1068).
# Run it in your own Terminal: the tool asks for the sign-in codes there.
#
#   scripts/player-import/load-club-players.sh                       dry run of the club file
#   scripts/player-import/load-club-players.sh --apply               real run
#   scripts/player-import/load-club-players.sh --file PATH           another file
#   scripts/player-import/load-club-players.sh --emails a@x.com,b@y.org   only these addresses
#
# It reads the production publishable key from the live dashboard's own
# JavaScript (the same public value every visitor's browser gets), keeps it in
# a shell variable only, and checks it with one read that needs no sign-in.
# Then it asks for the administrator's address and runs the tool with the
# club mapping. LOAD_PLAYERS_SELFTEST=1 stops before the address question.

set -euo pipefail

readonly PROJECT_URL='https://zrmgtdhllnqgyushscwo.supabase.co'
readonly DASHBOARD_ORIGIN='https://app.ramassa.workers.dev'

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd "${script_dir}/../.." && pwd)"
mapping_file="${script_dir}/club/mapping-ramassa-inscripcions.json"
players_file="${HOME}/Downloads/Inscripcions - Full 1 (corregit).csv"
email_list=''
apply_flag=''

stop() {
  echo "load-club-players: $1" >&2
  exit 1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --file)
      [[ $# -ge 2 ]] || stop '--file needs a path'
      players_file="$2"
      shift 2
      ;;
    --emails)
      [[ $# -ge 2 ]] || stop '--emails needs a list of addresses'
      email_list="$2"
      shift 2
      ;;
    --apply)
      apply_flag='--apply'
      shift
      ;;
    *)
      stop "unknown option $1 (use --file PATH, --emails LIST, --apply)"
      ;;
  esac
done

[[ -f "${players_file}" ]] || stop "the players file is missing: ${players_file}"
[[ -f "${mapping_file}" ]] || stop "the club mapping is missing: ${mapping_file}"

# The publishable key: the dashboard's login page names its scripts under
# /assets/, and one of them holds the key. Only paths on the dashboard itself
# are followed.
login_page="$(curl --silent --show-error --fail --max-time 20 "${DASHBOARD_ORIGIN}/login")" ||
  stop "could not read ${DASHBOARD_ORIGIN}/login"
asset_paths="$(printf '%s' "${login_page}" | grep -oE '/assets/[A-Za-z0-9._-]+\.js' | sort -u || true)"
[[ -n "${asset_paths}" ]] || stop 'the login page names no /assets/*.js file'

found_keys=''
while IFS= read -r asset_path; do
  asset_keys="$(curl --silent --show-error --fail --max-time 20 "${DASHBOARD_ORIGIN}${asset_path}" |
    grep -oE 'sb_publishable_[A-Za-z0-9_-]+' || true)"
  if [[ -n "${asset_keys}" ]]; then
    found_keys="$(printf '%s\n%s\n' "${found_keys}" "${asset_keys}")"
  fi
done <<<"${asset_paths}"
distinct_keys="$(printf '%s\n' "${found_keys}" | grep -v '^$' | sort -u || true)"
key_count="$(printf '%s' "${distinct_keys}" | grep -c . || true)"
[[ "${key_count}" -eq 1 ]] ||
  stop "expected one publishable key in the dashboard's scripts, found ${key_count}"
publishable_key="${distinct_keys}"

# One harmless read that needs no sign-in. The key goes in a header read from a
# pipe, so it never shows on a command line.
settings_status="$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 20 \
  --header @<(printf 'apikey: %s\n' "${publishable_key}") \
  "${PROJECT_URL}/auth/v1/settings" || true)"
[[ "${settings_status}" == '200' ]] ||
  stop "the project did not accept the key (auth settings answered ${settings_status:-nothing})"

if [[ "${LOAD_PLAYERS_SELFTEST:-}" == '1' ]]; then
  # Counts only, read with the tool's own reader: rows with data and mapped columns.
  counts="$(cd "${repo_root}" && PLAYERS_FILE="${players_file}" MAPPING_FILE="${mapping_file}" bun --eval "
    const { readSheet } = await import('./scripts/player-import/lib/read-sheet.ts');
    const sheet = await readSheet(process.env.PLAYERS_FILE);
    const mapping = JSON.parse(await Bun.file(process.env.MAPPING_FILE).text());
    console.log(sheet.rows.length + ' ' + Object.keys(mapping.columns).length);
  ")" || stop 'could not count the rows of the file'
  read -r row_count column_count <<<"${counts}"
  echo "self-test ok: key found (${#publishable_key} characters), project answers 200, file has ${row_count} data rows, mapping has ${column_count} columns"
  exit 0
fi

read -r -p "Administrator's email (the account that signs in): " admin_email </dev/tty
[[ -n "${admin_email}" ]] || stop 'no address given'

export PLAYER_IMPORT_SUPABASE_URL="${PROJECT_URL}"
export PLAYER_IMPORT_PUBLISHABLE_KEY="${publishable_key}"

tool_args=("${players_file}" --mapping "${mapping_file}" --as "${admin_email}")
if [[ -n "${email_list}" ]]; then tool_args+=(--emails "${email_list}"); fi
if [[ -n "${apply_flag}" ]]; then tool_args+=("${apply_flag}"); fi

# The tool's prompts and output go straight to this terminal; its exit code is this script's.
cd "${repo_root}"
exec bun run scripts/player-import/run.ts "${tool_args[@]}"
