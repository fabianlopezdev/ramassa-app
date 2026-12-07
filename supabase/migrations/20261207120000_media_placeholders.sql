-- Images show a blurhash while they load (RAPP-991).
--
-- One row per uploaded image, keyed by its media object key
-- (`<orgId>/<folder>/<uploaderId>/<year>/<month>/<random>.<ext>`, unique per
-- upload). The blurhash is a ~28 character string of about twelve average
-- colours: the apps decode it into a blurred stand-in that fills the image's
-- place until the real image arrives.
--
-- Hashes are written by the phone app on upload, by the dashboard the first
-- time it shows an image without one, and by the backfill script. All three
-- go through `record_media_placeholder`, which accepts a key only inside the
-- caller's organization and keeps the first hash written.
--
-- Reading needs the key itself: keys are random and only reach people who may
-- see the image, and a hash reveals a dozen average colours, so any member of
-- the organization may read the hash of a key she holds.

create table public.media_placeholders (
  object_key text primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- The key's third segment: erasing her removes her placeholders (trigger below).
  uploader_id uuid,
  blurhash text not null,
  width integer not null,
  height integer not null,
  created_at timestamptz not null default now(),
  constraint media_placeholders_blurhash_format
    check (blurhash ~ '^[0-9A-Za-z#$%*+,.:;=?@\[\]^_{|}~-]{6,120}$'),
  constraint media_placeholders_size check (
    width between 1 and 20000 and height between 1 and 20000
  )
);

comment on table public.media_placeholders is
  'Blurhash stand-ins for uploaded images, keyed by media object key (RAPP-991). Read and written only through media_placeholders_for() and record_media_placeholder().';

create index media_placeholders_uploader_idx
  on public.media_placeholders (org_id, uploader_id);

alter table public.media_placeholders enable row level security;
revoke all on table public.media_placeholders from public, anon, authenticated;

-- The organization and uploader a key names, or null when it is not a media key.
create or replace function private.media_key_owner(p_object_key text)
returns table (org_id uuid, uploader_id uuid)
language sql
immutable
set search_path = ''
as $$
  select
    case when split_part(p_object_key, '/', 1) ~ '^[0-9a-f-]{36}$'
      then split_part(p_object_key, '/', 1)::uuid end,
    case when split_part(p_object_key, '/', 3) ~ '^[0-9a-f-]{36}$'
      then split_part(p_object_key, '/', 3)::uuid end;
$$;

revoke all on function private.media_key_owner(text) from public, anon, authenticated;

create or replace function public.media_placeholders_for(p_object_keys text[])
returns table (object_key text, blurhash text, width integer, height integer)
language sql
stable
security definer
set search_path = ''
as $$
  select placeholder.object_key, placeholder.blurhash, placeholder.width, placeholder.height
    from public.media_placeholders as placeholder
   where placeholder.object_key = any (p_object_keys[1:200])
     and placeholder.org_id = (select public.current_org_id());
$$;

comment on function public.media_placeholders_for(text[]) is
  'The blurhash of each given media key in the caller''s organization (RAPP-991). At most 200 keys per call.';

revoke all on function public.media_placeholders_for(text[]) from public, anon;
grant execute on function public.media_placeholders_for(text[]) to authenticated, service_role;

create or replace function public.record_media_placeholder(
  p_object_key text,
  p_blurhash text,
  p_width integer,
  p_height integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  key_org uuid;
  key_uploader uuid;
  caller_org uuid := (select public.current_org_id());
begin
  select owner.org_id, owner.uploader_id into key_org, key_uploader
    from private.media_key_owner(p_object_key) as owner;

  -- The service role (backfill) may write any organization's keys; everyone
  -- else only her own organization's.
  if key_org is null
     or (auth.role() <> 'service_role' and key_org is distinct from caller_org) then
    raise exception 'MEDIA/PLACEHOLDER_KEY: not a media key of this organization';
  end if;

  insert into public.media_placeholders (object_key, org_id, uploader_id, blurhash, width, height)
  values (p_object_key, key_org, key_uploader, p_blurhash, p_width, p_height)
  on conflict (object_key) do nothing;
end;
$$;

comment on function public.record_media_placeholder(text, text, integer, integer) is
  'Stores the blurhash of one media key of the caller''s organization; the first hash written is kept (RAPP-991).';

revoke all on function public.record_media_placeholder(text, text, integer, integer) from public, anon;
grant execute on function public.record_media_placeholder(text, text, integer, integer)
  to authenticated, service_role;

-- Erasing a person (auth.users delete, cascading to profiles) removes the
-- placeholders of every image she uploaded, with the images themselves.
create or replace function private.forget_media_placeholders_of_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.media_placeholders as placeholder
   where placeholder.org_id = old.org_id
     and placeholder.uploader_id = old.id;
  return old;
end;
$$;

revoke all on function private.forget_media_placeholders_of_profile() from public, anon, authenticated;

create trigger profiles_forget_media_placeholders
  after delete on public.profiles
  for each row execute function private.forget_media_placeholders_of_profile();
