-- It’s Time Graphics customer portal
-- Run this once in the Supabase SQL editor on a new project.
-- Safe to run again: objects are created only if they are missing.
--
-- Customers can read rows for their own organization.
-- Staff (role = admin) can read everything.
-- Print and art files live in the proofs bucket under /print/ and
-- customers have no permission to read them.

create extension if not exists pgcrypto;

do $$ begin
  create type public.user_role as enum ('customer', 'admin');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.request_status as enum ('awaiting', 'proof_sent', 'approved', 'completed');
exception when duplicate_object then null;
end $$;

-- correction_requested is a sub-state, not its own status.
-- When a customer asks for a change, status returns to awaiting and this flag is true.
-- The portal shows that as "Correction requested".

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text unique,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  organization_id uuid references public.organizations (id) on delete set null,
  role public.user_role not null default 'customer',
  display_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  organization_id uuid references public.organizations (id) on delete cascade,
  role public.user_role not null default 'customer',
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);

create table if not exists public.product_areas (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  type text not null check (type in ('business_cards', 'fleet_graphics', 'other')),
  config jsonb not null default '{}'::jsonb,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.templates (
  id uuid primary key default gen_random_uuid(),
  product_area_id uuid not null references public.product_areas (id) on delete cascade,
  name text not null,
  front_image text,
  back_image text,
  fields jsonb not null default '[]'::jsonb,
  quantity_options jsonb not null default '[]'::jsonb,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  label text not null,
  vehicle_type text,
  make_model text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create sequence if not exists public.request_ref_seq start 2001;

create table if not exists public.requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  product_area_id uuid not null references public.product_areas (id),
  template_id uuid references public.templates (id),
  vehicle_id uuid references public.vehicles (id),
  work_type text,
  values jsonb not null default '{}'::jsonb,
  quantity integer check (quantity is null or quantity > 0),
  notes text,
  status public.request_status not null default 'awaiting',
  correction_requested boolean not null default false,
  reference text unique,
  submitted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint requests_correction_only_while_awaiting
    check (not correction_requested or status = 'awaiting')
);

create table if not exists public.request_files (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests (id) on delete cascade,
  file_name text not null,
  storage_path text not null default '',
  uploaded_at timestamptz not null default now()
);

create table if not exists public.proofs (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests (id) on delete cascade,
  file_path text not null,
  file_name text not null,
  version integer not null check (version > 0),
  kind text not null default 'preview' check (kind in ('preview', 'print')),
  note text,
  uploaded_at timestamptz not null default now(),
  unique (request_id, version)
);

-- Events and comments for a request: submitted, proof sent, approved,
-- correction requested (with the customer's message), completed, and staff notes.
create table if not exists public.request_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests (id) on delete cascade,
  event_type text not null check (event_type in (
    'submitted', 'proof_uploaded', 'approved', 'correction_requested', 'completed', 'note', 'comment'
  )),
  message text,
  actor_email text,
  audience text not null default 'shared' check (audience in ('shared', 'staff')),
  created_at timestamptz not null default now()
);

create index if not exists requests_org_status_idx on public.requests (organization_id, status);
create index if not exists requests_area_idx on public.requests (product_area_id);
create index if not exists request_events_request_idx on public.request_events (request_id, created_at);
create index if not exists profiles_org_idx on public.profiles (organization_id);
create unique index if not exists invites_pending_email_idx on public.invites (lower(email)) where accepted_at is null;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.my_org()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select organization_id from public.profiles where id = auth.uid();
$$;

create or replace function public.set_request_defaults()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'authenticated' and not public.is_admin() then
    if new.organization_id is distinct from public.my_org() then
      raise exception 'Not allowed';
    end if;
    if not exists (
      select 1 from public.product_areas
      where id = new.product_area_id and organization_id = new.organization_id
    ) then
      raise exception 'That product area is not on your account';
    end if;
    if new.template_id is not null and not exists (
      select 1 from public.templates t
      join public.product_areas a on a.id = t.product_area_id
      where t.id = new.template_id and a.organization_id = new.organization_id
    ) then
      raise exception 'That template is not on your account';
    end if;
    if new.vehicle_id is not null and not exists (
      select 1 from public.vehicles
      where id = new.vehicle_id and organization_id = new.organization_id
    ) then
      raise exception 'That vehicle is not on your account';
    end if;
    new.reference := 'ITG-' || lpad(nextval('public.request_ref_seq')::text, 4, '0');
    new.status := 'awaiting';
    new.correction_requested := false;
  elsif new.reference is null or btrim(new.reference) = '' then
    new.reference := 'ITG-' || lpad(nextval('public.request_ref_seq')::text, 4, '0');
  end if;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  elsif new.updated_at is null then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists requests_defaults on public.requests;
create trigger requests_defaults
  before insert or update on public.requests
  for each row execute function public.set_request_defaults();

create or replace function public.accept_invite()
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles;
  inv public.invites;
  em text;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  select * into rec from public.profiles where id = auth.uid();
  if rec.id is not null then
    return rec;
  end if;
  em := lower(auth.jwt() ->> 'email');
  select * into inv from public.invites
    where lower(email) = em and accepted_at is null
    order by created_at desc
    limit 1;
  if inv.id is null then
    raise exception 'No invitation for this email';
  end if;
  if inv.role = 'customer' and inv.organization_id is null then
    raise exception 'This invitation is missing an organization';
  end if;
  insert into public.profiles (id, email, organization_id, role)
  values (auth.uid(), em, inv.organization_id, inv.role)
  returning * into rec;
  update public.invites set accepted_at = now() where id = inv.id;
  return rec;
end;
$$;

create or replace function public.approve_request(req_id uuid)
returns public.requests
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.requests;
begin
  select * into r from public.requests where id = req_id;
  if r.id is null then
    raise exception 'Not found';
  end if;
  if not public.is_admin() and r.organization_id is distinct from public.my_org() then
    raise exception 'Not allowed';
  end if;
  if r.status <> 'proof_sent' then
    raise exception 'A proof has to be waiting for approval';
  end if;
  update public.requests
    set status = 'approved', correction_requested = false
    where id = req_id
    returning * into r;
  insert into public.request_events (request_id, event_type, message, actor_email, audience)
  values (req_id, 'approved', 'Proof approved.', auth.jwt() ->> 'email', 'shared');
  return r;
end;
$$;

create or replace function public.request_correction(req_id uuid, msg text)
returns public.requests
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.requests;
begin
  if msg is null or btrim(msg) = '' then
    raise exception 'Add a message so we know what to fix';
  end if;
  select * into r from public.requests where id = req_id;
  if r.id is null then
    raise exception 'Not found';
  end if;
  if not public.is_admin() and r.organization_id is distinct from public.my_org() then
    raise exception 'Not allowed';
  end if;
  if r.status <> 'proof_sent' then
    raise exception 'A proof has to be waiting before you can request a correction';
  end if;
  update public.requests
    set status = 'awaiting', correction_requested = true
    where id = req_id
    returning * into r;
  insert into public.request_events (request_id, event_type, message, actor_email, audience)
  values (req_id, 'correction_requested', btrim(msg), auth.jwt() ->> 'email', 'shared');
  return r;
end;
$$;

revoke all on function public.set_request_defaults() from public, anon, authenticated;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.my_org() from public, anon;
revoke all on function public.accept_invite() from public, anon;
revoke all on function public.approve_request(uuid) from public, anon;
revoke all on function public.request_correction(uuid, text) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.my_org() to authenticated;
grant execute on function public.accept_invite() to authenticated;
grant execute on function public.approve_request(uuid) to authenticated;
grant execute on function public.request_correction(uuid, text) to authenticated;

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.invites enable row level security;
alter table public.product_areas enable row level security;
alter table public.templates enable row level security;
alter table public.vehicles enable row level security;
alter table public.requests enable row level security;
alter table public.request_files enable row level security;
alter table public.proofs enable row level security;
alter table public.request_events enable row level security;

drop policy if exists organizations_select on public.organizations;
create policy organizations_select on public.organizations
  for select to authenticated
  using (public.is_admin() or id = public.my_org());

drop policy if exists organizations_write on public.organizations;
create policy organizations_write on public.organizations
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists invites_admin on public.invites;
create policy invites_admin on public.invites
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists areas_select on public.product_areas;
create policy areas_select on public.product_areas
  for select to authenticated
  using (public.is_admin() or organization_id = public.my_org());

drop policy if exists areas_write on public.product_areas;
create policy areas_write on public.product_areas
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists templates_select on public.templates;
create policy templates_select on public.templates
  for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.product_areas a
      where a.id = templates.product_area_id and a.organization_id = public.my_org()
    )
  );

