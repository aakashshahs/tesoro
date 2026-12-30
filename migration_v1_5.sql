-- =====================================================================
-- Tesoro v1.5 upgrade — run ONCE in Supabase → SQL Editor (safe to run again).
-- Includes everything from migration_v1_3.sql, so you can run just this file.
--  • "Bank & cash" and "Insurance" investment types
--  • New category set (Household, Food, Education, … Income, Investments, Demat, Transfers)
--  • Review inbox fields on transactions
--  • Tags on transactions and investments
--  • Reconciliation records, notifications, investment ledgers (SSY)
--  • Your answers as starter rules (cook, maid, school, SSY, self transfer, family…)
-- =====================================================================

alter type asset_type add value if not exists 'cash';
alter type asset_type add value if not exists 'insurance';

alter table holdings add column if not exists policy_type text;
alter table holdings add column if not exists cover_amount numeric(14,2);
alter table holdings add column if not exists premium_amount numeric(14,2);
alter table holdings add column if not exists premium_frequency text;
alter table holdings add column if not exists next_premium_due date;

do $$ begin
  alter table holdings add constraint holdings_policy_type_chk check (policy_type in ('term', 'health', 'life', 'ulip', 'other'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table holdings add constraint holdings_premium_frequency_chk check (premium_frequency in ('monthly', 'quarterly', 'half_yearly', 'yearly', 'single'));
exception when duplicate_object then null; end $$;



-- ---------- v1.5 ----------
alter table categories add column if not exists kind text not null default 'expense';
do $$ begin
  alter table categories add constraint categories_kind_chk check (kind in ('expense', 'income', 'investment', 'demat', 'transfer'));
exception when duplicate_object then null; end $$;
alter table transactions add column if not exists needs_review boolean not null default false;
alter table transactions add column if not exists review_reason text;

-- tags on transactions and investments
alter table transactions add column if not exists tags text[] not null default '{}';
alter table holdings add column if not exists tags text[] not null default '{}';
create index if not exists transactions_tags_idx on transactions using gin (tags);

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
    (hid, 'School fees – Mishka', 'Education', 'expense', false, 30),
    (hid, 'School fees – Siona', 'Education', 'expense', false, 31),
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
    (hid, 'Gifts – Mishka', 'Income', 'income', false, 105),
    (hid, 'Gifts – Siona', 'Income', 'income', false, 106),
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

revoke execute on function seed_categories(uuid) from public, anon, authenticated;
select seed_categories(id) from households;

-- categories that already existed with the same name get the new group/kind
update categories c set group_name = v.grp, kind = v.kind, is_transfer = v.kind not in ('expense', 'income'), sort_order = v.ord
from (values
  ('Household help', 'Household', 'expense', 10),
  ('Electricity & gas', 'Household', 'expense', 11),
  ('Mobile & internet', 'Household', 'expense', 12),
  ('Building & society', 'Household', 'expense', 13),
  ('Home & furniture', 'Household', 'expense', 14),
  ('Household supplies', 'Household', 'expense', 15),
  ('Groceries & food supplies', 'Food', 'expense', 20),
  ('Dining out & delivery', 'Food', 'expense', 21),
  ('School fees – Mishka', 'Education', 'expense', 30),
  ('School fees – Siona', 'Education', 'expense', 31),
  ('Classes & activities', 'Education', 'expense', 32),
  ('Books & supplies', 'Education', 'expense', 33),
  ('Clothes & accessories', 'Lifestyle', 'expense', 40),
  ('Personal care', 'Lifestyle', 'expense', 41),
  ('Entertainment', 'Lifestyle', 'expense', 42),
  ('Gifts given', 'Lifestyle', 'expense', 43),
  ('Donations', 'Lifestyle', 'expense', 44),
  ('Subscriptions', 'Lifestyle', 'expense', 45),
  ('Travel', 'Travel', 'expense', 50),
  ('Fuel & local transport', 'Travel', 'expense', 51),
  ('Health & medical', 'Health', 'expense', 60),
  ('Insurance premiums', 'Finance', 'expense', 70),
  ('Taxes', 'Finance', 'expense', 71),
  ('Loan EMIs', 'Finance', 'expense', 72),
  ('Bank & demat charges', 'Finance', 'expense', 73),
  ('Miscellaneous', 'Other', 'expense', 90),
  ('Uncategorised', 'Other', 'expense', 99),
  ('Salary', 'Income', 'income', 100),
  ('Reimbursements', 'Income', 'income', 101),
  ('Dividends', 'Income', 'income', 102),
  ('Interest', 'Income', 'income', 103),
  ('Refunds & cashback', 'Income', 'income', 104),
  ('Gifts – Mishka', 'Income', 'income', 105),
  ('Gifts – Siona', 'Income', 'income', 106),
  ('Other income', 'Income', 'income', 107),
  ('Sukanya Samriddhi', 'Investments', 'investment', 110),
  ('Mutual fund SIP', 'Investments', 'investment', 111),
  ('Gold', 'Investments', 'investment', 112),
  ('Other investments', 'Investments', 'investment', 113),
  ('Demat – Zerodha', 'Demat', 'demat', 120),
  ('Demat – HDFC Securities', 'Demat', 'demat', 121),
  ('Demat – other brokers', 'Demat', 'demat', 122),
  ('Credit card bill', 'Transfers', 'transfer', 130),
  ('Self transfer', 'Transfers', 'transfer', 131),
  ('Cash withdrawal', 'Transfers', 'transfer', 132),
  ('Family transfer', 'Transfers', 'transfer', 133)
) as v(name, grp, kind, ord)
where c.name = v.name;
-- any other old "transfer" category keeps being left out of spending
update categories set kind = 'transfer' where is_transfer and kind = 'expense';

-- old default categories: remove the ones nothing uses yet
delete from categories c where c.name in ('Groceries', 'Rent / Society maintenance', 'Domestic help', 'Household items', 'Electricity & Gas', 'Mobile & Internet', 'DTH & OTT subscriptions', 'Dining & food delivery', 'Shopping & clothing', 'Gifts & festivals', 'Fuel', 'Cab / Auto / Metro', 'Vehicle service', 'School fees & education', 'School bus & activities', 'Kids essentials', 'Doctor & pharmacy', 'Credit card bill payment', 'Investment / SIP transfer', 'Salary & income', 'Demat (Zerodha)', 'Travel & holidays')
  and not exists (select 1 from transactions t where t.category_id = c.id)
  and not exists (select 1 from budgets b where b.category_id = c.id)
  and not exists (select 1 from category_rules r where r.category_id = c.id);

-- reporting view: only real spending counts
drop view if exists v_spend;
create view v_spend with (security_invoker = on) as
select t.*, c.name as category_name, c.group_name, c.icon,
       date_trunc('month', t.txn_date)::date as month
from transactions t
left join categories c on c.id = t.category_id
where t.direction = 'debit' and coalesce(c.kind, 'expense') = 'expense';


-- ---------- Reconciliation, notifications, investment ledgers ----------
alter table import_batches add column if not exists status text not null default 'pass';
alter table import_batches add column if not exists checks jsonb;
alter table import_batches add column if not exists period_from date;
alter table import_batches add column if not exists period_to date;
alter table import_batches add column if not exists opening_balance numeric(14,2);
alter table import_batches add column if not exists closing_balance numeric(14,2);

-- end-of-day balance printed on statements; every new statement must agree with these
create table if not exists account_balances (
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
create table if not exists notifications (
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
create table if not exists holding_txns (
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

-- your answers as starter rules
insert into category_rules (household_id, match_text, category_id)
select c.household_id, r.match_text, c.id
from (values
  ('savita sunil kadam', 'Household help'),
  ('kadamsavita203', 'Household help'),
  ('chetan sitaram vaje', 'Household help'),
  ('vaje chetan sitaram', 'Household help'),
  ('chetanvaje18121999', 'Household help'),
  ('ois malad', 'School fees – Mishka'),
  ('05012470109002', 'Self transfer'),
  ('55100000381030', 'Sukanya Samriddhi'),
  ('55100001834441', 'Sukanya Samriddhi'),
  ('smita ashok shah', 'Family transfer'),
  ('avani bhansali', 'Family transfer'),
  ('avani aakash shah', 'Family transfer'),
  ('ashok vadilal shah', 'Family transfer'),
  ('avshah885', 'Family transfer'),
  ('50100817218962', 'Family transfer'),
  ('sagar ashok shah', 'Family transfer'),
  ('pritam jewellers', 'Gold'),
  ('011870768997', 'Salary'),
  ('cotecna inspection', 'Salary'),
  ('50200021824352', 'Reimbursements'),
  ('rock avenue plot', 'Building & society')
) as r(match_text, cat_name)
join categories c on c.name = r.cat_name
on conflict (household_id, match_text) do nothing;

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
