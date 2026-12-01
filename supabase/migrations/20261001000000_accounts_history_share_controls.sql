 create extension if not exists pgcrypto with schema extensions;

create table if not exists public.cloud_notes (
  owner_id uuid not null references auth.users(id) on delete cascade,
  note_id text not null,
  note_data jsonb not null check (
    jsonb_typeof(note_data) = 'object'
    and note_data->>'id' = note_id
    and char_length(coalesce(note_data->>'title', '')) <= 500
    and char_length(coalesce(note_data->>'body', '')) <= 200000
    and char_length(coalesce(note_data->>'tag', '')) <= 200
  ),
  updated_at timestamptz not null,
  primary key (owner_id, note_id)
);

alter table public.cloud_notes enable row level security;
revoke all on table public.cloud_notes from anon, authenticated;
grant select, insert, update, delete on table public.cloud_notes to authenticated;

drop policy if exists "Owners can read their cloud notes" on public.cloud_notes;
create policy "Owners can read their cloud notes"
  on public.cloud_notes for select to authenticated
  using ((select auth.uid()) = owner_id);
drop policy if exists "Owners can add their cloud notes" on public.cloud_notes;
create policy "Owners can add their cloud notes"
  on public.cloud_notes for insert to authenticated
  with check ((select auth.uid()) = owner_id);
drop policy if exists "Owners can update their cloud notes" on public.cloud_notes;
create policy "Owners can update their cloud notes"
  on public.cloud_notes for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
drop policy if exists "Owners can remove their cloud notes" on public.cloud_notes;
create policy "Owners can remove their cloud notes"
  on public.cloud_notes for delete to authenticated
  using ((select auth.uid()) = owner_id);

create table if not exists public.cloud_note_tombstones (
  owner_id uuid not null references auth.users(id) on delete cascade,
  note_id text not null,
  deleted_at timestamptz not null,
  primary key (owner_id, note_id)
);

alter table public.cloud_note_tombstones enable row level security;
revoke all on table public.cloud_note_tombstones from anon, authenticated;
grant select, insert, update on table public.cloud_note_tombstones to authenticated;
drop policy if exists "Owners can read their note deletions" on public.cloud_note_tombstones;
create policy "Owners can read their note deletions"
  on public.cloud_note_tombstones for select to authenticated
  using ((select auth.uid()) = owner_id);
drop policy if exists "Owners can record their note deletions" on public.cloud_note_tombstones;
create policy "Owners can record their note deletions"
  on public.cloud_note_tombstones for insert to authenticated
  with check ((select auth.uid()) = owner_id);
drop policy if exists "Owners can update their note deletions" on public.cloud_note_tombstones;
create policy "Owners can update their note deletions"
  on public.cloud_note_tombstones for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

create table if not exists public.cloud_note_versions (
  version_id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  note_id text not null,
  note_data jsonb not null check (
    jsonb_typeof(note_data) = 'object'
    and note_data->>'id' = note_id
    and char_length(coalesce(note_data->>'title', '')) <= 500
    and char_length(coalesce(note_data->>'body', '')) <= 200000
    and char_length(coalesce(note_data->>'tag', '')) <= 200
  ),
  saved_at timestamptz not null,
  foreign key (owner_id, note_id)
    references public.cloud_notes(owner_id, note_id) on delete cascade
);

create index if not exists cloud_note_versions_owner_note_saved
  on public.cloud_note_versions(owner_id, note_id, saved_at desc);
alter table public.cloud_note_versions enable row level security;
revoke all on table public.cloud_note_versions from anon, authenticated;
grant select, insert, delete on table public.cloud_note_versions to authenticated;

drop policy if exists "Owners can read their note versions" on public.cloud_note_versions;
create policy "Owners can read their note versions"
  on public.cloud_note_versions for select to authenticated
  using ((select auth.uid()) = owner_id);
drop policy if exists "Owners can remove their note versions" on public.cloud_note_versions;
create policy "Owners can remove their note versions"
  on public.cloud_note_versions for delete to authenticated
  using ((select auth.uid()) = owner_id);
