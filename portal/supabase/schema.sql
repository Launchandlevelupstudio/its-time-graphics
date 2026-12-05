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
    if tg_op = 'INSERT' then
      new.submitted_by := auth.uid();
    end if;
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
-- Price list
-- Customers do not read price_items or pricing_settings.
-- They call my_price_book(), which returns one unit price for their
-- organization's tier, plus the labor rate and hour rules.
-- supplier_cost stays on the staff side.
-- material_margin is returned by my_price_book(). The owner approved
-- the calculator data, including that margin, as public.
-- ---------------------------------------------------------------------------

do $$ begin
  alter table public.organizations add column price_tier text not null default 'retail';
exception when duplicate_column then null;
end $$;

alter table public.organizations drop constraint if exists organizations_price_tier_chk;
alter table public.organizations
  add constraint organizations_price_tier_chk check (price_tier in ('retail', 'wholesale'));

alter table public.requests add column if not exists quote jsonb;
alter table public.requests add column if not exists client_key text;
create unique index if not exists requests_submitter_client_key_idx
  on public.requests (submitted_by, client_key)
  where client_key is not null and client_key <> '';

create table if not exists public.price_items (
  id uuid primary key default gen_random_uuid(),
  group_name text not null,
  name text not null,
  variant text not null default '',
  unit text not null check (unit in ('sqft', 'item', 'vehicle', 'flat', 'hour')),
  retail_price numeric(12,2) check (retail_price is null or retail_price >= 0),
  wholesale_price numeric(12,2) check (wholesale_price is null or wholesale_price >= 0),
  supplier_cost numeric(12,2) check (supplier_cost is null or supplier_cost >= 0),
  note text not null default '',
  labor_profile text not null default 'item',
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.price_items alter column retail_price drop not null;
alter table public.price_items alter column wholesale_price drop not null;

create table if not exists public.pricing_settings (
  id integer primary key default 1 check (id = 1),
  labor_rate numeric(12,2) not null check (labor_rate >= 0),
  labor_rules jsonb not null default '{}'::jsonb,
  material_margin numeric(8,2) check (material_margin is null or material_margin >= 0),
  updated_at timestamptz not null default now()
);

alter table public.price_items enable row level security;
alter table public.pricing_settings enable row level security;

drop policy if exists price_items_admin on public.price_items;
create policy price_items_admin on public.price_items
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists pricing_settings_admin on public.pricing_settings;
create policy pricing_settings_admin on public.pricing_settings
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on public.price_items from anon, authenticated;
revoke all on public.pricing_settings from anon, authenticated;
grant select, insert, update, delete on public.price_items to authenticated;
grant select, insert, update, delete on public.pricing_settings to authenticated;

create or replace function public.my_price_book()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  tier text;
  rate numeric;
  rules jsonb;
  items jsonb;
  margin numeric;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  if public.is_admin() then
    raise exception 'Open the price list';
  end if;
  select o.price_tier into tier
  from public.profiles p
  join public.organizations o on o.id = p.organization_id
  where p.id = auth.uid();
  if tier is null or tier not in ('retail', 'wholesale') then
    tier := 'retail';
  end if;
  select s.labor_rate, s.labor_rules, s.material_margin into rate, rules, margin
  from public.pricing_settings s
  where s.id = 1;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,
    'group_name', i.group_name,
    'name', i.name,
    'variant', i.variant,
    'unit', i.unit,
    'unit_price', case when tier = 'wholesale' then i.wholesale_price else i.retail_price end,
    'note', i.note,
    'labor_profile', i.labor_profile,
    'sort_order', i.sort_order
  ) order by i.sort_order, i.group_name, i.name, i.variant), '[]'::jsonb)
  into items
  from public.price_items i
  where i.active;
  return jsonb_build_object(
    'tier', tier,
    'labor_rate', coalesce(rate, 0),
    'labor_rules', coalesce(rules, '{}'::jsonb),
    'material_margin', margin,
    'items', items
  );
end;
$$;

-- Same numeric clamps as sanitizeQuote() in portal/js/store.js.
-- Missing, non-numeric, or negative values become 0.
-- Line amounts and the labor rate stop at 1,000,000.
-- material_total, labor_total, and total stop at 10,000,000.
-- Labor hours stop at 1,000.
-- A customer cannot store verified=true. Staff can.
create or replace function public.clamp_quote_number(raw jsonb, max_value numeric)
returns numeric
language plpgsql
immutable
as $$
declare
  n numeric;