drop policy if exists templates_write on public.templates;
create policy templates_write on public.templates
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists vehicles_select on public.vehicles;
create policy vehicles_select on public.vehicles
  for select to authenticated
  using (public.is_admin() or organization_id = public.my_org());

drop policy if exists vehicles_write on public.vehicles;
create policy vehicles_write on public.vehicles
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists requests_select on public.requests;
create policy requests_select on public.requests
  for select to authenticated
  using (public.is_admin() or organization_id = public.my_org());

drop policy if exists requests_insert_customer on public.requests;
create policy requests_insert_customer on public.requests
  for insert to authenticated
  with check (
    organization_id = public.my_org()
    and status = 'awaiting'
    and correction_requested = false
  );

drop policy if exists requests_insert_admin on public.requests;
create policy requests_insert_admin on public.requests
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists requests_update_admin on public.requests;
create policy requests_update_admin on public.requests
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists files_select on public.request_files;
create policy files_select on public.request_files
  for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.requests r
      where r.id = request_files.request_id and r.organization_id = public.my_org()
    )
  );

drop policy if exists files_insert on public.request_files;
create policy files_insert on public.request_files
  for insert to authenticated
  with check (
    public.is_admin()
    or exists (
      select 1 from public.requests r
      where r.id = request_files.request_id and r.organization_id = public.my_org()
    )
  );

