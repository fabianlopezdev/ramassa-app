/**
 * Player import (RAPP-1068). See README.md next to this file.
 *
 *   bun run player-import <players.xlsx|.csv> --mapping <mapping.json> --as <team member email>
 *   bun run player-import <players.xlsx|.csv> --mapping <mapping.json> --as <email> --apply
 *
 * Flags:
 *   --apply              create the invitations (without it: a dry run that writes nothing)
 *   --emails <list>      load only the rows whose address is in this comma separated list
 *   --sheet <name>       the workbook sheet to read (default: the first)
 *   --url <url>          the Supabase project URL (default: PLAYER_IMPORT_SUPABASE_URL, else local)
 *   --key <key>          its publishable key (default: PLAYER_IMPORT_PUBLISHABLE_KEY, else local)
 *   --result <file>      where the real run writes its counts (default ./player-import-result-<time>.json)
 *
 * The output holds row numbers, counts, column names and question names only.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { parseEmailList, selectRowsByEmail } from './lib/emails';
import { loadInvites } from './lib/load';
import {
  fileHeaderFor,
  ignoredHeaders,
  parseMappingFile,
  resolveMapping,
  type MappingProblem,
} from './lib/mapping';
import { planImport } from './lib/plan';
import { readSheet } from './lib/read-sheet';
import {
  emailSelectionLines,
  mappingLines,
  planLines,
  problemLines,
  rateLimitLines,
  resultLines,
  resultSummary,
  seasonalFieldIds,
  skippedColumnLines,
} from './lib/report';
import {
  connect,
  hasCurrentSeason,
  inviteWriter,
  readCatalog,
  readExistingInvites,
  readPermissions,
  signInAsTeamMember,
} from './lib/session';

/** The local stack's address and publishable key: public by design (see scripts/qa-web/session.ts). */
const LOCAL_URL = 'http://127.0.0.1:54321';
const LOCAL_PUBLISHABLE_KEY = 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';

interface Options {
  readonly file: string;
  readonly mapping: string;
  readonly signInAs: string;
  readonly apply: boolean;
  readonly sheet: string | undefined;
  /** Only these addresses, normalized; undefined loads every row. */
  readonly emails: readonly string[] | undefined;
  readonly url: string;
  readonly key: string;
  readonly result: string;
}

function fail(message: string): never {
  console.error(`player-import: ${message}`);
  process.exit(1);
}

function parseArgs(argv: readonly string[]): Options {
  const positional: string[] = [];
  const values = new Map<string, string>();
  let apply = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] as string;
    if (arg === '--apply') apply = true;
    else if (
      ['--mapping', '--as', '--emails', '--sheet', '--url', '--key', '--result'].includes(arg)
    ) {
      const value = argv[index + 1];
      if (value === undefined) fail(`${arg} needs a value`);
      values.set(arg, value);
      index += 1;
    } else if (arg.startsWith('--')) fail(`unknown flag ${arg}`);
    else positional.push(arg);
  }
  const [file] = positional;
  const mapping = values.get('--mapping');
  const signInAs = values.get('--as');
  if (file === undefined || mapping === undefined || signInAs === undefined) {
    fail(
      'usage: run.ts <players.xlsx|.csv> --mapping <mapping.json> --as <team member email> [--emails a@x.com,b@y.org] [--apply]',
    );
  }
  const emailList = values.get('--emails');
  const emails = emailList === undefined ? undefined : parseEmailList(emailList);
  if (emails !== undefined && emails.length === 0) fail('--emails holds no address');
  return {
    file,
    mapping,
    signInAs,
    apply,
    sheet: values.get('--sheet'),
    emails,
    url: values.get('--url') ?? process.env.PLAYER_IMPORT_SUPABASE_URL ?? LOCAL_URL,
    key: values.get('--key') ?? process.env.PLAYER_IMPORT_PUBLISHABLE_KEY ?? LOCAL_PUBLISHABLE_KEY,
    result:
      values.get('--result') ??
      `player-import-result-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const lines = createInterface({ input: process.stdin, output: process.stdout, terminal: false });
  const ask = async (question: string) => {
    process.stdout.write(question);
    return lines.question('');
  };

  // Everything that needs no database first, so a broken file fails fast.
  const mapping = parseMappingFile(JSON.parse(await readFile(options.mapping, 'utf8')));
  const sheet = await readSheet(options.file, options.sheet);
  const host = new URL(options.url).host;
  console.log(`${options.apply ? 'REAL RUN' : 'Dry run (writes nothing)'} against ${host}`);

  // `--emails`: only the rows whose address is listed, chosen before signing in.
  let rows = sheet.rows;
  if (options.emails !== undefined) {
    const emailHeader =
      fileHeaderFor(mapping, sheet.headers, 'email') ??
      fail('--emails needs the column the mapping loads as "email", and the file has none');
    const selection = selectRowsByEmail(sheet.rows, emailHeader, options.emails);
    console.log(emailSelectionLines(selection, sheet.rows.length).join('\n'));
    rows = selection.rows;
  }

  const client = connect(options.url, options.key);
  await signInAsTeamMember(client, options.signInAs, ask);

  const catalog = await readCatalog(client);
  const layout =
    catalog.layout ?? fail('the onboarding catalog has no fields (is the organization set up?)');
  const systemFields = catalog.systemFields ?? new Map();
  const [permissions, existing, seasonIsCurrent] = await Promise.all([
    readPermissions(client, catalog),
    readExistingInvites(client),
    hasCurrentSeason(client),
  ]);

  const resolved = resolveMapping(mapping, sheet.headers, layout, permissions);
  const seasonal = seasonalFieldIds(layout);
  const seasonProblems: MappingProblem[] = seasonIsCurrent
    ? []
    : resolved.columns
        .filter((column) => column.kind === 'field' && seasonal.has(column.field.id))
        .map((column) => ({
          code: 'needs-current-season',
          subject: column.header,
          detail: 'answered per season, and the organization has no current season',
        }));
  const problems = [...resolved.problems, ...seasonProblems];
  const ignored = ignoredHeaders(mapping, sheet.headers);
  const plan = planImport(rows, resolved.columns, systemFields, existing);

  console.log(
    [
      ...mappingLines(resolved.columns, ignored, layout),
      ...skippedColumnLines(resolved.skipped),
      ...problemLines(problems),
      ...planLines(plan),
      ...rateLimitLines(plan.invites.length),
      'Questions: none set to Ask or Don\'t ask ("Només el que falta"); her onboarding asks what has no answer.',
    ].join('\n'),
  );

  if (!options.apply) {
    await client.auth.signOut();
    lines.close();
    process.exit(problems.length > 0 ? 1 : 0);
  }
  if (problems.length > 0) fail('nothing was created: fix the problems above first');
  if (plan.invites.length > 0) {
    const typed = (
      await ask(
        `Type ${plan.invites.length} to create ${plan.invites.length} invitations in ${host}: `,
      )
    ).trim();
    if (typed !== String(plan.invites.length)) fail('not confirmed; nothing was created');
  }

  const startedAt = new Date();
  const result = await loadInvites(plan.invites, inviteWriter(client), (rowNumber, outcome) =>
    console.log(`  row ${rowNumber}: ${outcome}`),
  );
  const summary = resultSummary(plan, result, startedAt, new Date());
  await writeFile(options.result, `${JSON.stringify(summary, null, 2)}\n`);
  console.log([...resultLines(summary, result), `Counts written to ${options.result}`].join('\n'));
  await client.auth.signOut();
  lines.close();
  process.exit(result.stopped === null ? 0 : 1);
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : 'stopped on an unknown error');
});