begin
  if raw is null or jsonb_typeof(raw) <> 'number' then
    return 0;
  end if;
  begin
    n := (raw #>> '{}')::numeric;
  exception when others then
    return 0;
  end;
  if n = 'NaN'::numeric or n < 0 then
    return 0;
  end if;
  if n > max_value then
    n := max_value;
  end if;
  return round(n, 2);
end;
$$;

create or replace function public.sanitize_quote(payload jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result jsonb;
  line jsonb;
  row jsonb;
  lines jsonb := '[]'::jsonb;
  labor jsonb := '[]'::jsonb;
  n integer := 0;
begin
  if payload is null or jsonb_typeof(payload) <> 'object' then
    return null;
  end if;
  if jsonb_typeof(payload->'lines') = 'array' then
    for line in select value from jsonb_array_elements(payload->'lines')
    loop
      exit when n >= 30;
      n := n + 1;
      if jsonb_typeof(line) <> 'object' then
        continue;
      end if;
      lines := lines || jsonb_build_array(
        line || jsonb_build_object(
          'material', public.clamp_quote_number(line->'material', 1000000)
        )
      );
    end loop;
  end if;
  n := 0;
  if jsonb_typeof(payload->'labor') = 'array' then
    for row in select value from jsonb_array_elements(payload->'labor')
    loop
      exit when n >= 80;
      n := n + 1;
      if jsonb_typeof(row) <> 'object' then
        continue;
      end if;
      labor := labor || jsonb_build_array(
        row || jsonb_build_object(
          'hours', public.clamp_quote_number(row->'hours', 1000),
          'amount', public.clamp_quote_number(row->'amount', 1000000)
        )
      );
    end loop;
  end if;
  result := payload || jsonb_build_object(
    'lines', lines,
    'labor', labor,
    'material_total', public.clamp_quote_number(payload->'material_total', 10000000),
    'labor_total', public.clamp_quote_number(payload->'labor_total', 10000000),
    'total', public.clamp_quote_number(payload->'total', 10000000),
    'labor_rate', public.clamp_quote_number(payload->'labor_rate', 1000000)
  );
  if coalesce(public.is_admin(), false)
     and jsonb_typeof(result->'verified') = 'boolean' then
    return result;
  end if;
  return result || jsonb_build_object('verified', false);
end;
$$;

-- Attach an estimate only to a request the caller submitted, or any request
-- when the caller is staff. The only editable status in this portal is
-- awaiting (the submitted state, before a proof). There is no draft status.
-- A trigger below applies the same rule to a direct update of requests.quote,
-- so this function is not a way around row security.
create or replace function public.attach_estimate(req_id uuid, payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.requests;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  if payload is null or jsonb_typeof(payload) <> 'object' then
    raise exception 'Add an estimate first';
  end if;
  payload := public.sanitize_quote(payload);
  if payload is null then
    raise exception 'Add an estimate first';
  end if;
  select * into r from public.requests where id = req_id;
  if r.id is null then
    raise exception 'Not found';
  end if;
  if r.status is distinct from 'awaiting' then
    raise exception 'This request can no longer be changed';
  end if;
  if not public.is_admin() then
    if r.submitted_by is distinct from auth.uid() then
      raise exception 'Not allowed';
    end if;
    if r.organization_id is distinct from public.my_org() then
      raise exception 'Not allowed';
    end if;
  end if;
  update public.requests
    set quote = payload, updated_at = now()
    where id = req_id;
  insert into public.request_events (request_id, event_type, message, actor_email, audience)
  values (req_id, 'comment', 'Customer attached an estimate for review.', auth.jwt() ->> 'email', 'shared');
  return req_id;
end;
$$;

create or replace function public.guard_estimate_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.quote is not distinct from old.quote then
    return new;
  end if;
  if new.quote is not null then
    if jsonb_typeof(new.quote) <> 'object' then
      raise exception 'Add an estimate first';
    end if;
    new.quote := public.sanitize_quote(new.quote);
  end if;
  if auth.uid() is null then
    return new;
  end if;
  if old.status is distinct from 'awaiting' then
    raise exception 'This request can no longer be changed';
  end if;
  if public.is_admin() then
    return new;
  end if;
  if old.submitted_by is distinct from auth.uid() then
    raise exception 'Not allowed';
  end if;
  if old.organization_id is distinct from public.my_org() then
    raise exception 'Not allowed';
  end if;
  return new;
end;
$$;

drop trigger if exists requests_guard_estimate on public.requests;
create trigger requests_guard_estimate
  before update on public.requests
  for each row execute function public.guard_estimate_update();

-- Replaces the whole price list, and any included labor settings, in one transaction.
-- A failed insert rolls back the delete, so the old list stays.
create or replace function public.replace_price_list(items jsonb, settings jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  inserted integer := 0;
  rate numeric;
  rules jsonb;
  margin numeric;
  has_rate boolean := false;
  has_rules boolean := false;
  has_margin boolean := false;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Not allowed';
  end if;
  if items is null or jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 then
    raise exception 'The price list needs at least one service';
  end if;
  if settings is not null and jsonb_typeof(settings) <> 'object' then
    raise exception 'Hour rules need to be an object';
  end if;
  -- Check labor settings before any delete, so a bad rate cannot clear the list.
  if settings is not null then
    has_rate := settings ? 'labor_rate';
    has_rules := settings ? 'labor_rules';
    has_margin := settings ? 'material_margin';
    if has_rate then
      rate := (settings->>'labor_rate')::numeric;
      if rate is null or rate < 0 then
        raise exception 'Enter a labor rate';
      end if;
    end if;
    if has_rules then
      if jsonb_typeof(settings->'labor_rules') <> 'object' then
        raise exception 'Hour rules need to be an object';
      end if;
      rules := settings->'labor_rules';
    end if;
    if has_margin and jsonb_typeof(settings->'material_margin') <> 'null' then
      margin := (settings->>'material_margin')::numeric;
      if margin is null or margin < 0 or margin >= 1 then
        raise exception 'Enter the margin as a fraction under 1, such as 0.40';
      end if;
    end if;
  end if;

  drop table if exists pg_temp.new_price_items;
  create temporary table pg_temp.new_price_items (
    group_name text,
    name text,
    variant text,
    unit text,
    retail_price numeric,
    wholesale_price numeric,
    supplier_cost numeric,
    note text,
    labor_profile text,
    sort_order integer,
    active boolean
  ) on commit drop;

  insert into pg_temp.new_price_items (
    group_name, name, variant, unit, retail_price, wholesale_price,
    supplier_cost, note, labor_profile, sort_order, active
  )
  select
    left(btrim(x.group_name), 160),
    left(btrim(x.name), 160),
    left(coalesce(btrim(x.variant), ''), 160),
    lower(btrim(coalesce(x.unit, ''))),
    x.retail_price,
    x.wholesale_price,
    x.supplier_cost,
    left(coalesce(x.note, ''), 500),
    left(coalesce(nullif(btrim(x.labor_profile), ''), 'item'), 40),
    coalesce(x.sort_order, 0),
    coalesce(x.active, true)
  from jsonb_to_recordset(items) as x(
    group_name text,
    name text,
    variant text,
    unit text,
    retail_price numeric,
    wholesale_price numeric,
    supplier_cost numeric,
    note text,
    labor_profile text,
    sort_order integer,
    active boolean
  );

  if exists (
    select 1 from pg_temp.new_price_items
    where group_name is null or group_name = ''
      or name is null or name = ''
      or unit not in ('sqft', 'item', 'vehicle', 'flat', 'hour')
      or (retail_price is not null and retail_price < 0)
      or (wholesale_price is not null and wholesale_price < 0)
      or (supplier_cost is not null and supplier_cost < 0)
  ) then
    raise exception 'Check each service for a name, unit, and prices';
  end if;

  -- Same active duplicate key as duplicateActiveKey() in portal/js/quote-calc.js:
  -- labor_profile, name, variant. Active rows only.
  if exists (
    select 1
    from pg_temp.new_price_items
    where coalesce(active, true)
    group by labor_profile, name, variant
    having count(*) > 1
  ) then
    raise exception 'Two active prices use the same name for the same kind';
  end if;

  delete from public.price_items;
  insert into public.price_items (
    group_name, name, variant, unit, retail_price, wholesale_price,
    supplier_cost, note, labor_profile, sort_order, active
  )
  select
    group_name, name, variant, unit, retail_price, wholesale_price,
    supplier_cost, note, labor_profile, sort_order, active
  from pg_temp.new_price_items;
  get diagnostics inserted = row_count;

  if settings is not null then
    -- Fields that were not supplied keep the saved values. A missing labor
    -- rate must not become 0, and a missing margin must not become null.
    insert into public.pricing_settings as saved (id, labor_rate, labor_rules, material_margin)
    select
      1,
      case when has_rate then rate else coalesce(old.labor_rate, 0) end,
      case when has_rules then rules else coalesce(old.labor_rules, '{}'::jsonb) end,
      case when has_margin then margin else old.material_margin end
    from (select 1) as seed
    left join public.pricing_settings as old on old.id = 1
    on conflict (id) do update set
      labor_rate = case when has_rate then excluded.labor_rate else saved.labor_rate end,
      labor_rules = case when has_rules then excluded.labor_rules else saved.labor_rules end,
      material_margin = case when has_margin then excluded.material_margin else saved.material_margin end,
      updated_at = now();
  end if;

  return inserted;
end;
$$;

-- Inserts a request and its submitted event in one transaction.
-- A repeat call with the same client_key from the same person returns the
-- request already stored, so a retry does not create a second one.
-- Auth matches the customer insert policy: own organization, awaiting,
-- and the product area, template, and vehicle must belong to that account.
create or replace function public.submit_request(
  area_id uuid,
  work_type text,
  vals jsonb,
  qty integer,
  note text,
  quote_payload jsonb,
  template_id uuid,
  vehicle_id uuid,
  client_key text,
  event_message text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  existing uuid;
  new_id uuid;
  org uuid;
  key text;
  payload jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  if public.is_admin() then
    raise exception 'Use a customer sign-in to send a request';
  end if;
  org := public.my_org();
  if org is null then
    raise exception 'Not allowed';
  end if;
  if not exists (
    select 1 from public.product_areas
    where id = area_id and organization_id = org
  ) then
    raise exception 'That product area is not on your account';
  end if;
  if template_id is not null and not exists (
    select 1 from public.templates t
    join public.product_areas a on a.id = t.product_area_id
    where t.id = template_id and a.organization_id = org
  ) then
    raise exception 'That template is not on your account';
  end if;
  if vehicle_id is not null and not exists (
    select 1 from public.vehicles
    where id = vehicle_id and organization_id = org
  ) then
    raise exception 'That vehicle is not on your account';
  end if;
  key := left(btrim(coalesce(client_key, '')), 80);
  if key <> '' then
    select r.id into existing
    from public.requests r
    where r.submitted_by = auth.uid() and r.client_key = key;
    if existing is not null then
      return existing;
    end if;
  else
    key := null;
  end if;
  payload := quote_payload;
  if payload is not null then
    if jsonb_typeof(payload) <> 'object' then
      raise exception 'Add an estimate first';
    end if;
    payload := public.sanitize_quote(payload);
  end if;
  insert into public.requests (
    organization_id, product_area_id, template_id, vehicle_id, work_type,
    values, quantity, notes, status, correction_requested, quote, client_key
  ) values (
    org,
    area_id,
    template_id,
    vehicle_id,
    left(btrim(coalesce(work_type, '')), 80),
    coalesce(vals, '{}'::jsonb),
    qty,
    left(coalesce(note, ''), 4000),
    'awaiting',
    false,
    payload,
    key
  )
  returning id into new_id;
  insert into public.request_events (request_id, event_type, message, actor_email, audience)
  values (
    new_id,
    'submitted',
    left(coalesce(nullif(btrim(event_message), ''), 'Request submitted.'), 500),
    auth.jwt() ->> 'email',
    'shared'
  );
  return new_id;
exception
  when unique_violation then
    select r.id into existing
    from public.requests r
    where r.submitted_by = auth.uid() and r.client_key = key;
    if existing is not null then
      return existing;
    end if;
    raise;
end;
$$;

revoke all on function public.my_price_book() from public, anon;
revoke all on function public.attach_estimate(uuid, jsonb) from public, anon;
revoke all on function public.guard_estimate_update() from public, anon, authenticated;
revoke all on function public.replace_price_list(jsonb, jsonb) from public, anon;
revoke all on function public.submit_request(uuid, text, jsonb, integer, text, jsonb, uuid, uuid, text, text) from public, anon;
revoke all on function public.clamp_quote_number(jsonb, numeric) from public, anon, authenticated;
revoke all on function public.sanitize_quote(jsonb) from public, anon, authenticated;
grant execute on function public.my_price_book() to authenticated;
grant execute on function public.attach_estimate(uuid, jsonb) to authenticated;
grant execute on function public.replace_price_list(jsonb, jsonb) to authenticated;
grant execute on function public.submit_request(uuid, text, jsonb, integer, text, jsonb, uuid, uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- EXAMPLE DATA
-- Not real customers, people, vehicles, or artwork.
-- Delete these rows before you go live, or leave them as a sandbox.
-- Profiles are not seeded: a person appears after they accept an invitation.
-- ---------------------------------------------------------------------------

insert into public.organizations (id, name, slug, notes, price_tier, created_at) values
  ('11111111-1111-4111-8111-000000000001', 'Berwyn Heights Police Department', 'berwyn-heights-police-department', 'Example organization. Not a live account.', 'retail', '2026-10-01T15:00:00Z'),
  ('11111111-1111-4111-8111-000000000002', 'WSSC Water', 'wssc-water', 'Example organization. Not a live account.', 'wholesale', '2026-10-01T15:00:00Z')
on conflict (id) do nothing;

insert into public.product_areas (id, organization_id, name, type, config, sort_order, active, created_at) values
  ('22222222-2222-4222-8222-000000000001', '11111111-1111-4111-8111-000000000001', 'Business Cards', 'business_cards', '{"blurb":"","work_types":[]}'::jsonb, 1, true, '2026-10-01T15:00:00Z'),
  ('22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-000000000002', 'Fleet Graphics', 'fleet_graphics', '{"blurb":"","work_types":["Unit numbers","Decals/logos","Striping","Removal","Repair/replacement","Other"]}'::jsonb, 1, true, '2026-10-01T15:00:00Z'),
  ('22222222-2222-4222-8222-000000000003', '11111111-1111-4111-8111-000000000001', 'Estimates', 'other', '{"blurb":"Estimates sent from Get an estimate.","work_types":[]}'::jsonb, 2, true, '2026-10-01T15:00:00Z'),
  ('22222222-2222-4222-8222-000000000004', '11111111-1111-4111-8111-000000000002', 'Estimates', 'other', '{"blurb":"Estimates sent from Get an estimate.","work_types":[]}'::jsonb, 2, true, '2026-10-01T15:00:00Z')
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

-- SHOP_PRICE_LIST_START
-- Shop price list from the owner’s calculator.
-- Null retail_price or wholesale_price means TBD – needs price from owner.
-- Re-running replaces rows whose ids start with bbbbbbbb-bbbb-4bbb-8bbb-
-- and resets the labor rate, hour rules, and material margin.
-- It does not delete prices you added under other ids.
-- Labor is $75/hour. Material margin is 0.40 (cost ÷ 0.60).
-- Design: basic 0.5 h, custom 1.5 h, complex 3 h.
-- Extra weeding: moderate 0.125 h/piece, detailed 0.25 h/piece, rounded to 0.25 h.
-- Press application: $6 retail / $5 trade per print location.
-- Wholesale striping production minimum: $50.
-- Floor graphics installation: $500 retail flat. Trade install is null (TBD).
-- Number application dollars 5, 5, 5, 10, 10 are stored and not applied.

insert into public.pricing_settings (id, labor_rate, labor_rules, material_margin)
values (1, 75, $itg_rules${"round_to":0.25,"design_hours":{"ready":0,"basic":0.5,"custom":1.5,"complex":3},"weeding_hours_per_piece":{"simple":0,"moderate":0.125,"detailed":0.25},"numbers_labor_dollars":{"2–3 inches":5,"4 inches":5,"5–6 inches":5,"7–8 inches":10,"9–10 inches":10},"apply_numbers_labor":false,"press_flat":{"retail":6,"wholesale":5},"wholesale_production_minimum":50,"floor_install_flat":{"retail":500,"wholesale":null},"install_hours":{"striping_per_piece":0,"apparel_per_location":0,"per_sqft":0,"per_item":0,"per_vehicle":0,"per_flat":0,"partial_wrap":0,"full_wrap":0,"removal_per_sqft":0}}$itg_rules$::jsonb, 0.40)
on conflict (id) do update set
  labor_rate = excluded.labor_rate,
  labor_rules = excluded.labor_rules,
  material_margin = excluded.material_margin,
  updated_at = now();

delete from public.price_items
where id::text like 'bbbbbbbb-bbbb-4bbb-8bbb-%';

insert into public.price_items (
  id, group_name, name, variant, unit, retail_price, wholesale_price, supplier_cost, note, labor_profile, sort_order, active
) values
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000001', 'Vehicle graphics', 'Vehicle numbers', '2–3 inches | 2-mil cut vinyl', 'item', 10, null, null, 'Retail price per number location from the source arrays. Wholesale was not listed. Application amounts 5, 5, 5, 10, 10 sit beside these prices; the function was cut off, so they are not added.', 'numbers', 1, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000002', 'Vehicle graphics', 'Vehicle numbers', '2–3 inches | Special print / laminate / cut', 'item', 15, null, null, 'Retail price per number location from the source arrays. Wholesale was not listed. Application amounts 5, 5, 5, 10, 10 sit beside these prices; the function was cut off, so they are not added.', 'numbers', 2, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000003', 'Vehicle graphics', 'Vehicle numbers', '4 inches | 2-mil cut vinyl', 'item', 15, null, null, 'Retail price per number location from the source arrays. Wholesale was not listed. Application amounts 5, 5, 5, 10, 10 sit beside these prices; the function was cut off, so they are not added.', 'numbers', 3, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000004', 'Vehicle graphics', 'Vehicle numbers', '4 inches | Special print / laminate / cut', 'item', 20, null, null, 'Retail price per number location from the source arrays. Wholesale was not listed. Application amounts 5, 5, 5, 10, 10 sit beside these prices; the function was cut off, so they are not added.', 'numbers', 4, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000005', 'Vehicle graphics', 'Vehicle numbers', '5–6 inches | 2-mil cut vinyl', 'item', 20, null, null, 'Retail price per number location from the source arrays. Wholesale was not listed. Application amounts 5, 5, 5, 10, 10 sit beside these prices; the function was cut off, so they are not added.', 'numbers', 5, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000006', 'Vehicle graphics', 'Vehicle numbers', '5–6 inches | Special print / laminate / cut', 'item', 30, null, null, 'Retail price per number location from the source arrays. Wholesale was not listed. Application amounts 5, 5, 5, 10, 10 sit beside these prices; the function was cut off, so they are not added.', 'numbers', 6, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000007', 'Vehicle graphics', 'Vehicle numbers', '7–8 inches | 2-mil cut vinyl', 'item', 25, null, null, 'Retail price per number location from the source arrays. Wholesale was not listed. Application amounts 5, 5, 5, 10, 10 sit beside these prices; the function was cut off, so they are not added.', 'numbers', 7, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000008', 'Vehicle graphics', 'Vehicle numbers', '7–8 inches | Special print / laminate / cut', 'item', 35, null, null, 'Retail price per number location from the source arrays. Wholesale was not listed. Application amounts 5, 5, 5, 10, 10 sit beside these prices; the function was cut off, so they are not added.', 'numbers', 8, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000009', 'Vehicle graphics', 'Vehicle numbers', '9–10 inches | 2-mil cut vinyl', 'item', 35, null, null, 'Retail price per number location from the source arrays. Wholesale was not listed. Application amounts 5, 5, 5, 10, 10 sit beside these prices; the function was cut off, so they are not added.', 'numbers', 9, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000010', 'Vehicle graphics', 'Vehicle numbers', '9–10 inches | Special print / laminate / cut', 'item', 45, null, null, 'Retail price per number location from the source arrays. Wholesale was not listed. Application amounts 5, 5, 5, 10, 10 sit beside these prices; the function was cut off, so they are not added.', 'numbers', 10, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000011', 'Vehicle graphics', 'Door lettering / logos', '', 'sqft', 10, 7, null, 'Printed, laminated graphics only; measure each graphic, not the whole door.', 'sqft', 11, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000012', 'Vehicle graphics', 'Vehicle striping', 'Solid-color cut vinyl', 'sqft', 10, 7, null, 'Simple striping material and production; measure the vinyl used. Design and installation are separate. This is the only striping price in the source. It is the simple solid-color rate.', 'striping', 12, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000013', 'Vehicle graphics', 'Vehicle striping', 'Print — standard vehicle vinyl', 'sqft', null, null, null, 'TBD – needs price from owner. Printed striping was not given its own price. Only the simple solid-color rate ($10 retail / $7 wholesale per sq ft) is in the source.', 'striping', 13, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000014', 'Vehicle graphics', 'Vehicle striping', 'Print — premium cast', 'sqft', null, null, null, 'TBD – needs price from owner. Premium cast striping was not given its own price. Only the simple solid-color rate ($10 retail / $7 wholesale per sq ft) is in the source.', 'striping', 14, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000015', 'Vehicle graphics', 'Fleet graphics package', '', 'vehicle', 900, 750, null, 'Starting allowance for a basic pickup/utility graphics package. Adjust for coverage and material; installation separate.', 'vehicle', 15, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000016', 'Vehicle graphics', 'Partial wrap', '', 'sqft', 9, 6, null, 'Cast printed and laminated graphics; enter actual printed panel area. Installation and design separate.', 'wrap_partial', 16, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000017', 'Vehicle graphics', 'Full wrap', '', 'sqft', 9, 6, null, 'Cast printed and laminated graphics; enter full production panel area, including bleed/overlap. Installation and design separate.', 'wrap_full', 17, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000018', 'Vehicle graphics', 'Reflective graphics', '', 'sqft', 25, 20, null, 'Standard printable reflective graphics only. Installation and artwork separate.', 'sqft', 18, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000019', 'Vehicle graphics', 'HIP reflective graphics', '', 'sqft', 32, 26, null, 'HIP reflective graphics only; fabrication difficulty can increase the price.', 'sqft', 19, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000020', 'Vehicle graphics', 'Chevrons', '', 'sqft', 25, 20, null, 'Standard reflective chevrons only. Use HIP service for HIP material; installation separate.', 'sqft', 20, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000021', 'Vehicle graphics', 'Window perforated film', '', 'sqft', 10, 7, null, 'Printed window perforated film with suitable laminate; installation separate.', 'sqft', 21, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000022', 'Print & cut vinyl', 'Standard print + laminate', '', 'sqft', 8, 5, null, 'Standard printed and laminated vinyl, supplied ready for application.', 'sqft', 22, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000023', 'Print & cut vinyl', 'Cast print + laminate', '', 'sqft', 9, 6, null, 'Cast printed and laminated vinyl, supplied ready for application.', 'sqft', 23, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000024', 'Print & cut vinyl', 'Print on customer vinyl', '', 'sqft', 5, 4, null, 'Print only on customer-supplied material. Lamination and cutting excluded.', 'sqft', 24, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000025', 'Print & cut vinyl', 'Print only', '', 'sqft', 6, 4.5, null, 'Standard vinyl print only; laminate and contour cutting excluded.', 'sqft', 25, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000026', 'Print & cut vinyl', 'Print / laminate / contour-cut', '', 'sqft', 10, 7, null, 'Printed, laminated, contour-cut graphics. Complex weeding may require additional labor.', 'sqft', 26, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000027', 'Print & cut vinyl', 'Cut / weed / mask vinyl', '', 'sqft', 9, 6, null, 'Simple solid-color vinyl lettering, weeded and masked. Detailed artwork may require extra labor.', 'sqft', 27, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000028', 'Print & cut vinyl', 'Stickers / labels', '', 'sqft', 12, 8, null, 'Printed laminated stickers; measure the full production sheet area including spacing and waste.', 'sqft', 28, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000029', 'Print & cut vinyl', 'Decals', '', 'sqft', 10, 7, null, 'Standard printed and laminated contour-cut decals; use production area including spacing.', 'sqft', 29, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000030', 'Signs & banners', 'Yard signs', '', 'item', 30, 22, null, 'One 18 × 24 inch, single-sided printed corrugated-plastic sign, standard stake included. Adjust for size, sides, and quantity.', 'sign', 30, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000031', 'Signs & banners', 'Coroplast signs', '', 'sqft', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it.', 'sign', 31, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000032', 'Signs & banners', 'PVC signs', '', 'sqft', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it.', 'sign', 32, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000033', 'Signs & banners', 'Aluminum / ACM signs', '', 'sqft', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it.', 'sign', 33, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000034', 'Signs & banners', 'Acrylic signs', '', 'sqft', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it.', 'sign', 34, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000035', 'Signs & banners', 'Vehicle magnets', '', 'item', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it.', 'item', 35, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000036', 'Signs & banners', 'Retractable banner', '', 'item', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it.', 'item', 36, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000037', 'Signs & banners', 'A-frame signs', '', 'item', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it.', 'item', 37, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000038', 'Signs & banners', 'Fabric / stretch backdrop', '', 'sqft', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it.', 'sign', 38, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000039', 'Signs & banners', 'Rigid / foam-board signs', '', 'sqft', 12, 8, null, 'Standard printed foam-board sign. Specialty substrates, mounting, and hardware extra.', 'sign', 39, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000040', 'Signs & banners', 'Posters / photo board', '', 'sqft', 8, 6, null, 'Standard photo-board print; enter finished size.', 'sqft', 40, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000041', 'Signs & banners', 'Standard banner', '', 'sqft', 7, 5, null, 'Standard printed vinyl banner with basic hems and grommets. Installation separate.', 'sign', 41, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000042', 'Signs & banners', 'Mesh banner', '', 'sqft', 8, 6, null, 'Printed mesh banner with basic finishing. Installation separate.', 'sign', 42, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000043', 'Signs & banners', 'Flags', '', 'item', 175, 135, null, 'Starting allowance for one standard feather flag kit with pole and ground stake. Confirm supplier cost and size.', 'item', 43, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000044', 'Signs & banners', 'Routed / dimensional letters', '', 'item', 335, 275, null, 'Starting allowance for a small letter set; confirm supplier quote, thickness, size, and letter count. Installation separate.', 'item', 44, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000045', 'Signs & banners', 'Window graphics', '', 'sqft', 10, 7, null, 'Standard printed or cut window graphics; installation separate.', 'sqft', 45, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000046', 'Signs & banners', 'Wall graphics', '', 'sqft', 10, 7, null, 'Printed laminated wall graphics; specialty wall media or surface prep extra. Installation separate.', 'sqft', 46, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000047', 'Signs & banners', 'Floor graphics', '', 'sqft', 7.5, 5.5, null, 'Floor-rated print and laminate only. Suggested flat installation $500; 10 × 10 feet plus install totals $1,250 retail.', 'floor', 47, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000048', 'Events & displays', 'Backdrop wrap — customer panels', '', 'sqft', 10, 7, null, 'Printed laminated vinyl only on customer-supplied panels. Wrapping labor is separate.', 'sqft', 48, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000049', 'Events & displays', 'Backdrop — fabricated & supplied', '', 'flat', 2850, 2250, null, 'Starting price: 8 × 7 foot main panel, 3 × 6 foot half-moon, and 3 × 6.5 foot insert, fabricated and wrapped. Delivery/on-site setup separate.', 'flat', 49, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000050', 'Events & displays', 'Arch / half-moon / insert panel', '', 'sqft', 20, 15, null, 'Starting allowance for printed rigid panel fabrication. Supports, specialty materials, and on-site installation separate.', 'sqft', 50, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000051', 'Events & displays', 'Foam display cubes / towers', '', 'item', 600, 450, null, 'One five-box foam display, standard custom graphics. Balloons, delivery, and setup excluded.', 'item', 51, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000052', 'Events & displays', 'Cardboard display cubes / towers', '', 'item', 700, 550, null, 'One five-cube printed/wrapped cardboard display. Delivery and setup excluded.', 'item', 52, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000053', 'Events & displays', 'Reusable display structure', '', 'item', 800, 650, null, 'Starting allowance for one five-cube modular reusable display. Verify construction cost and supports.', 'item', 53, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000054', 'Events & displays', 'Freestanding stand / cutout', '', 'item', 650, 500, null, 'One standard custom freestanding cardboard display with graphics. Adjust for dimensions and construction.', 'item', 54, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000055', 'Events & displays', 'Welcome sign', '', 'item', 225, 150, null, 'One custom 24 × 36 inch foam-board welcome sign; easel, delivery, and setup excluded.', 'item', 55, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000056', 'Events & displays', 'Seating chart', '', 'item', 250, 175, null, 'One 24 × 36 inch printed seating chart including basic layout. Extensive edits and easel ext — source note cut off here.', 'item', 56, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000057', 'Events & displays', 'Event foam-board display', '', 'flat', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it. The unit is a placeholder until a price is entered.', 'item', 57, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000058', 'Events & displays', 'Dance-floor / floor graphic', '', 'sqft', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it. The unit is a placeholder until a price is entered.', 'floor', 58, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000059', 'Events & displays', 'Event banner', '', 'sqft', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it. The unit is a placeholder until a price is entered.', 'sign', 59, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000060', 'Events & displays', 'Event package', '', 'flat', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it. The unit is a placeholder until a price is entered.', 'flat', 60, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000061', 'Events & displays', 'Display rental', '', 'flat', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it. The unit is a placeholder until a price is entered.', 'flat', 61, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000062', 'Events & displays', 'Event delivery', '', 'flat', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it. The unit is a placeholder until a price is entered.', 'flat', 62, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000063', 'Events & displays', 'Event setup', '', 'flat', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it. The unit is a placeholder until a price is entered.', 'flat', 63, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000064', 'Events & displays', 'Event removal', '', 'flat', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it. The unit is a placeholder until a price is entered.', 'flat', 64, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000065', 'Apparel & badges', 'DTF graphics applied to apparel', '', 'item', 0, 0, null, '$0 here is not a garment or transfer price. Those are separate rows. Retail starting garment prices are T-shirt $12, apron $15, and hoodie $35. Wholesale garment prices and size-based transfer prices were not in the source.', 'apparel', 65, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000066', 'Apparel & badges', 'Apparel package', '', 'item', 0, 0, null, '$0 here is not a garment or transfer price. Those are separate rows. Retail starting garment prices are T-shirt $12, apron $15, and hoodie $35. Wholesale garment prices and size-based transfer prices were not in the source. Use this when the order is a set of garments.', 'apparel', 66, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000067', 'Apparel & badges', 'PVC badges', '', 'item', null, null, null, 'TBD – needs price from owner. This service is in the catalog. The price table was cut off before it.', 'item', 67, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000068', 'Apparel & badges', 'Standard T-shirt', '', 'item', 12, null, null, 'Suggested starting retail selling price. TBD – needs price from owner for wholesale. An entered blank cost is priced at cost ÷ 0.60.', 'garment', 68, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000069', 'Apparel & badges', 'Apron', '', 'item', 15, null, null, 'Suggested starting retail selling price. TBD – needs price from owner for wholesale. An entered blank cost is priced at cost ÷ 0.60.', 'garment', 69, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000070', 'Apparel & badges', 'Hoodie / sweatshirt', '', 'item', 35, null, null, 'Suggested starting retail selling price. TBD – needs price from owner for wholesale. An entered blank cost is priced at cost ÷ 0.60.', 'garment', 70, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000071', 'Apparel & badges', 'Other garment', '', 'item', null, null, null, 'TBD – needs price from owner. No starting price was listed. Enter the blank cost on the estimate (cost ÷ 0.60) or add a price here.', 'garment', 71, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000072', 'Apparel & badges', 'DTF transfer', 'Up to 4 inches', 'item', null, null, null, 'TBD – needs price from owner. Size-based combined transfer prices were cut off. Enter the transfer order cost on the estimate (cost ÷ 0.60, plus press).', 'transfer', 72, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000073', 'Apparel & badges', 'DTF transfer', 'Up to 8 inches', 'item', null, null, null, 'TBD – needs price from owner. Size-based combined transfer prices were cut off. Enter the transfer order cost on the estimate (cost ÷ 0.60, plus press).', 'transfer', 73, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000074', 'Apparel & badges', 'DTF transfer', 'Up to 12 inches', 'item', null, null, null, 'TBD – needs price from owner. Size-based combined transfer prices were cut off. Enter the transfer order cost on the estimate (cost ÷ 0.60, plus press).', 'transfer', 74, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000075', 'Apparel & badges', 'DTF transfer', 'Over 12 inches', 'item', null, null, null, 'TBD – needs price from owner. Size-based combined transfer prices were cut off. Enter the transfer order cost on the estimate (cost ÷ 0.60, plus press).', 'transfer', 75, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000076', 'Design & labor', 'Design / layout', '', 'hour', 0, 0, null, 'No materials charge. This $0 is not a product price. Design time is Estimated labor at $75/hour: basic 0.5 h, custom 1.5 h, complex 3 h, once for the line.', 'design', 76, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000077', 'Design & labor', 'Artwork recreation / vector work', '', 'hour', 0, 0, null, 'No materials charge. This $0 is not a product price. Design time is Estimated labor at $75/hour: basic 0.5 h, custom 1.5 h, complex 3 h, once for the line.', 'design', 77, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000078', 'Design & labor', 'Installation only', '', 'hour', 0, 0, null, 'No materials charge. This $0 is not a product price. Enter the hours. Estimated labor uses the $75/hour rate. No automatic install formula was in the source.', 'install', 78, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000079', 'Design & labor', 'Graphics removal', '', 'sqft', null, null, null, 'TBD – needs price from owner. No removal rate was in the source.', 'removal', 79, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000080', 'Design & labor', 'Custom service', '', 'flat', null, null, null, 'TBD – needs price from owner. No custom-service price was in the source.', 'flat', 80, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000081', 'Add-ons', 'Gloss laminate', 'finish', 'item', null, null, null, 'TBD – needs price from owner. Named in the calculator. The source says these are suggested selling prices, and the amounts were cut off.', 'addon', 81, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000082', 'Add-ons', 'Matte laminate', 'finish', 'item', null, null, null, 'TBD – needs price from owner. Named in the calculator. The source says these are suggested selling prices, and the amounts were cut off.', 'addon', 82, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000083', 'Add-ons', 'Dry-erase laminate', 'finish', 'item', null, null, null, 'TBD – needs price from owner. Named in the calculator. The source says these are suggested selling prices, and the amounts were cut off.', 'addon', 83, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000084', 'Add-ons', 'Anti-graffiti laminate', 'finish', 'item', null, null, null, 'TBD – needs price from owner. Named in the calculator. The source says these are suggested selling prices, and the amounts were cut off.', 'addon', 84, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000085', 'Add-ons', 'Rounded corners', 'shape', 'item', null, null, null, 'TBD – needs price from owner. Named in the calculator. The source says these are suggested selling prices, and the amounts were cut off.', 'addon', 85, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000086', 'Add-ons', 'Custom contour', 'shape', 'item', null, null, null, 'TBD – needs price from owner. Named in the calculator. The source says these are suggested selling prices, and the amounts were cut off.', 'addon', 86, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000087', 'Add-ons', 'Straight trim', 'edge', 'item', null, null, null, 'TBD – needs price from owner. Named in the calculator. The source says these are suggested selling prices, and the amounts were cut off.', 'addon', 87, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000088', 'Add-ons', 'Reinforced hems', 'edge', 'item', null, null, null, 'TBD – needs price from owner. Named in the calculator. The source says these are suggested selling prices, and the amounts were cut off.', 'addon', 88, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000089', 'Add-ons', 'Pole pocket top', 'edge', 'item', null, null, null, 'TBD – needs price from owner. Named in the calculator. The source says these are suggested selling prices, and the amounts were cut off.', 'addon', 89, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000090', 'Add-ons', 'Pole pockets top and bottom', 'edge', 'item', null, null, null, 'TBD – needs price from owner. Named in the calculator. The source says these are suggested selling prices, and the amounts were cut off.', 'addon', 90, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000091', 'Add-ons', 'Pole pockets sides', 'edge', 'item', null, null, null, 'TBD – needs price from owner. Named in the calculator. The source says these are suggested selling prices, and the amounts were cut off.', 'addon', 91, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000092', 'Add-ons', 'Standard H-stake', 'stake', 'item', null, null, null, 'TBD – needs price from owner. Named in the calculator. The source says these are suggested selling prices, and the amounts were cut off.', 'addon', 92, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000093', 'Add-ons', 'Heavy-duty H-stake', 'stake', 'item', null, null, null, 'TBD – needs price from owner. Named in the calculator. The source says these are suggested selling prices, and the amounts were cut off.', 'addon', 93, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000094', 'Add-ons', 'Grommet', 'grommet', 'item', null, null, null, 'TBD – needs price from owner. Named in the calculator. The source says these are suggested selling prices, and the amounts were cut off.', 'addon', 94, true);
