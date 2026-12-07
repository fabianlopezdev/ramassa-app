/**
 * Backfills a blurhash for every uploaded image that has none (RAPP-991).
 *
 *   bun run media-placeholders:backfill -- --bucket ramassa-media-staging --account <cloudflare account id>
 *   (add --dry-run to hash without storing)
 *
 * `--account` names the Cloudflare account that holds the bucket. Without it,
 * wrangler stops to ask when the signed-in user can see more than one.
 *
 * Run it from a checkout whose Supabase link points at the same project as the
 * bucket (staging: this worktree; production: only at release, from a checkout
 * linked to production, with wrangler signed in to the client's account).
 *
 * 1. Finds every media key in the database: any text or JSON value in the
 *    public schema shaped `<orgId>/<folder>/<uploaderId>/.../<name>.<jpg|png|webp>`.
 * 2. Skips keys that already have a hash.
 * 3. Downloads each object from R2 with wrangler, shrinks it with sharp, and
 *    hashes it with the shared encoder, the same way the apps do.
 * 4. Inserts all hashes in one statement; a key hashed meanwhile is kept.
 *
 * It is safe to run again: it only ever adds hashes that are missing.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  encodeMediaPlaceholder,
  placeholderSampleSize,
} from '../../packages/shared/media-placeholders';

const MEDIA_KEY_PATTERN =
  '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-z-]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9/_.-]+[.](?:jpe?g|png|webp)';

interface Options {
  readonly bucket: string;
  readonly account: string | undefined;
  readonly jurisdiction: string;
  readonly dryRun: boolean;
}

function parseOptions(argv: readonly string[]): Options {
  const value = (name: string) => {
    const at = argv.indexOf(name);
    return at === -1 ? undefined : argv[at + 1];
  };
  const bucket = value('--bucket');
  if (bucket === undefined)
    throw new Error('Pass --bucket <r2 bucket>, for example ramassa-media-staging');
  return {
    bucket,
    account: value('--account'),
    jurisdiction: value('--jurisdiction') ?? 'eu',
    dryRun: argv.includes('--dry-run'),
  };
}

async function run(
  command: readonly string[],
  env: Record<string, string | undefined> = {},
): Promise<string> {
  const child = Bun.spawn([...command], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, ...env },
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`${command.slice(0, 4).join(' ')} failed: ${stderr.trim()}`);
  return stdout;
}

/** Runs SQL on the linked project and returns its rows. */
async function query<Row>(sql: string): Promise<Row[]> {
  const output = await run([
    'bunx',
    'supabase',
    'db',
    'query',
    '--linked',
    '--output',
    'json',
    sql,
  ]);
  const parsed = JSON.parse(output.slice(output.indexOf('{'))) as { rows?: Row[] };
  return parsed.rows ?? [];
}

const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;

async function mediaKeysWithoutHash(): Promise<string[]> {
  const columns = await query<{ table_name: string; column_name: string }>(`
    select c.table_name, c.column_name
      from information_schema.columns c
      join information_schema.tables t
        on t.table_schema = c.table_schema and t.table_name = c.table_name
     where c.table_schema = 'public'
       and t.table_type = 'BASE TABLE'
       and c.table_name <> 'media_placeholders'
       and c.data_type in ('text', 'character varying', 'jsonb', 'json', 'ARRAY')`);
  const pattern = literal(MEDIA_KEY_PATTERN);
  const scans = columns.map(
    ({ table_name, column_name }) =>
      `select (regexp_matches(${`"${column_name}"`}::text, ${pattern}, 'g'))[1] as object_key
         from public."${table_name}" where "${column_name}"::text ~ ${pattern}`,
  );
  if (scans.length === 0) return [];
  const rows = await query<{ object_key: string }>(`
    with found as (${scans.join('\n union all\n')})
    select distinct found.object_key
      from found
     where not exists (
       select 1 from public.media_placeholders p where p.object_key = found.object_key)
     order by 1`);
  return rows.map((row) => row.object_key);
}

async function hashObject(
  options: Options,
  folder: string,
  objectKey: string,
): Promise<{ blurhash: string; width: number; height: number } | null> {
  const file = join(folder, 'object');
  try {
    await run(
      [
        'bunx',
        'wrangler',
        'r2',
        'object',
        'get',
        `${options.bucket}/${objectKey}`,
        '--remote',
        '--jurisdiction',
        options.jurisdiction,
        '--file',
        file,
      ],
      { CLOUDFLARE_ACCOUNT_ID: options.account },
    );
  } catch (error) {
    // Referenced but not stored (seed text, a deleted object). Any other error
    // (sign-in, account choice, network) stops the run so it is never counted
    // as missing.
    if (error instanceof Error && error.message.includes('The specified key does not exist')) {
      return null;
    }
    throw error;
  }
  const image = sharp(file).rotate(); // EXIF orientation, as the apps show it.
  const { width = 0, height = 0, orientation } = await image.metadata();
  const [shownWidth, shownHeight] = (orientation ?? 1) >= 5 ? [height, width] : [width, height];
  if (shownWidth === 0 || shownHeight === 0) return null;
  const sample = placeholderSampleSize(shownWidth, shownHeight);
  const pixels = await image
    .resize(sample.width, sample.height, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer();
  return {
    blurhash: encodeMediaPlaceholder(new Uint8ClampedArray(pixels), sample.width, sample.height),
    width: shownWidth,
    height: shownHeight,
  };
}

async function main(): Promise<void> {
  const options = parseOptions(Bun.argv.slice(2));
  const keys = await mediaKeysWithoutHash();
  console.log(`${keys.length} image keys have no blurhash.`);
  const folder = await mkdtemp(join(tmpdir(), 'media-placeholders-'));
  const values: string[] = [];
  let missing = 0;
  try {
    for (const [index, key] of keys.entries()) {
      const placeholder = await hashObject(options, folder, key);
      if (placeholder === null) {
        missing += 1;
        continue;
      }
      values.push(
        `(${literal(key)}, ${literal(placeholder.blurhash)}, ${placeholder.width}, ${placeholder.height})`,
      );
      if ((index + 1) % 10 === 0) console.log(`  ${index + 1} / ${keys.length}`);
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
  console.log(`${values.length} hashed, ${missing} not found in ${options.bucket}.`);
  if (options.dryRun || values.length === 0) return;
  const inserted = await query<{ count: number }>(`
    with incoming (object_key, blurhash, width, height) as (values ${values.join(',\n')}),
    added as (
      insert into public.media_placeholders (object_key, org_id, uploader_id, blurhash, width, height)
      select incoming.object_key, owner.org_id, owner.uploader_id, incoming.blurhash, incoming.width, incoming.height
        from incoming
        cross join lateral private.media_key_owner(incoming.object_key) as owner
       where owner.org_id is not null
         and exists (select 1 from public.organizations o where o.id = owner.org_id)
      on conflict (object_key) do nothing
      returning 1)
    select count(*)::int as count from added`);
  console.log(`${inserted[0]?.count ?? 0} blurhashes stored.`);
}

await main();