drop policy if exists proofs_select on public.proofs;
create policy proofs_select on public.proofs
  for select to authenticated
  using (
    public.is_admin()
    or (
      kind = 'preview'
      and exists (
        select 1 from public.requests r
        where r.id = proofs.request_id and r.organization_id = public.my_org()
      )
    )
  );

drop policy if exists proofs_write on public.proofs;
create policy proofs_write on public.proofs
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists events_select on public.request_events;
create policy events_select on public.request_events
  for select to authenticated
  using (
    public.is_admin()
    or (
      audience = 'shared'
      and exists (
        select 1 from public.requests r
        where r.id = request_events.request_id and r.organization_id = public.my_org()
      )
    )
  );

drop policy if exists events_insert_customer on public.request_events;
create policy events_insert_customer on public.request_events
  for insert to authenticated
  with check (
    event_type = 'submitted'
    and audience = 'shared'
    and exists (
      select 1 from public.requests r
      where r.id = request_events.request_id and r.organization_id = public.my_org()
    )
  );

drop policy if exists events_insert_admin on public.request_events;
create policy events_insert_admin on public.request_events
  for insert to authenticated
  with check (public.is_admin());

revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on sequence public.request_ref_seq to authenticated;

-- Private files. Path shapes:
--   uploads/{org_id}/{request_id}/{file}
--   proofs/{org_id}/preview/{request_id}/{file}   customer can read
--   proofs/{org_id}/print/{request_id}/{file}     staff only
--   previews/{org_id}/{template_id}/{file}        card pictures for that organization

insert into storage.buckets (id, name, public)
values
  ('uploads', 'uploads', false),
  ('proofs', 'proofs', false),
  ('previews', 'previews', false)
on conflict (id) do update set public = false;

drop policy if exists portal_uploads_read on storage.objects;
create policy portal_uploads_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'uploads'
    and (public.is_admin() or (storage.foldername(name))[1] = public.my_org()::text)
  );

