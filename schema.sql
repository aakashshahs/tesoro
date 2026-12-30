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
  'gold', 'real_estate', 'other', 'cash', 'insurance'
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

-- Family members (children, spouse, parents …) — who gifts, school fees and investments belong to.
-- Not app users: a child has no login. Nicknames are the short names people type in payment notes.
create table family_members (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name         text not null,
  nicknames    text[] not null default '{}',
  relation     text,                      -- self | spouse | child | parent | other
  created_at   timestamptz default now(),
  unique (household_id, name)
);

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
  kind         text not null default 'expense' check (kind in ('expense', 'income', 'investment', 'demat', 'transfer')),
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
  source          text not null default 'manual' check (source in ('manual', 'import', 'split')),
  split_of        uuid references transactions(id) on delete cascade,  -- a part of a split statement row
  import_batch_id uuid references import_batches(id) on delete cascade,
  dedupe_hash     text,                    -- date|amount|narration hash; blocks re-imports
  needs_review    boolean not null default false,  -- Tesoro wasn't sure; shows in the Review inbox
  review_reason   text,
  tags            text[] not null default '{}',     -- free-form labels, e.g. {goa2026,birthday}
  member_id       uuid references family_members(id) on delete set null,  -- whose gift / school fees
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (owner_id, dedupe_hash)
);
create index on transactions (household_id, txn_date desc);
create index on transactions (owner_id, txn_date desc);
create index on transactions using gin (tags);
create index on transactions (member_id) where member_id is not null;
create index transactions_split_of_idx on transactions (split_of) where split_of is not null;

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
  member_id       uuid references family_members(id) on delete set null,  -- family member who holds it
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
  -- insurance only: term / health / life / ulip
  policy_type       text check (policy_type in ('term', 'health', 'life', 'ulip', 'other')),
  cover_amount      numeric(14,2),
  premium_amount    numeric(14,2),
  premium_frequency text check (premium_frequency in ('monthly', 'quarterly', 'half_yearly', 'yearly', 'single')),
  next_premium_due  date,
  tags            text[] not null default '{}',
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
  insert into categories (household_id, name, group_name, kind, is_transfer, sort_order) values
    (hid, 'Household help', 'Household', 'expense', false, 10),
    (hid, 'Electricity & gas', 'Household', 'expense', false, 11),
    (hid, 'Mobile & internet', 'Household', 'expense', false, 12),
    (hid, 'Building & society', 'Household', 'expense', false, 13),
    (hid, 'Home & furniture', 'Household', 'expense', false, 14),
    (hid, 'Household supplies', 'Household', 'expense', false, 15),
    (hid, 'Groceries & food supplies', 'Food', 'expense', false, 20),
    (hid, 'Dining out & delivery', 'Food', 'expense', false, 21),
    (hid, 'School fees', 'Education', 'expense', false, 30),
    (hid, 'Classes & activities', 'Education', 'expense', false, 32),
    (hid, 'Books & supplies', 'Education', 'expense', false, 33),
    (hid, 'Clothes & accessories', 'Lifestyle', 'expense', false, 40),
    (hid, 'Personal care', 'Lifestyle', 'expense', false, 41),
    (hid, 'Entertainment', 'Lifestyle', 'expense', false, 42),
    (hid, 'Gifts given', 'Lifestyle', 'expense', false, 43),
    (hid, 'Donations', 'Lifestyle', 'expense', false, 44),
    (hid, 'Subscriptions', 'Lifestyle', 'expense', false, 45),
    (hid, 'Travel', 'Travel', 'expense', false, 50),
    (hid, 'Fuel & local transport', 'Travel', 'expense', false, 51),
    (hid, 'Health & medical', 'Health', 'expense', false, 60),
    (hid, 'Insurance premiums', 'Finance', 'expense', false, 70),
    (hid, 'Taxes', 'Finance', 'expense', false, 71),
    (hid, 'Loan EMIs', 'Finance', 'expense', false, 72),
    (hid, 'Bank & demat charges', 'Finance', 'expense', false, 73),
    (hid, 'Miscellaneous', 'Other', 'expense', false, 90),
    (hid, 'Uncategorised', 'Other', 'expense', false, 99),
    (hid, 'Salary', 'Income', 'income', false, 100),
    (hid, 'Reimbursements', 'Income', 'income', false, 101),
    (hid, 'Dividends', 'Income', 'income', false, 102),
    (hid, 'Interest', 'Income', 'income', false, 103),
    (hid, 'Refunds & cashback', 'Income', 'income', false, 104),
    (hid, 'Gifts received', 'Income', 'income', false, 105),
    (hid, 'Other income', 'Income', 'income', false, 107),
    (hid, 'Sukanya Samriddhi', 'Investments', 'investment', true, 110),
    (hid, 'Mutual fund SIP', 'Investments', 'investment', true, 111),
    (hid, 'Gold', 'Investments', 'investment', true, 112),
    (hid, 'Other investments', 'Investments', 'investment', true, 113),
    (hid, 'Demat – Zerodha', 'Demat', 'demat', true, 120),
    (hid, 'Demat – HDFC Securities', 'Demat', 'demat', true, 121),
    (hid, 'Demat – other brokers', 'Demat', 'demat', true, 122),
    (hid, 'Credit card bill', 'Transfers', 'transfer', true, 130),
    (hid, 'Self transfer', 'Transfers', 'transfer', true, 131),
    (hid, 'Cash withdrawal', 'Transfers', 'transfer', true, 132),
    (hid, 'Family transfer', 'Transfers', 'transfer', true, 133)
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
alter table family_members     enable row level security;

