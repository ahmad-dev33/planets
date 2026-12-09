-- Dig the Planet — production PostgreSQL schema.
--
-- The local dev server persists to a JSON file (see server/store.ts). Deploying
-- to Postgres means implementing the same `Store` interface against these tables.
-- Every balance change is a ledger row; reconciliation asserts SUM(delta) == balance.

begin;

create extension if not exists pgcrypto;

-- ------------------------------------------------------------------ accounts

create table if not exists accounts (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  status        text not null default 'active' check (status in ('active','banned','frozen')),
  country       text,
  birth_year    int,
  flags         jsonb not null default '{}'::jsonb
);

create table if not exists devices (
  device_id     text primary key,
  account_id    uuid not null references accounts(id) on delete cascade,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);
create index if not exists devices_account_idx on devices (account_id);

-- ------------------------------------------------------------------ balances

create table if not exists balances (
  account_id    uuid primary key references accounts(id) on delete cascade,
  dust          bigint not null default 0 check (dust >= 0),
  coins         bigint not null default 0 check (coins >= 0),
  version       bigint not null default 0
);

create table if not exists ledger (
  id            bigserial primary key,
  account_id    uuid not null references accounts(id) on delete cascade,
  currency      text not null check (currency in ('dust','coins','token')),
  delta         bigint not null,
  reason        text not null,
  ref           text,
  created_at    timestamptz not null default now()
);
create index if not exists ledger_account_time_idx on ledger (account_id, created_at);
create unique index if not exists ledger_ref_unique
  on ledger (account_id, reason, ref)
  where ref is not null and reason in ('claim','purchase','ad');

-- ------------------------------------------------------------ planet progress

create table if not exists planet_progress (
  account_id    uuid not null references accounts(id) on delete cascade,
  planet_id     text not null,
  unlocked      boolean not null default false,
  expedition    int not null default 1 check (expedition >= 1),
  clears        int not null default 0 check (clears >= 0),
  first_clear   boolean not null default false,
  hardness      numeric(6,4) not null default 1,
  primary key (account_id, planet_id)
);

create table if not exists expeditions (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null references accounts(id) on delete cascade,
  planet_id     text not null,
  expedition    int not null,
  seed          text not null,
  dug           text[] not null default '{}'::text[],
  damage        jsonb not null default '{}'::jsonb,
  status        text not null default 'active' check (status in ('active','cleared','abandoned')),
  created_at    timestamptz not null default now(),
  cleared_at    timestamptz,
  unique (account_id, planet_id, expedition)
);
create index if not exists expeditions_active_idx
  on expeditions (account_id, status) where status = 'active';

-- ---------------------------------------------------------------- ownership

create table if not exists upgrades (
  account_id    uuid not null references accounts(id) on delete cascade,
  upgrade_id    text not null,
  level         int not null default 1 check (level >= 1),
  primary key (account_id, upgrade_id)
);

create table if not exists cores_owned (
  account_id    uuid not null references accounts(id) on delete cascade,
  core_id       text not null,
  acquired_at   timestamptz not null default now(),
  primary key (account_id, core_id)
);

-- ------------------------------------------------------------------- ads

create table if not exists ad_grants (
  account_id    uuid not null references accounts(id) on delete cascade,
  ssv_id        text not null,
  day           date not null,
  created_at    timestamptz not null default now(),
  primary key (account_id, ssv_id)
);
create index if not exists ad_grants_day_idx on ad_grants (account_id, day);

-- --------------------------------------------------------------- idempotency

create table if not exists idempotency (
  key           text primary key,
  account_id    uuid not null references accounts(id) on delete cascade,
  endpoint      text not null,
  body_hash     text not null,
  status        int not null,
  response      jsonb not null,
  created_at    timestamptz not null default now()
);
create index if not exists idempotency_created_idx on idempotency (created_at);

-- ------------------------------------------------------------------- assets

create table if not exists assets (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null references accounts(id) on delete cascade,
  kind          text not null check (kind in ('erc20','erc721')),
  chain         text not null,
  contract      text not null,
  token_id      numeric,
  tx_hash       text,
  status        text not null default 'pending' check (status in ('pending','confirmed','failed')),
  created_at    timestamptz not null default now(),
  confirmed_at  timestamptz
);
create index if not exists assets_account_idx on assets (account_id, status);

create table if not exists orders (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null references accounts(id) on delete cascade,
  platform      text not null check (platform in ('apple','google')),
  receipt_id    text not null,
  product_id    text not null,
  status        text not null default 'granted' check (status in ('granted','refunded','failed')),
  created_at    timestamptz not null default now(),
  unique (platform, receipt_id)
);

-- ------------------------------------------------------------------ audit

create table if not exists audit_log (
  id            bigserial primary key,
  account_id    uuid,
  actor         text not null check (actor in ('player','admin','system')),
  action        text not null,
  detail        jsonb not null default '{}'::jsonb,
  ip            inet,
  created_at    timestamptz not null default now()
);
create index if not exists audit_account_time_idx on audit_log (account_id, created_at);

commit;

-- Nightly reconciliation (run as a job):
--   select b.account_id, b.dust, b.coins,
--          coalesce(sum(l.delta) filter (where l.currency = 'dust'), 0)  as dust_ledger,
--          coalesce(sum(l.delta) filter (where l.currency = 'coins'), 0) as coins_ledger
--   from balances b
--   left join ledger l on l.account_id = b.account_id
--   group by b.account_id, b.dust, b.coins
--   having b.dust <> coalesce(sum(l.delta) filter (where l.currency = 'dust'), 0)
--       or b.coins <> coalesce(sum(l.delta) filter (where l.currency = 'coins'), 0);