drop policy if exists portal_uploads_insert on storage.objects;
create policy portal_uploads_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'uploads'
    and (public.is_admin() or (storage.foldername(name))[1] = public.my_org()::text)
  );

drop policy if exists portal_proofs_read on storage.objects;
create policy portal_proofs_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'proofs'
    and (
      public.is_admin()
      or (
        (storage.foldername(name))[1] = public.my_org()::text
        and (storage.foldername(name))[2] = 'preview'
      )
    )
  );

drop policy if exists portal_proofs_write on storage.objects;
create policy portal_proofs_write on storage.objects
  for insert to authenticated
  with check (bucket_id = 'proofs' and public.is_admin());

drop policy if exists portal_previews_read on storage.objects;
create policy portal_previews_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'previews'
    and (public.is_admin() or (storage.foldername(name))[1] = public.my_org()::text)
  );

drop policy if exists portal_previews_write on storage.objects;
create policy portal_previews_write on storage.objects
  for insert to authenticated
  with check (bucket_id = 'previews' and public.is_admin());

drop policy if exists portal_staff_update on storage.objects;
create policy portal_staff_update on storage.objects
  for update to authenticated
  using (bucket_id in ('uploads', 'proofs', 'previews') and public.is_admin())
  with check (bucket_id in ('uploads', 'proofs', 'previews') and public.is_admin());

-- ---------------------------------------------------------------------------
-- EXAMPLE DATA
-- Not real customers, people, vehicles, or artwork.
-- Delete these rows before you go live, or leave them as a sandbox.
-- Profiles are not seeded: a person appears after they accept an invitation.
-- ---------------------------------------------------------------------------

insert into public.organizations (id, name, slug, notes, created_at) values
  ('11111111-1111-4111-8111-000000000001', 'Berwyn Heights Police Department', 'berwyn-heights-police-department', 'Example organization. Not a live account.', '2026-10-01T15:00:00Z'),
  ('11111111-1111-4111-8111-000000000002', 'WSSC Water', 'wssc-water', 'Example organization. Not a live account.', '2026-10-01T15:00:00Z')
on conflict (id) do nothing;

insert into public.product_areas (id, organization_id, name, type, config, sort_order, active, created_at) values
  ('22222222-2222-4222-8222-000000000001', '11111111-1111-4111-8111-000000000001', 'Business Cards', 'business_cards', '{"blurb":"","work_types":[]}'::jsonb, 1, true, '2026-10-01T15:00:00Z'),
  ('22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-000000000002', 'Fleet Graphics', 'fleet_graphics', '{"blurb":"","work_types":["Unit numbers","Decals/logos","Striping","Removal","Repair/replacement","Other"]}'::jsonb, 1, true, '2026-10-01T15:00:00Z')
on conflict (id) do nothing;

insert into public.templates (id, product_area_id, name, front_image, back_image, fields, quantity_options, sort_order, active, created_at) values
  ('33333333-3333-4333-8333-000000000001', '22222222-2222-4222-8222-000000000001', 'Version A', 'img/card-a-front.svg', 'img/card-a-back.svg',
    '[{"id":"full_name","label":"Full name","type":"text","required":true},{"id":"rank","label":"Rank/Title","type":"text","required":true},{"id":"badge","label":"Badge number","type":"text","required":true},{"id":"division","label":"Division","type":"text","required":false},{"id":"phone","label":"Direct phone","type":"tel","required":true},{"id":"email","label":"Email","type":"email","required":true}]'::jsonb,
    '[250,500,1000]'::jsonb, 1, true, '2026-10-01T15:00:00Z'),
  ('33333333-3333-4333-8333-000000000002', '22222222-2222-4222-8222-000000000001', 'Version B', 'img/card-b-front.svg', 'img/card-b-back.svg',
    '[{"id":"full_name","label":"Full name","type":"text","required":true},{"id":"rank","label":"Rank/Title","type":"text","required":true},{"id":"badge","label":"Badge number","type":"text","required":true},{"id":"division","label":"Division","type":"text","required":false},{"id":"phone","label":"Direct phone","type":"tel","required":true},{"id":"email","label":"Email","type":"email","required":true}]'::jsonb,
    '[250,500,1000]'::jsonb, 2, true, '2026-10-01T15:00:00Z'),
  ('33333333-3333-4333-8333-000000000003', '22222222-2222-4222-8222-000000000001', 'Version C', 'img/card-c-front.svg', 'img/card-c-back.svg',
    '[{"id":"full_name","label":"Full name","type":"text","required":true},{"id":"rank","label":"Rank/Title","type":"text","required":true},{"id":"badge","label":"Badge number","type":"text","required":true},{"id":"division","label":"Division","type":"text","required":false},{"id":"phone","label":"Direct phone","type":"tel","required":true},{"id":"email","label":"Email","type":"email","required":true}]'::jsonb,
    '[250,500,1000]'::jsonb, 3, true, '2026-10-01T15:00:00Z')
