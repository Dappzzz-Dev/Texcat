create table if not exists public.shared_notes (
  share_id uuid primary key default gen_random_uuid(),
  owner_token uuid not null default gen_random_uuid(),
  title text not null default '' check (char_length(title) <= 500),
  body text not null default '' check (char_length(body) <= 200000),
  permission text not null check (permission in ('view', 'edit')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Link IDs grant visitor access; owner tokens only authorize owner actions.
alter table public.shared_notes enable row level security;
revoke all on table public.shared_notes from anon, authenticated;

create or replace function public.create_shared_note(
  p_title text,
  p_body text,
  p_permission text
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

  insert into public.shared_notes (title, body, permission)
  values (coalesce(p_title, ''), coalesce(p_body, ''), p_permission)
  returning * into new_share;

  return jsonb_build_object(
    'share_id', new_share.share_id,
    'owner_token', new_share.owner_token
  );
end;
$$;

create or replace function public.get_shared_note(p_share_id uuid)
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
    'updated_at', updated_at
  )
  from public.shared_notes
  where share_id = p_share_id;
$$;

create or replace function public.edit_shared_note(
  p_share_id uuid,
  p_title text,
  p_body text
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
  set
    title = coalesce(p_title, ''),
    body = coalesce(p_body, ''),
    updated_at = now()
  where share_id = p_share_id
    and permission = 'edit';

  return found;
end;
$$;

create or replace function public.edit_owned_shared_note(
  p_share_id uuid,
  p_owner_token uuid,
  p_title text,
  p_body text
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
  set
    title = coalesce(p_title, ''),
    body = coalesce(p_body, ''),
    updated_at = now()
  where share_id = p_share_id
    and owner_token = p_owner_token;

  return found;
end;
$$;

create or replace function public.set_shared_note_permission(
  p_share_id uuid,
  p_owner_token uuid,
  p_permission text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_permission not in ('view', 'edit') then
    raise exception 'Izin berbagi tidak valid.';
  end if;

  update public.shared_notes
  set permission = p_permission, updated_at = now()
  where share_id = p_share_id
    and owner_token = p_owner_token;

  return found;
end;
$$;

create or replace function public.revoke_shared_note(
  p_share_id uuid,
  p_owner_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.shared_notes
  where share_id = p_share_id
    and owner_token = p_owner_token;

  return found;
end;
$$;

revoke all on function public.create_shared_note(text, text, text) from public;
revoke all on function public.get_shared_note(uuid) from public;
revoke all on function public.edit_shared_note(uuid, text, text) from public;
revoke all on function public.edit_owned_shared_note(uuid, uuid, text, text) from public;
revoke all on function public.set_shared_note_permission(uuid, uuid, text) from public;
revoke all on function public.revoke_shared_note(uuid, uuid) from public;

grant execute on function public.create_shared_note(text, text, text) to anon, authenticated;
grant execute on function public.get_shared_note(uuid) to anon, authenticated;
grant execute on function public.edit_shared_note(uuid, text, text) to anon, authenticated;
grant execute on function public.edit_owned_shared_note(uuid, uuid, text, text) to anon, authenticated;
grant execute on function public.set_shared_note_permission(uuid, uuid, text) to anon, authenticated;
grant execute on function public.revoke_shared_note(uuid, uuid) to anon, authenticated;
