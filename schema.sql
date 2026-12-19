-- =====================================================================
-- Family Expense & Investment Tracker — Supabase schema (v1)
-- Run once in Supabase: Dashboard → SQL Editor → New query → paste → Run
-- =====================================================================

-- ---------- Types ----------
create type payment_mode as enum (
  'cash', 'credit_card', 'debit_card', 'gpay', 'other_upi',
  'netbanking', 'auto_debit', 'emi'
);
create type txn_visibility as enum ('private', 'shared');
create type account_type  as enum ('bank', 'credit_card', 'cash', 'wallet');
create type asset_type    as enum (
  'stock', 'mutual_fund', 'fd', 'ppf', 'epf', 'nps', 'ssy',
  'gold', 'real_estate', 'other'
);

-- ---------- Household & members ----------
create table households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  invite_code text not null unique default substr(md5(random()::text), 1, 8),
  created_at  timestamptz not null default now()
);

create table household_members (
  household_id uuid not null references households(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  role         text not null default 'member' check (role in ('owner', 'member')),
  joined_at    timestamptz not null default now(),
  primary key (household_id, user_id)
);

-- Membership check used by every policy (security definer avoids RLS recursion)
create or replace function is_member(hid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from household_members
    where household_id = hid and user_id = auth.uid()
  );
$$;

-- ---------- Reference data ----------
create table categories (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name         text not null,
  group_name   text not null,
  icon         text,
  -- transfers (card bill payment, money moved to investments) are excluded
  -- from spend totals so nothing is double counted
  is_transfer  boolean not null default false,
  sort_order   int not null default 100,
  unique (household_id, name)
);

create table accounts (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  owner_id     uuid not null default auth.uid() references auth.users(id),
  name         text not null,              -- e.g. "HDFC Savings", "Axis Credit Card"
  institution  text not null,              -- HDFC Bank, ICICI Bank, SBI, Axis Bank, Cash
  type         account_type not null,
  last4        text check (last4 ~ '^[0-9]{4}$'),
  is_active    boolean not null default true,
  import_mapping   jsonb,                  -- saved column mapping for this bank's statement
  default_upi_mode payment_mode,           -- 'gpay' or 'other_upi' for UPI rows on import
  created_at   timestamptz not null default now()
);

-- ---------- Transactions ----------
create table import_batches (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  owner_id     uuid not null default auth.uid() references auth.users(id),
  account_id   uuid references accounts(id) on delete set null,
  file_name    text not null,
  file_type    text not null,              -- csv | xlsx | pdf
  row_count    int not null default 0,
  imported_at  timestamptz not null default now()
);

create table transactions (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null references households(id) on delete cascade,
  owner_id        uuid not null default auth.uid() references auth.users(id),
  account_id      uuid references accounts(id) on delete set null,
  txn_date        date not null,
  amount          numeric(14,2) not null check (amount > 0),
  direction       text not null default 'debit' check (direction in ('debit', 'credit')),
  description     text,                    -- raw narration from statement
  merchant        text,                    -- cleaned name
  category_id     uuid references categories(id) on delete set null,
  payment_mode    payment_mode not null,
  visibility      txn_visibility not null default 'private',
  source          text not null default 'manual' check (source in ('manual', 'import')),
  import_batch_id uuid references import_batches(id) on delete cascade,
  dedupe_hash     text,                    -- date|amount|narration hash; blocks re-imports
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (owner_id, dedupe_hash)
);
create index on transactions (household_id, txn_date desc);
create index on transactions (owner_id, txn_date desc);

-- Auto-categorisation rules ("narration contains SWIGGY → Dining"),
-- created automatically when a user re-categorises an imported row
create table category_rules (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  match_text   text not null,              -- case-insensitive substring
  category_id  uuid not null references categories(id) on delete cascade,
  payment_mode payment_mode,               -- optional override
  created_at   timestamptz not null default now(),
  unique (household_id, match_text)
);

create table budgets (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null references households(id) on delete cascade,
  owner_id       uuid references auth.users(id),  -- null = household budget
  category_id    uuid references categories(id) on delete cascade, -- null = overall
  monthly_amount numeric(14,2) not null check (monthly_amount > 0),
  alert_pct      int not null default 80 check (alert_pct between 1 and 100),
  unique nulls not distinct (household_id, owner_id, category_id)
);

-- ---------- Investments (visible to the whole household) ----------
create table holdings (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null references households(id) on delete cascade,
  created_by      uuid not null default auth.uid() references auth.users(id),
  holder_label    text not null,           -- "Me", "Wife", "Daughter 1"…
  asset_type      asset_type not null,
  platform        text,                    -- Zerodha, HDFC Sec, ICICI Direct, Religare, HSBC MF (direct)…
  name            text not null,           -- scrip / scheme / "SSY – Daughter 1"
  identifier      text,                    -- ISIN, folio, account ref (no full account numbers)
  quantity        numeric(18,4),
  avg_cost        numeric(14,4),
  invested_amount numeric(14,2),
  current_value   numeric(14,2),
  as_of_date      date not null default current_date,
  maturity_date   date,
  source          text not null default 'manual' check (source in ('manual', 'import')),
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- History for "portfolio over time" charts; one row per holding per update
create table holding_valuations (
  id         uuid primary key default gen_random_uuid(),
  holding_id uuid not null references holdings(id) on delete cascade,
  as_of_date date not null,
  value      numeric(14,2) not null,
  unique (holding_id, as_of_date)
);

-- ---------- updated_at trigger ----------
create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;
create trigger trg_txn_touch     before update on transactions for each row execute function touch_updated_at();
create trigger trg_holding_touch before update on holdings     for each row execute function touch_updated_at();

-- ---------- Standard category checklist ----------
create or replace function seed_categories(hid uuid) returns void
language sql security definer set search_path = public as $$
  insert into categories (household_id, name, group_name, icon, is_transfer, sort_order) values
    (hid, 'Groceries',                'Home',          '🛒', false, 10),
    (hid, 'Rent / Society maintenance','Home',         '🏠', false, 11),
    (hid, 'Electricity & Gas',        'Bills',         '💡', false, 20),
    (hid, 'Mobile & Internet',        'Bills',         '📶', false, 21),
    (hid, 'DTH & OTT subscriptions',  'Bills',         '📺', false, 22),
    (hid, 'Domestic help',            'Home',          '🧹', false, 12),
    (hid, 'Household items',          'Home',          '🧺', false, 13),
    (hid, 'Dining & food delivery',   'Lifestyle',     '🍽️', false, 30),
    (hid, 'Shopping & clothing',      'Lifestyle',     '🛍️', false, 31),
    (hid, 'Personal care',            'Lifestyle',     '💇', false, 32),
    (hid, 'Entertainment',            'Lifestyle',     '🎬', false, 33),
    (hid, 'Fuel',                     'Transport',     '⛽', false, 40),
    (hid, 'Cab / Auto / Metro',       'Transport',     '🚕', false, 41),
    (hid, 'Vehicle service',          'Transport',     '🔧', false, 42),
    (hid, 'School fees & education',  'Kids',          '🎓', false, 50),
    (hid, 'School bus & activities',  'Kids',          '🚌', false, 51),
    (hid, 'Kids essentials',          'Kids',          '🧸', false, 52),
    (hid, 'Doctor & pharmacy',        'Health',        '💊', false, 60),
    (hid, 'Insurance premiums',       'Finance',       '🛡️', false, 70),
    (hid, 'Loan EMIs',                'Finance',       '🏦', false, 71),
    (hid, 'Taxes',                    'Finance',       '🧾', false, 72),
    (hid, 'Travel & holidays',        'Lifestyle',     '✈️', false, 34),
    (hid, 'Gifts & festivals',        'Lifestyle',     '🎁', false, 35),
    (hid, 'Donations',                'Lifestyle',     '🙏', false, 36),
    (hid, 'Credit card bill payment', 'Transfers',     '💳', true,  90),
    (hid, 'Investment / SIP transfer','Transfers',     '📈', true,  91),
    (hid, 'Self transfer',            'Transfers',     '🔁', true,  92),
    (hid, 'Cash withdrawal',          'Transfers',     '🏧', true,  93),
    (hid, 'Salary & income',          'Income',        '💰', false, 95),
    (hid, 'Refunds & cashback',       'Income',        '↩️', false, 96),
    (hid, 'Uncategorised',            'Other',         '❓', false, 99)
  on conflict (household_id, name) do nothing;
$$;

-- ---------- Onboarding RPCs ----------
create or replace function create_household(p_name text, p_display_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  insert into households (name) values (p_name) returning id into hid;
  insert into household_members (household_id, user_id, display_name, role)
    values (hid, auth.uid(), p_display_name, 'owner');
  perform seed_categories(hid);
  insert into accounts (household_id, owner_id, name, institution, type)
    values (hid, auth.uid(), 'Cash', 'Cash', 'cash');
  return hid;
end; $$;

create or replace function join_household(p_code text, p_display_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  select id into hid from households where invite_code = p_code;
  if hid is null then raise exception 'Invalid invite code'; end if;
  insert into household_members (household_id, user_id, display_name)
    values (hid, auth.uid(), p_display_name)
    on conflict do nothing;
  insert into accounts (household_id, owner_id, name, institution, type)
    values (hid, auth.uid(), 'Cash', 'Cash', 'cash');
  return hid;
end; $$;

revoke execute on function seed_categories(uuid) from public, anon, authenticated;
grant  execute on function create_household(text, text), join_household(text, text), is_member(uuid) to authenticated;

-- ---------- Row Level Security ----------
alter table households         enable row level security;
alter table household_members  enable row level security;
alter table categories         enable row level security;
alter table accounts           enable row level security;
alter table import_batches     enable row level security;
alter table transactions       enable row level security;
alter table category_rules     enable row level security;
alter table budgets            enable row level security;
alter table holdings           enable row level security;
alter table holding_valuations enable row level security;

create policy hh_read  on households        for select using (is_member(id));
create policy hm_read  on household_members for select using (is_member(household_id));

create policy cat_all  on categories     for all using (is_member(household_id)) with check (is_member(household_id));
create policy rule_all on category_rules for all using (is_member(household_id)) with check (is_member(household_id));

-- Accounts: both can see names (needed to label shared expenses); only owner edits
create policy acc_read  on accounts for select using (is_member(household_id));
create policy acc_write on accounts for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid() and is_member(household_id));

-- Import history is private to whoever uploaded
create policy imp_own on import_batches for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid() and is_member(household_id));

-- Transactions: own rows always; partner's rows only when marked shared.
-- Both members can edit shared rows; private rows only by their owner.
-- A partner cannot flip a shared row to private (with check blocks it).
-- Delete stays owner-only.
create policy txn_read on transactions for select
  using (owner_id = auth.uid() or (visibility = 'shared' and is_member(household_id)));
create policy txn_ins  on transactions for insert
  with check (owner_id = auth.uid() and is_member(household_id));
create policy txn_upd  on transactions for update
  using (owner_id = auth.uid() or (visibility = 'shared' and is_member(household_id)))
  with check (owner_id = auth.uid() or (visibility = 'shared' and is_member(household_id)));

-- Ownership and household of a row can never change after creation
create or replace function lock_txn_owner() returns trigger language plpgsql as $$
begin
  if new.owner_id <> old.owner_id or new.household_id <> old.household_id then
    raise exception 'owner/household of a transaction cannot be changed';
  end if;
  return new;
end; $$;
create trigger trg_txn_lock_owner before update on transactions
  for each row execute function lock_txn_owner();
create policy txn_del  on transactions for delete
  using (owner_id = auth.uid());

-- Budgets: household budgets (owner_id null) shared; personal budgets private
create policy bud_all on budgets for all
  using (is_member(household_id) and (owner_id is null or owner_id = auth.uid()))
  with check (is_member(household_id) and (owner_id is null or owner_id = auth.uid()));

-- Investments: both members see and edit everything
create policy hold_all on holdings for all
  using (is_member(household_id)) with check (is_member(household_id));
create policy val_all on holding_valuations for all
  using (exists (select 1 from holdings h where h.id = holding_id and is_member(h.household_id)))
  with check (exists (select 1 from holdings h where h.id = holding_id and is_member(h.household_id)));

-- ---------- Reporting view (respects RLS of the caller) ----------
create view v_spend with (security_invoker = on) as
select t.*, c.name as category_name, c.group_name, c.icon,
       date_trunc('month', t.txn_date)::date as month
from transactions t
left join categories c on c.id = t.category_id
where t.direction = 'debit' and coalesce(c.is_transfer, false) = false;