on conflict (id) do nothing;

insert into public.vehicles (id, organization_id, label, vehicle_type, make_model, notes, active, created_at) values
  ('44444444-4444-4444-8444-000000000001', '11111111-1111-4111-8111-000000000002', 'Example – Ford F-250 pickup', 'Pickup', 'Ford F-250', 'Example row. Not a real vehicle.', true, '2026-10-01T15:00:00Z'),
  ('44444444-4444-4444-8444-000000000002', '11111111-1111-4111-8111-000000000002', 'Example – Ford Transit van', 'Van', 'Ford Transit 250', 'Example row. Not a real vehicle.', true, '2026-10-01T15:00:00Z'),
  ('44444444-4444-4444-8444-000000000003', '11111111-1111-4111-8111-000000000002', 'Example – Chevrolet Silverado', 'Pickup', 'Chevrolet Silverado 1500', 'Example row. Not a real vehicle.', true, '2026-10-01T15:00:00Z'),
  ('44444444-4444-4444-8444-000000000004', '11111111-1111-4111-8111-000000000002', 'Example – Ford Explorer', 'SUV', 'Ford Explorer', 'Example row. Not a real vehicle.', true, '2026-10-01T15:00:00Z'),
  ('44444444-4444-4444-8444-000000000005', '11111111-1111-4111-8111-000000000002', 'Example – Isuzu NPR', 'Box truck', 'Isuzu NPR', 'Example row. Not a real vehicle.', true, '2026-10-01T15:00:00Z')
on conflict (id) do nothing;

insert into public.invites (id, email, organization_id, role, created_at) values
  ('99999999-9999-4999-8999-000000000001', 'new.person@example.com', '11111111-1111-4111-8111-000000000002', 'customer', '2026-11-02T15:00:00Z')
on conflict (id) do nothing;