drop policy if exists "Owners can keep their note versions" on public.cloud_note_versions;
create policy "Owners can keep their note versions"
  on public.cloud_note_versions for insert to authenticated
  with check ((select auth.uid()) = owner_id);

create or replace function public.save_cloud_note_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.note_data is distinct from new.note_data
    and old.updated_at <= now() - interval '5 minutes'
  then
    insert into public.cloud_note_versions (version_id, owner_id, note_id, note_data, saved_at)
    select gen_random_uuid()::text, old.owner_id, old.note_id, old.note_data, old.updated_at
    where not exists (
      select 1 from public.cloud_note_versions
      where owner_id = old.owner_id
        and note_id = old.note_id
        and saved_at = old.updated_at
        and note_data = old.note_data
    );

    delete from public.cloud_note_versions
    where version_id in (
      select version_id
      from public.cloud_note_versions
      where owner_id = old.owner_id and note_id = old.note_id
      order by saved_at desc, version_id desc
      offset 50
    );
  end if;
  return new;
end;
$$;
revoke all on function public.save_cloud_note_version() from public;

create or replace function public.trim_cloud_note_versions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.cloud_note_versions
  where version_id in (
    select version_id
    from public.cloud_note_versions
    where owner_id = new.owner_id and note_id = new.note_id
    order by saved_at desc, version_id desc
    offset 50
  );
  return new;
end;
$$;
revoke all on function public.trim_cloud_note_versions() from public;
drop trigger if exists trim_cloud_note_versions_after_insert on public.cloud_note_versions;
create trigger trim_cloud_note_versions_after_insert
  after insert on public.cloud_note_versions
  for each row execute function public.trim_cloud_note_versions();

drop trigger if exists save_cloud_note_version_before_update on public.cloud_notes;
create trigger save_cloud_note_version_before_update
  before update on public.cloud_notes
  for each row execute function public.save_cloud_note_version();

alter table public.shared_notes
  add column if not exists expires_at timestamptz,
  add column if not exists password_hash text;

drop function if exists public.get_shared_note(uuid);
drop function if exists public.edit_shared_note(uuid, text, text);
drop function if exists public.create_shared_note(text, text, text);
drop function if exists public.set_shared_note_permission(uuid, uuid, text);
drop function if exists public.set_shared_note_access(uuid, uuid, text, timestamptz, text, boolean);

