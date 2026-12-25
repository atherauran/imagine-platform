create role imagine_app nologin;
create schema private;
revoke all on schema private from public;

create function private.member_id() returns uuid language sql stable set search_path='' as $$
  select nullif(current_setting('imagine.member_id', true), '')::uuid
$$;

create table public.members (
  id uuid primary key default gen_random_uuid(),
  name text not null check(length(name) between 1 and 24 and name=btrim(name)),
  role text not null default 'member' check(role in ('member','admin')),
  status text not null default 'pending' check(status in ('pending','active','disabled')),
  avatar text check(avatar is null or (length(avatar) <= 90000 and avatar like 'data:image/webp;base64,%'))
);
create table private.credentials (
  member_id uuid primary key references public.members,
  login text not null unique,
  password text not null
);
create table private.sessions (
  token_hash text primary key,
  member_id uuid not null references public.members,
  expires timestamptz not null default now() + interval '30 days'
);
create index sessions_member on private.sessions(member_id);
create index sessions_expiry on private.sessions(expires);

create function private.active(admin_only boolean default false) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.members where id=private.member_id() and status='active' and (not admin_only or role='admin'))
$$;
grant usage on schema private to imagine_app;
alter table public.members enable row level security;
grant select,update(role,status,avatar) on public.members to imagine_app;
create policy roster on public.members for select to imagine_app using(id=private.member_id() or (status='active' and private.active()) or private.active(true));
create policy manage on public.members for update to imagine_app using(private.active(true) and id<>private.member_id()) with check(private.active(true) and id<>private.member_id());

create table public.records (
 id uuid primary key default gen_random_uuid(),
 kind text not null check(kind in ('log','task','note','routine','setup','session','result','scout','pit','event')),
 data jsonb not null check(jsonb_typeof(data)='object' and octet_length(data::text)<200000),
 author uuid default private.member_id() references public.members,
 editor uuid default private.member_id() references public.members,
 created timestamptz not null default now(),
 updated timestamptz not null default now(),
 change_id bigint not null unique,
 version integer not null default 1,
 deleted boolean not null default false,
 check(kind not in ('pit','scout') or (coalesce(data->>'team','') ~ '^[1-9][0-9]{0,5}$' and length(coalesce(data->>'event',''))>0)),
 check(kind<>'scout' or length(coalesce(data->>'match',''))>0),
 check(kind<>'result' or (data ?& array['session','tips','attempts','success'] and (data->>'attempts')::integer>0 and (data->>'success')::integer between 0 and (data->>'attempts')::integer and (data->>'tips')::integer>=0))
);
create sequence private.record_changes;
create unique index pit_identity on public.records((data->>'event'),(data->>'team')) where kind='pit' and not deleted;
create unique index event_identity on public.records((data->>'code')) where kind='event' and not deleted;
create unique index scout_identity on public.records((data->>'event'),(data->>'match'),(data->>'team'),author) where kind='scout' and not deleted;
create table public.revisions(record_id uuid references public.records,version int,editor uuid references public.members,updated timestamptz,data jsonb not null,primary key(record_id,version));
create function private.revise() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if private.member_id() is not null then
  if new.kind='note' and not private.active(true) and coalesce((new.data->>'pinned')::boolean,false) is distinct from coalesce((old.data->>'pinned')::boolean,false) then raise exception 'Admin required'; end if;
  new.editor=private.member_id();
 end if;
 if tg_op='UPDATE' then
  if old.kind='note' then insert into public.revisions values(old.id,old.version,old.editor,old.updated,old.data); end if;
  new.version=old.version+1;
  if private.member_id() is not null then new.updated=clock_timestamp(); end if;
 end if;
 -- Allocate cursors in commit order so a concurrent write cannot be skipped.
 perform pg_advisory_xact_lock(19682, 1);
 new.change_id=nextval('private.record_changes');
 return new;
end $$;
create trigger revise before insert or update on public.records for each row execute function private.revise();
alter table public.records enable row level security;
alter table public.revisions enable row level security;
grant select on public.records,public.revisions to imagine_app;
grant insert(id,kind,data),update(data,deleted) on public.records to imagine_app;
create policy team_read on public.records for select to imagine_app using(private.active());
create policy history_read on public.revisions for select to imagine_app using(private.active());
create policy team_insert on public.records for insert to imagine_app with check(private.active() and author=private.member_id());
create policy team_write on public.records for update to imagine_app using(
 private.active(true) or (private.active() and not deleted and (kind in ('task','note','pit') or author=private.member_id()))
) with check(private.active(true) or (private.active() and not deleted and (kind in ('task','note','pit') or author=private.member_id())));
create policy own_avatar on public.members for update to imagine_app
  using (id = private.member_id() and private.active())
  with check (id = private.member_id() and private.active());
create function private.guard_member_self_update() returns trigger language plpgsql set search_path='' as $$
begin
  if private.member_id() = old.id and (new.role is distinct from old.role or new.status is distinct from old.status) then
    raise exception 'Cannot change your own role or status';
  end if;
  if private.member_id() is not null and private.member_id() <> old.id and new.avatar is distinct from old.avatar then
    raise exception 'Cannot change another member’s avatar';
  end if;
  return new;
end $$;
create trigger guard_member_self_update before update on public.members for each row execute function private.guard_member_self_update();

create table public.photos (
  id uuid primary key,
  owner uuid not null default private.member_id() references public.members,
  jpeg bytea not null check(octet_length(jpeg) between 4 and 262144)
);
alter table public.photos enable row level security;
grant select, insert(id,jpeg) on public.photos to imagine_app;
create policy photo_read on public.photos for select to imagine_app using(private.active());
create policy photo_add on public.photos for insert to imagine_app
  with check(private.active() and owner=private.member_id());