-- Example requests, one in each status for each example organization.
insert into public.requests (id, organization_id, product_area_id, template_id, vehicle_id, work_type, values, quantity, notes, status, correction_requested, reference, created_at, updated_at) values
  ('55555555-5555-4555-8555-000000000001', '11111111-1111-4111-8111-000000000001', '22222222-2222-4222-8222-000000000001', '33333333-3333-4333-8333-000000000001', null, null, '{"full_name":"Alex Example","rank":"Officer","badge":"1001","division":"Example Division","phone":"(240) 555-0101","email":"alex.example@example.com"}'::jsonb, 250, 'Example request. Not a real order.', 'awaiting', false, 'EX-1001', '2026-11-28T15:00:00.000Z', '2026-11-28T15:00:00.000Z'),
  ('55555555-5555-4555-8555-000000000002', '11111111-1111-4111-8111-000000000001', '22222222-2222-4222-8222-000000000001', '33333333-3333-4333-8333-000000000002', null, null, '{"full_name":"Jordan Example","rank":"Sergeant","badge":"1002","division":"Example Division","phone":"(240) 555-0102","email":"jordan.example@example.com"}'::jsonb, 500, 'Example request. Not a real order.', 'proof_sent', false, 'EX-1002', '2026-11-20T15:00:00.000Z', '2026-11-22T18:00:00.000Z'),
  ('55555555-5555-4555-8555-000000000003', '11111111-1111-4111-8111-000000000001', '22222222-2222-4222-8222-000000000001', '33333333-3333-4333-8333-000000000003', null, null, '{"full_name":"Sam Example","rank":"Detective","badge":"1003","division":"Example Division","phone":"(240) 555-0103","email":"sam.example@example.com"}'::jsonb, 250, 'Example request. Not a real order.', 'approved', false, 'EX-1003', '2026-11-12T15:00:00.000Z', '2026-11-15T16:00:00.000Z'),
  ('55555555-5555-4555-8555-000000000004', '11111111-1111-4111-8111-000000000001', '22222222-2222-4222-8222-000000000001', '33333333-3333-4333-8333-000000000001', null, null, '{"full_name":"Riley Example","rank":"Corporal","badge":"1004","division":"Example Division","phone":"(240) 555-0104","email":"riley.example@example.com"}'::jsonb, 1000, 'Example request. Not a real order.', 'completed', false, 'EX-1004', '2026-10-20T15:00:00.000Z', '2026-10-28T16:00:00.000Z'),
  ('55555555-5555-4555-8555-000000000005', '11111111-1111-4111-8111-000000000001', '22222222-2222-4222-8222-000000000001', '33333333-3333-4333-8333-000000000002', null, null, '{"full_name":"Casey Example","rank":"Lieutenant","badge":"1005","division":"Example Division","phone":"(240) 555-0105","email":"casey.example@example.com"}'::jsonb, 500, 'Example request. Not a real order.', 'awaiting', true, 'EX-1005', '2026-11-25T15:00:00.000Z', '2026-11-27T17:00:00.000Z'),
  ('55555555-5555-4555-8555-000000000011', '11111111-1111-4111-8111-000000000002', '22222222-2222-4222-8222-000000000002', null, '44444444-4444-4444-8444-000000000001', 'Unit numbers', '{"unit_number":"EX-0001","details":"Example request for unit numbers on the driver door."}'::jsonb, null, 'Example request for unit numbers on the driver door.', 'awaiting', false, 'EX-1101', '2026-11-28T16:00:00.000Z', '2026-11-28T16:00:00.000Z'),
  ('55555555-5555-4555-8555-000000000012', '11111111-1111-4111-8111-000000000002', '22222222-2222-4222-8222-000000000002', null, '44444444-4444-4444-8444-000000000002', 'Decals/logos', '{"unit_number":"EX-0002","details":"Example request for a door decal."}'::jsonb, null, 'Example request for a door decal.', 'proof_sent', false, 'EX-1102', '2026-11-19T15:00:00.000Z', '2026-11-21T18:00:00.000Z'),
  ('55555555-5555-4555-8555-000000000013', '11111111-1111-4111-8111-000000000002', '22222222-2222-4222-8222-000000000002', null, '44444444-4444-4444-8444-000000000003', 'Striping', '{"unit_number":"EX-0003","details":"Example request for a side stripe."}'::jsonb, null, 'Example request for a side stripe.', 'approved', false, 'EX-1103', '2026-11-10T15:00:00.000Z', '2026-11-13T16:00:00.000Z'),
  ('55555555-5555-4555-8555-000000000014', '11111111-1111-4111-8111-000000000002', '22222222-2222-4222-8222-000000000002', null, '44444444-4444-4444-8444-000000000004', 'Removal', '{"unit_number":"EX-0004","details":"Example request to remove old graphics."}'::jsonb, null, 'Example request to remove old graphics.', 'completed', false, 'EX-1104', '2026-10-18T15:00:00.000Z', '2026-10-27T16:00:00.000Z'),
  ('55555555-5555-4555-8555-000000000015', '11111111-1111-4111-8111-000000000002', '22222222-2222-4222-8222-000000000002', null, '44444444-4444-4444-8444-000000000005', 'Repair/replacement', '{"unit_number":"EX-0005","details":"Example request to replace a damaged panel."}'::jsonb, null, 'Example request to replace a damaged panel.', 'awaiting', true, 'EX-1105', '2026-11-24T15:00:00.000Z', '2026-11-26T17:00:00.000Z')
