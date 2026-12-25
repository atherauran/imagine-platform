create or replace function private.revise() returns trigger language plpgsql
security definer set search_path='' as $$
declare
  actor uuid := private.member_id();
begin
  if actor is not null then
    if new.kind = 'note' and not private.active(true)
      and coalesce((new.data->>'pinned')::boolean, false)
        is distinct from coalesce((old.data->>'pinned')::boolean, false) then
      raise exception 'Admin required';
    end if;
    new.editor = actor;
  end if;

  if tg_op = 'UPDATE' then
    new.version = old.version + 1;
    if actor is not null then
      new.updated = clock_timestamp();
    end if;
  end if;

  -- Allocate cursors in commit order so a concurrent write cannot be skipped.
  perform pg_advisory_xact_lock(19682, 1);
  new.change_id = nextval('private.record_changes');
  return new;
end $$;

revoke select on public.revisions from imagine_app;
drop policy history_read on public.revisions;