create policy hh_read  on households        for select using (is_member(id));
create policy hm_read  on household_members for select using (is_member(household_id));

create policy cat_all  on categories     for all using (is_member(household_id)) with check (is_member(household_id));
create policy rule_all on category_rules for all using (is_member(household_id)) with check (is_member(household_id));
create policy fm_all   on family_members for all using (is_member(household_id)) with check (is_member(household_id));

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


-- ---------- Reconciliation, notifications, investment ledgers ----------
alter table import_batches add column if not exists status text not null default 'pass';
alter table import_batches add column if not exists checks jsonb;
alter table import_batches add column if not exists period_from date;
alter table import_batches add column if not exists period_to date;
alter table import_batches add column if not exists opening_balance numeric(14,2);
alter table import_batches add column if not exists closing_balance numeric(14,2);

-- end-of-day balance printed on statements; every new statement must agree with these
create table account_balances (
  account_id   uuid not null references accounts(id) on delete cascade,
  household_id uuid not null references households(id) on delete cascade,
  owner_id     uuid not null default auth.uid() references auth.users(id),
  balance_date date not null,
  balance      numeric(14,2) not null,
  batch_id     uuid references import_batches(id) on delete set null,
  primary key (account_id, balance_date)
);
alter table account_balances enable row level security;
drop policy if exists bal_read on account_balances;
drop policy if exists bal_write on account_balances;
create policy bal_read  on account_balances for select using (is_member(household_id));
create policy bal_write on account_balances for all using (owner_id = auth.uid()) with check (owner_id = auth.uid() and is_member(household_id));

-- things that need your attention (reconciliation gaps, SSY interest, duplicates, premiums …)
create table notifications (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  owner_id     uuid not null default auth.uid() references auth.users(id),
  kind         text not null,
  severity     text not null check (severity in ('fail', 'warn', 'question', 'info')),
  title        text not null,
  body         text,
  ref          jsonb,
  fingerprint  text not null,
  status       text not null default 'open' check (status in ('open', 'resolved')),
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz,
  unique (owner_id, fingerprint)
);
alter table notifications enable row level security;
drop policy if exists notif_own on notifications;
create policy notif_own on notifications for all using (owner_id = auth.uid()) with check (owner_id = auth.uid() and is_member(household_id));

-- money in/out of an investment account (SSY deposits & interest, MF units …)
create table holding_txns (
  id           uuid primary key default gen_random_uuid(),
  holding_id   uuid not null references holdings(id) on delete cascade,
  household_id uuid not null references households(id) on delete cascade,
  txn_date     date not null,
  kind         text not null check (kind in ('opening', 'deposit', 'interest', 'withdrawal', 'buy', 'sell', 'dividend', 'charge')),
  amount       numeric(14,2) not null,
  description  text,
  source       text not null default 'import',
  batch_id     uuid references import_batches(id) on delete set null,
  dedupe_hash  text,
  created_at   timestamptz not null default now(),
  unique (holding_id, dedupe_hash)
);
alter table holding_txns enable row level security;
drop policy if exists htx_all on holding_txns;
create policy htx_all on holding_txns for all using (is_member(household_id)) with check (is_member(household_id));
alter table holdings add column if not exists opened_on date;

-- ---------- Reporting view (respects RLS of the caller) ----------
create view v_spend with (security_invoker = on) as
select t.*, c.name as category_name, c.group_name, c.icon,
       date_trunc('month', t.txn_date)::date as month
from transactions t
left join categories c on c.id = t.category_id
where t.direction = 'debit' and coalesce(c.kind, 'expense') = 'expense';

-- ---------------------------------------------------------------------
-- Table permissions for signed-in users (newer Supabase projects don't add
-- these automatically). Row Level Security still decides which rows each
-- person can see or change. Nothing is granted to signed-out visitors.
-- ---------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke all on all tables in schema public from anon;

-- v2.0 (Phase 0): rules per payee + direction, answers on questions
alter table category_rules add column if not exists tags text[] not null default '{}';
alter table category_rules add column if not exists direction text check (direction in ('debit', 'credit'));
alter table category_rules drop constraint if exists category_rules_household_id_match_text_key;
alter table category_rules drop constraint if exists category_rules_payee_direction_key;
alter table category_rules add constraint category_rules_payee_direction_key unique nulls not distinct (household_id, match_text, direction);
-- 2. Questions keep your answer: the choice, your note, and when.
alter table notifications add column if not exists answer_choice text;
alter table notifications add column if not exists answer text;
alter table notifications add column if not exists answered_at timestamptz;
grant select, insert, update, delete on category_rules, notifications to authenticated;
-- v2.1: family members are per-household data (no names in code)
-- a rule can also remember whose payment it is ("Dance class" → Classes & activities, for one child)
alter table category_rules add column if not exists member_id uuid references family_members(id) on delete set null;
grant select, insert, update, delete on family_members to authenticated;
