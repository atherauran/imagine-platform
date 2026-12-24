begin;
create schema if not exists private;
create table public.members (
 id uuid primary key references auth.users(id),
 name text not null check(length(name) between 1 and 24 and name=btrim(name)),
 role text not null default 'member' check(role in ('member','admin')),
 status text not null default 'pending' check(status in ('pending','active','disabled'))
);
create unique index member_names on public.members(lower(name));
create function private.register() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.members(id,name) values(new.id,new.raw_user_meta_data->>'name');
 return new;
end $$;
create trigger onboard after insert on auth.users for each row execute function private.register();
create function private.active(admin_only boolean default false) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.members where id=auth.uid() and status='active' and (not admin_only or role='admin'))
$$;
grant usage on schema private to authenticated;
alter table public.members enable row level security;
revoke all on public.members from anon,authenticated;
grant select,update(role,status) on public.members to authenticated;
create policy roster on public.members for select to authenticated using(id=auth.uid() or (status='active' and private.active()) or private.active(true));
create policy manage on public.members for update to authenticated using(private.active(true) and id<>auth.uid()) with check(private.active(true) and id<>auth.uid());

create table public.records (
 id uuid primary key default gen_random_uuid(),
 kind text not null check(kind in ('log','task','note','routine','setup','session','result','scout','pit','event')),
 data jsonb not null check(jsonb_typeof(data)='object' and octet_length(data::text)<200000),
 author uuid default auth.uid() references public.members,
 editor uuid default auth.uid() references public.members,
 created timestamptz not null default now(),
 updated timestamptz not null default now(),
 changed_at timestamptz not null default clock_timestamp(),
 version integer not null default 1,
 deleted boolean not null default false,
 legacy_name text,
 source_id text unique,
 check(kind not in ('pit','scout') or (coalesce(data->>'team','') ~ '^[1-9][0-9]{0,5}$' and length(coalesce(data->>'event',''))>0)),
 check(kind<>'scout' or length(coalesce(data->>'match',''))>0),
 check(kind<>'result' or (data ?& array['session','tips','attempts','success'] and (data->>'attempts')::integer>0 and (data->>'success')::integer between 0 and (data->>'attempts')::integer and (data->>'tips')::integer>=0))
);
create index recent on public.records(changed_at,id);
create unique index pit_identity on public.records((data->>'event'),(data->>'team')) where kind='pit' and not deleted;
create unique index event_identity on public.records((data->>'code')) where kind='event' and not deleted;
create unique index scout_identity on public.records((data->>'event'),(data->>'match'),(data->>'team'),author) where kind='scout' and not deleted and source_id is null;
create table public.revisions(record_id uuid references public.records,version int,editor uuid references public.members,updated timestamptz,data jsonb not null,primary key(record_id,version));
create function private.revise() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is not null then
  if new.kind='note' and not private.active(true) and coalesce((new.data->>'pinned')::boolean,false) is distinct from coalesce((old.data->>'pinned')::boolean,false) then raise exception 'Admin required'; end if;
  new.editor=auth.uid();
 end if;
 if tg_op='UPDATE' then
  if old.kind='note' then insert into public.revisions values(old.id,old.version,old.editor,old.updated,old.data); end if;
  new.version=old.version+1;
  new.changed_at=clock_timestamp();
  if auth.uid() is not null then new.updated=clock_timestamp(); end if;
 end if;
 return new;
end $$;
create trigger revise before insert or update on public.records for each row execute function private.revise();
alter table public.records enable row level security;
alter table public.revisions enable row level security;
revoke all on public.records,public.revisions from anon,authenticated;
grant select on public.records,public.revisions to authenticated;
grant insert(id,kind,data),update(data,deleted) on public.records to authenticated;
grant all on public.records,public.members,public.revisions to service_role;
create policy team_read on public.records for select to authenticated using(private.active());
create policy history_read on public.revisions for select to authenticated using(private.active());
create policy team_insert on public.records for insert to authenticated with check(private.active() and author=auth.uid());
create policy team_write on public.records for update to authenticated using(
 private.active(true) or (private.active() and not deleted and (kind in ('task','note','pit') or author=auth.uid()))
) with check(private.active(true) or (private.active() and not deleted and (kind in ('task','note','pit') or author=auth.uid())));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('pit-photos','pit-photos',false,12582912,array['image/jpeg','image/png','image/webp','image/heic','image/avif']);
create policy photo_read on storage.objects for select to authenticated using(bucket_id='pit-photos' and private.active());
create policy photo_add on storage.objects for insert to authenticated with check(bucket_id='pit-photos' and private.active() and split_part(name,'/',1)=auth.uid()::text);
alter publication supabase_realtime add table public.records,public.members;
commit;
