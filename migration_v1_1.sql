-- =====================================================================
-- Upgrade for databases created with the FIRST schema.sql (sent 28 Nov).
-- Skip this if you are running the new schema.sql on a fresh project.
-- Safe to run more than once.
-- =====================================================================

alter table accounts add column if not exists import_mapping jsonb;
alter table accounts add column if not exists default_upi_mode payment_mode;

-- partner can edit shared expenses
drop policy if exists txn_upd on transactions;
create policy txn_upd  on transactions for update
  using (owner_id = auth.uid() or (visibility = 'shared' and is_member(household_id)))
  with check (owner_id = auth.uid() or (visibility = 'shared' and is_member(household_id)));


create or replace function lock_txn_owner() returns trigger language plpgsql as $$
begin
  if new.owner_id <> old.owner_id or new.household_id <> old.household_id then
    raise exception 'owner/household of a transaction cannot be changed';
  end if;
  return new;
end; $$;
drop trigger if exists trg_txn_lock_owner on transactions;
create trigger trg_txn_lock_owner before update on transactions
  for each row execute function lock_txn_owner();

-- new categories (Cash withdrawal, Salary & income, Refunds & cashback)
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


revoke execute on function seed_categories(uuid) from public, anon, authenticated;
select seed_categories(id) from households;