create or replace function public.create_shared_note(
  p_title text,
  p_body text,
  p_permission text,
  p_expires_at timestamptz,
  p_password text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_share public.shared_notes;
begin
  if p_permission not in ('view', 'edit') then
    raise exception 'Izin berbagi tidak valid.';
  end if;
  if char_length(coalesce(p_title, '')) > 500 then
    raise exception 'Judul terlalu panjang.';
  end if;
  if char_length(coalesce(p_body, '')) > 200000 then
    raise exception 'Isi catatan terlalu panjang.';
  end if;
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'Masa berlaku link harus masih di depan.';
  end if;
  if p_expires_at > now() + interval '365 days' then
    raise exception 'Masa berlaku link maksimal satu tahun.';
  end if;
  if p_password is not null and char_length(btrim(p_password)) < 8 then
    raise exception 'Password link minimal 8 karakter.';
  end if;
  if char_length(coalesce(p_password, '')) > 128 then
    raise exception 'Password link maksimal 128 karakter.';
  end if;

  insert into public.shared_notes (title, body, permission, expires_at, password_hash)
  values (
    coalesce(p_title, ''),
    coalesce(p_body, ''),
    p_permission,
    p_expires_at,
    case when p_password is null then null
      else extensions.crypt(btrim(p_password), extensions.gen_salt('bf')) end
  )
  returning * into new_share;

  return jsonb_build_object(
    'share_id', new_share.share_id,
    'owner_token', new_share.owner_token,
    'expires_at', new_share.expires_at,
    'has_password', new_share.password_hash is not null
  );
end;
$$;

create or replace function public.get_shared_note(p_share_id uuid, p_password text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
stable
as $$
declare
  found_share public.shared_notes;
begin
  select * into found_share
  from public.shared_notes
  where share_id = p_share_id
    and (expires_at is null or expires_at > now());

  if not found then
    return null;
  end if;
  if found_share.password_hash is not null
    and (p_password is null or extensions.crypt(btrim(p_password), found_share.password_hash) <> found_share.password_hash)
  then
    return jsonb_build_object('requires_password', true);
  end if;

  return jsonb_build_object(
    'title', found_share.title,
    'body', found_share.body,
    'permission', found_share.permission,
    'updated_at', found_share.updated_at,
    'requires_password', false
  );
end;
$$;

create or replace function public.get_owned_shared_note(p_share_id uuid, p_owner_token uuid)
returns jsonb
language sql
security definer
set search_path = ''
stable
as $$
  select jsonb_build_object(
    'title', title,
    'body', body,
    'permission', permission,
    'updated_at', updated_at,
    'expires_at', expires_at,
    'has_password', password_hash is not null
  )
  from public.shared_notes
  where share_id = p_share_id and owner_token = p_owner_token;
$$;

create or replace function public.edit_shared_note(
  p_share_id uuid,
  p_title text,
  p_body text,
  p_password text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if char_length(coalesce(p_title, '')) > 500 then
    raise exception 'Judul terlalu panjang.';
  end if;
  if char_length(coalesce(p_body, '')) > 200000 then
    raise exception 'Isi catatan terlalu panjang.';
  end if;

  update public.shared_notes
  set title = coalesce(p_title, ''), body = coalesce(p_body, ''), updated_at = now()
  where share_id = p_share_id
    and permission = 'edit'
    and (expires_at is null or expires_at > now())
    and (
      password_hash is null
      or (p_password is not null and extensions.crypt(btrim(p_password), password_hash) = password_hash)
    );
  return found;
end;
$$;

create or replace function public.set_shared_note_access(
  p_share_id uuid,
  p_owner_token uuid,
  p_permission text,
  p_expires_at timestamptz,
  p_password text,
  p_change_password boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_share public.shared_notes;
begin
  if p_permission not in ('view', 'edit') then
    raise exception 'Izin berbagi tidak valid.';
  end if;
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'Masa berlaku link harus masih di depan.';
  end if;
  if p_expires_at > now() + interval '365 days' then
    raise exception 'Masa berlaku link maksimal satu tahun.';
  end if;
  if p_change_password and p_password is not null and char_length(btrim(p_password)) < 8 then
    raise exception 'Password link minimal 8 karakter.';
  end if;
  if p_change_password and p_password is null and exists (
    select 1 from public.shared_notes
    where share_id = p_share_id and owner_token = p_owner_token and password_hash is null
  ) then
    raise exception 'Masukkan password baru atau matikan pilihan ubah password.';
  end if;
  if char_length(coalesce(p_password, '')) > 128 then
    raise exception 'Password link maksimal 128 karakter.';
  end if;

  update public.shared_notes
  set permission = p_permission,
      expires_at = p_expires_at,
      password_hash = case
        when not p_change_password then password_hash
        when p_password is null then null
        else extensions.crypt(btrim(p_password), extensions.gen_salt('bf'))
      end,
      updated_at = now()
  where share_id = p_share_id and owner_token = p_owner_token
  returning * into updated_share;

  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'expires_at', updated_share.expires_at,
    'has_password', updated_share.password_hash is not null
  );
end;
$$;

revoke all on function public.create_shared_note(text, text, text, timestamptz, text) from public;
revoke all on function public.get_shared_note(uuid, text) from public;
revoke all on function public.get_owned_shared_note(uuid, uuid) from public;
revoke all on function public.edit_shared_note(uuid, text, text, text) from public;
revoke all on function public.set_shared_note_access(uuid, uuid, text, timestamptz, text, boolean) from public;
grant execute on function public.create_shared_note(text, text, text, timestamptz, text) to anon, authenticated;
grant execute on function public.get_shared_note(uuid, text) to anon, authenticated;
grant execute on function public.get_owned_shared_note(uuid, uuid) to anon, authenticated;
grant execute on function public.edit_shared_note(uuid, text, text, text) to anon, authenticated;
grant execute on function public.set_shared_note_access(uuid, uuid, text, timestamptz, text, boolean) to anon, authenticated;
