-- =====================================================================
--  Inventory Tracker — Supabase database setup
--  Paste this whole file into Supabase → SQL Editor → New query → Run.
--  Safe to run once on a new project.
-- =====================================================================

create table if not exists public.locations (
  id          bigint generated always as identity primary key,
  name        text not null unique,
  created_at  timestamptz not null default now()
);

create table if not exists public.vendors (
  id          bigint generated always as identity primary key,
  name        text not null unique,
  contact     text,
  phone       text,
  email       text,
  lead_days   integer check (lead_days is null or lead_days >= 0),
  notes       text,
  created_at  timestamptz not null default now()
);

create table if not exists public.items (
  id             bigint generated always as identity primary key,
  sku            text not null unique,
  name           text not null,
  category       text,
  type           text not null default 'Product' check (type in ('Product','Material')),
  unit           text not null default 'Pcs',
  vendor_id      bigint references public.vendors(id) on delete set null,
  unit_cost      numeric(14,2) not null default 0 check (unit_cost >= 0),
  sell_price     numeric(14,2) not null default 0 check (sell_price >= 0),
  reorder_level  numeric(14,3) not null default 0 check (reorder_level >= 0),
  reorder_qty    numeric(14,3) not null default 0 check (reorder_qty >= 0),
  active         boolean not null default true,
  created_at     timestamptz not null default now()
);

-- Bill of materials: what goes into one unit of a finished item
create table if not exists public.bom (
  id                bigint generated always as identity primary key,
  finished_item_id  bigint not null references public.items(id) on delete cascade,
  material_item_id  bigint not null references public.items(id) on delete cascade,
  qty_per_unit      numeric(14,3) not null check (qty_per_unit > 0),
  created_at        timestamptz not null default now(),
  unique (finished_item_id, material_item_id),
  check (finished_item_id <> material_item_id)
);

-- Every stock movement. Stock = sum of movements (calculated in the app).
create table if not exists public.transactions (
  id              bigint generated always as identity primary key,
  tx_date         date not null default current_date,
  type            text not null check (type in ('purchase','dc','bom','sale','adjustment','transfer','production','consume')),
  item_id         bigint not null references public.items(id) on delete restrict,
  location_id     bigint not null references public.locations(id) on delete restrict,
  to_location_id  bigint references public.locations(id) on delete restrict,
  qty             numeric(14,3) not null,
  unit_price      numeric(14,2),
  unit_cost       numeric(14,2),
  discount        numeric(14,2) not null default 0,
  party           text,          -- vendor or customer
  ref             text,          -- PO / invoice / batch no.
  reason          text,          -- adjustment reason
  notes           text,
  batch_id        uuid,          -- links a production entry to its material usage
  created_by      text default (auth.jwt() ->> 'email'),
  created_at      timestamptz not null default now(),
  check (qty <> 0),
  check (type = 'adjustment' or qty > 0),
  check ((type = 'transfer') = (to_location_id is not null)),
  check (to_location_id is null or to_location_id <> location_id)
);

create index if not exists transactions_item_idx  on public.transactions (item_id);
create index if not exists transactions_date_idx  on public.transactions (tx_date);
create index if not exists transactions_batch_idx on public.transactions (batch_id);
create index if not exists bom_finished_idx       on public.bom (finished_item_id);
create index if not exists bom_material_idx       on public.bom (material_item_id);
create index if not exists items_vendor_idx       on public.items (vendor_id);

-- ---------------------------------------------------------------------
--  Security: only signed-in team members can read or change data.
--  The public "anon" key in config.js can do nothing without a login.
-- ---------------------------------------------------------------------
alter table public.locations    enable row level security;
alter table public.vendors      enable row level security;
alter table public.items        enable row level security;
alter table public.bom          enable row level security;
alter table public.transactions enable row level security;

do $$
declare t text;
begin
  foreach t in array array['locations','vendors','items','bom','transactions'] loop
    execute format('drop policy if exists "team can read" on public.%I', t);
    execute format('drop policy if exists "team can write" on public.%I', t);
    execute format('create policy "team can read" on public.%I for select to authenticated using (true)', t);
    execute format('create policy "team can write" on public.%I for all to authenticated using (true) with check (true)', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Starter data (rename/delete later in the app's Setup tab)
insert into public.locations (name) values ('Main Warehouse') on conflict do nothing;