on conflict (id) do nothing;

insert into public.request_files (id, request_id, file_name, storage_path, uploaded_at) values
  ('88888888-8888-4888-8888-000000000001', '55555555-5555-4555-8555-000000000012', 'example-door-photo.jpg', 'example:example-door-photo.jpg', '2026-11-19T15:05:00.000Z')
on conflict (id) do nothing;

insert into public.proofs (id, request_id, file_path, file_name, version, kind, note, uploaded_at) values
  ('66666666-6666-4666-8666-000000000001', '55555555-5555-4555-8555-000000000002', 'img/proof-example.svg', 'example-proof.svg', 1, 'preview', 'Example proof. Not real artwork.', '2026-11-22T18:00:00.000Z'),
  ('66666666-6666-4666-8666-000000000002', '55555555-5555-4555-8555-000000000003', 'img/proof-example.svg', 'example-proof.svg', 1, 'preview', 'Example proof. Not real artwork.', '2026-11-14T18:00:00.000Z'),
  ('66666666-6666-4666-8666-000000000003', '55555555-5555-4555-8555-000000000004', 'img/proof-example.svg', 'example-proof.svg', 1, 'preview', 'Example proof. Not real artwork.', '2026-10-22T18:00:00.000Z'),
  ('66666666-6666-4666-8666-000000000004', '55555555-5555-4555-8555-000000000005', 'img/proof-example.svg', 'example-proof.svg', 1, 'preview', 'Example proof. Not real artwork.', '2026-11-26T18:00:00.000Z'),
  ('66666666-6666-4666-8666-000000000005', '55555555-5555-4555-8555-000000000012', 'img/proof-example.svg', 'example-proof.svg', 1, 'preview', 'Example proof. Not real artwork.', '2026-11-21T18:00:00.000Z'),
  ('66666666-6666-4666-8666-000000000006', '55555555-5555-4555-8555-000000000013', 'img/proof-example.svg', 'example-proof.svg', 1, 'preview', 'Example proof. Not real artwork.', '2026-11-12T18:00:00.000Z'),
  ('66666666-6666-4666-8666-000000000007', '55555555-5555-4555-8555-000000000014', 'img/proof-example.svg', 'example-proof.svg', 1, 'preview', 'Example proof. Not real artwork.', '2026-10-20T18:00:00.000Z'),
  ('66666666-6666-4666-8666-000000000008', '55555555-5555-4555-8555-000000000014', 'example:example-print-file.pdf', 'example-print-file.pdf', 2, 'print', 'Example print file. Customers cannot open this.', '2026-10-24T18:00:00.000Z'),
  ('66666666-6666-4666-8666-000000000009', '55555555-5555-4555-8555-000000000015', 'img/proof-example.svg', 'example-proof.svg', 1, 'preview', 'Example proof. Not real artwork.', '2026-11-25T18:00:00.000Z')
on conflict (id) do nothing;

