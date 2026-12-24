begin;
alter table public.members add column avatar text check (avatar is null or (length(avatar) <= 90000 and avatar like 'data:image/webp;base64,%'));
grant update(avatar) on public.members to authenticated;
create policy own_avatar on public.members for update to authenticated
  using (id = auth.uid() and private.active())
  with check (id = auth.uid() and private.active());
create function private.guard_member_self_update() returns trigger language plpgsql set search_path='' as $$
begin
  if auth.uid() = old.id and (new.role is distinct from old.role or new.status is distinct from old.status) then
    raise exception 'Cannot change your own role or status';
  end if;
  if auth.uid() is not null and auth.uid() <> old.id and new.avatar is distinct from old.avatar then
    raise exception 'Cannot change another member’s avatar';
  end if;
  return new;
end $$;
create trigger guard_member_self_update before update on public.members for each row execute function private.guard_member_self_update();
commit;
