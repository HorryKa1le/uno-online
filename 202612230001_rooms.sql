create table public.rooms(code text primary key, version bigint not null, data jsonb not null, updated timestamptz default now());
create table public.signals(id uuid primary key, version bigint not null);
alter table public.rooms enable row level security;
alter table public.signals enable row level security;
revoke all on public.rooms, public.signals from public, anon, authenticated;
grant all on public.rooms, public.signals to service_role;
grant select on public.signals to authenticated;
create policy read_signal on public.signals for select to authenticated using (true);
alter publication supabase_realtime add table public.signals;
create function public.save_room(payload jsonb, expected bigint, notify_clients boolean) returns boolean
language plpgsql set search_path = public as $$
begin
 if expected=0 then
 insert into rooms(code,version,data) values(payload->>'code',1,payload) on conflict do nothing;
 else
 update rooms set version=expected+1,data=payload,updated=now() where code=payload->>'code' and version=expected;
 end if;
 if not found then return false; end if;
 if notify_clients then
 insert into signals values((payload->>'signal')::uuid,expected+1)
 on conflict(id) do update set version=excluded.version;
 end if;
 return true;
end $$;
revoke execute on function public.save_room(jsonb,bigint,boolean) from public,anon,authenticated;
grant execute on function public.save_room(jsonb,bigint,boolean) to service_role;