insert into public.request_events (id, request_id, event_type, message, actor_email, audience, created_at) values
  ('77777777-7777-4777-8777-000000000001', '55555555-5555-4555-8555-000000000001', 'submitted', 'Request submitted.', 'bhpd.demo@example.com', 'shared', '2026-11-28T15:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000002', '55555555-5555-4555-8555-000000000002', 'submitted', 'Request submitted.', 'bhpd.demo@example.com', 'shared', '2026-11-20T15:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000003', '55555555-5555-4555-8555-000000000002', 'proof_uploaded', 'Example proof is ready to review.', 'owner.demo@example.com', 'shared', '2026-11-22T18:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000004', '55555555-5555-4555-8555-000000000003', 'submitted', 'Request submitted.', 'bhpd.demo@example.com', 'shared', '2026-11-12T15:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000005', '55555555-5555-4555-8555-000000000003', 'proof_uploaded', 'Example proof is ready to review.', 'owner.demo@example.com', 'shared', '2026-11-14T18:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000006', '55555555-5555-4555-8555-000000000003', 'approved', 'Proof approved.', 'bhpd.demo@example.com', 'shared', '2026-11-15T16:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000007', '55555555-5555-4555-8555-000000000004', 'submitted', 'Request submitted.', 'bhpd.demo@example.com', 'shared', '2026-10-20T15:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000008', '55555555-5555-4555-8555-000000000004', 'proof_uploaded', 'Example proof is ready to review.', 'owner.demo@example.com', 'shared', '2026-10-22T18:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000009', '55555555-5555-4555-8555-000000000004', 'approved', 'Proof approved.', 'bhpd.demo@example.com', 'shared', '2026-10-23T16:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000010', '55555555-5555-4555-8555-000000000004', 'completed', 'Marked completed.', 'owner.demo@example.com', 'shared', '2026-10-28T16:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000011', '55555555-5555-4555-8555-000000000005', 'submitted', 'Request submitted.', 'bhpd.demo@example.com', 'shared', '2026-11-25T15:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000012', '55555555-5555-4555-8555-000000000005', 'proof_uploaded', 'Example proof is ready to review.', 'owner.demo@example.com', 'shared', '2026-11-26T18:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000013', '55555555-5555-4555-8555-000000000005', 'correction_requested', 'Please spell the division name in full.', 'bhpd.demo@example.com', 'shared', '2026-11-27T17:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000014', '55555555-5555-4555-8555-000000000011', 'submitted', 'Request submitted.', 'wssc.demo@example.com', 'shared', '2026-11-28T16:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000015', '55555555-5555-4555-8555-000000000012', 'submitted', 'Request submitted.', 'wssc.demo@example.com', 'shared', '2026-11-19T15:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000016', '55555555-5555-4555-8555-000000000012', 'proof_uploaded', 'Example proof is ready to review.', 'owner.demo@example.com', 'shared', '2026-11-21T18:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000017', '55555555-5555-4555-8555-000000000013', 'submitted', 'Request submitted.', 'wssc.demo@example.com', 'shared', '2026-11-10T15:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000018', '55555555-5555-4555-8555-000000000013', 'proof_uploaded', 'Example proof is ready to review.', 'owner.demo@example.com', 'shared', '2026-11-12T18:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000019', '55555555-5555-4555-8555-000000000013', 'approved', 'Proof approved.', 'wssc.demo@example.com', 'shared', '2026-11-13T16:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000020', '55555555-5555-4555-8555-000000000014', 'submitted', 'Request submitted.', 'wssc.demo@example.com', 'shared', '2026-10-18T15:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000021', '55555555-5555-4555-8555-000000000014', 'proof_uploaded', 'Example proof is ready to review.', 'owner.demo@example.com', 'shared', '2026-10-20T18:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000022', '55555555-5555-4555-8555-000000000014', 'note', 'Print file saved: example-print-file.pdf', 'owner.demo@example.com', 'staff', '2026-10-24T18:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000023', '55555555-5555-4555-8555-000000000014', 'approved', 'Proof approved.', 'wssc.demo@example.com', 'shared', '2026-10-21T16:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000024', '55555555-5555-4555-8555-000000000014', 'completed', 'Marked completed.', 'owner.demo@example.com', 'shared', '2026-10-27T16:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000025', '55555555-5555-4555-8555-000000000015', 'submitted', 'Request submitted.', 'wssc.demo@example.com', 'shared', '2026-11-24T15:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000026', '55555555-5555-4555-8555-000000000015', 'proof_uploaded', 'Example proof is ready to review.', 'owner.demo@example.com', 'shared', '2026-11-25T18:00:00.000Z'),
  ('77777777-7777-4777-8777-000000000027', '55555555-5555-4555-8555-000000000015', 'correction_requested', 'Please send a photo of the damaged door.', 'wssc.demo@example.com', 'shared', '2026-11-26T17:00:00.000Z')
on conflict (id) do nothing;
