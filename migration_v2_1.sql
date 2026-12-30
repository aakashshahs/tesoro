-- =====================================================================
-- Tesoro v2.1 — family members instead of names in category names.
-- Run in Supabase → SQL Editor. One transaction; safe to run more than once.
-- Back up first: Supabase → Database → Backups (or Table editor → Export).
--
--  1. New table family_members (+ row level security, permissions).
--  2. member_id on transactions, holdings and category_rules.
--  3. Every "School fees – <name>" / "Gifts – <name>" category in use becomes a family
--     member <name> (relation child) plus the generic "School fees" / "Gifts received" category.
--     Transactions, rules and budgets move across (transactions and rules keep
--     whose they were in member_id); the emptied old categories are removed.
--     Unused per-person categories are just removed (no member is created for them).
--  4. New households get the generic category list.
--  Safety: every household's transaction count and total are recorded first and
--  checked at the end — if anything differs, the whole upgrade is undone.
--  After running: open Tesoro → Family and add nicknames people use in payment notes.
-- =====================================================================
begin;

-- ---------- 1. family members ----------
create table if not exists family_members (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name         text not null,
  nicknames    text[] not null default '{}',
  relation     text,
  created_at   timestamptz default now(),
  unique (household_id, name)
);
alter table family_members enable row level security;
drop policy if exists fm_all on family_members;
create policy fm_all on family_members for all using (is_member(household_id)) with check (is_member(household_id));
grant select, insert, update, delete on family_members to authenticated;
revoke all on family_members from anon;

-- ---------- 2. whose is it ----------
alter table transactions   add column if not exists member_id uuid references family_members(id) on delete set null;
alter table holdings       add column if not exists member_id uuid references family_members(id) on delete set null;
alter table category_rules add column if not exists member_id uuid references family_members(id) on delete set null;
create index if not exists transactions_member_id_idx on transactions (member_id) where member_id is not null;

-- ---------- safety snapshot ----------
create temp table _v21_before on commit drop as
  select household_id, count(*) as n, coalesce(sum(amount), 0) as total from transactions group by household_id;

-- ---------- 3. personal categories → member + generic category ----------
-- the old per-person categories, e.g. "School fees – Asha" → ('School fees', 'Asha')
create temp table _v21_map on commit drop as
  select c.id as old_id, c.household_id, btrim(substring(c.name from '^School fees – (.+)$')) as person, 'School fees'::text as target
    from categories c where c.name ~ '^School fees – .+$'
  union all
  select c.id, c.household_id, btrim(substring(c.name from '^Gifts – (.+)$')), 'Gifts received'
    from categories c where c.name ~ '^Gifts – .+$';
delete from _v21_map where person is null or person = '';

-- per-person categories nothing uses (e.g. seeded into a household that never used them) are simply removed,
-- so no family member is invented for them
delete from categories c using _v21_map m
  where c.id = m.old_id
    and not exists (select 1 from transactions t where t.category_id = c.id)
    and not exists (select 1 from category_rules r where r.category_id = c.id)
    and not exists (select 1 from budgets b where b.category_id = c.id);
delete from _v21_map m where not exists (select 1 from categories c where c.id = m.old_id);

insert into family_members (household_id, name, relation)
  select distinct household_id, person, 'child' from _v21_map
  on conflict (household_id, name) do nothing;

-- generic categories for every household (no-op where they exist)
insert into categories (household_id, name, group_name, kind, is_transfer, sort_order)
  select h.id, v.name, v.grp, v.kind, false, v.ord
  from households h
  cross join (values ('School fees', 'Education', 'expense', 30), ('Gifts received', 'Income', 'income', 105)) as v(name, grp, kind, ord)
  on conflict (household_id, name) do nothing;

-- resolved: old category → generic category + member
create temp table _v21_move on commit drop as
  select m.old_id, m.household_id, g.id as gen_id, f.id as member_id
  from _v21_map m
  join categories g     on g.household_id = m.household_id and g.name = m.target
  join family_members f on f.household_id = m.household_id and f.name = m.person;

-- expected per (generic category, member) after the move
create temp table _v21_expect on commit drop as
  select x.gen_id, x.member_id,
         (select count(*) from transactions t where t.category_id in (select old_id from _v21_move y where y.gen_id = x.gen_id and y.member_id = x.member_id))
       + (select count(*) from transactions t where t.category_id = x.gen_id and t.member_id = x.member_id) as n
  from (select distinct gen_id, member_id from _v21_move) x;

-- transactions (a member already set by hand is kept)
update transactions t set category_id = mv.gen_id, member_id = coalesce(t.member_id, mv.member_id)
  from _v21_move mv where t.category_id = mv.old_id;

-- rules: the unique key (household, payee, direction) does not include the category, so moving cannot collide
update category_rules r set category_id = mv.gen_id, member_id = coalesce(r.member_id, mv.member_id)
  from _v21_move mv where r.category_id = mv.old_id;

-- budgets: one per (household, owner, category). Budgets landing on the same generic category are merged:
-- amounts added up, the lowest alert % kept; the generic budget (else the lowest id) survives.
create temp table _v21_bud on commit drop as
  select b.id, b.household_id, b.owner_id, mv.gen_id, b.monthly_amount, b.alert_pct, false as is_gen
  from budgets b join _v21_move mv on mv.old_id = b.category_id;
insert into _v21_bud
  select b.id, b.household_id, b.owner_id, b.category_id, b.monthly_amount, b.alert_pct, true
  from budgets b
  where exists (select 1 from _v21_bud x where x.household_id = b.household_id and x.owner_id is not distinct from b.owner_id and x.gen_id = b.category_id);
create temp table _v21_bud_keep on commit drop as
  select distinct on (household_id, owner_id, gen_id) id as keep_id, household_id, owner_id, gen_id
  from _v21_bud order by household_id, owner_id, gen_id, is_gen desc, id::text;
create temp table _v21_bud_total on commit drop as
  select household_id, owner_id, gen_id, sum(monthly_amount) as amount, min(alert_pct) as pct
  from _v21_bud group by household_id, owner_id, gen_id;
delete from budgets where id in (select id from _v21_bud) and id not in (select keep_id from _v21_bud_keep);
update budgets b set category_id = k.gen_id, monthly_amount = tt.amount, alert_pct = tt.pct
  from _v21_bud_keep k
  join _v21_bud_total tt on tt.household_id = k.household_id and tt.owner_id is not distinct from k.owner_id and tt.gen_id = k.gen_id
  where b.id = k.keep_id;

-- remove the emptied per-person categories (only if nothing points at them any more)
delete from categories c using _v21_move mv
  where c.id = mv.old_id
    and not exists (select 1 from transactions t where t.category_id = c.id)
    and not exists (select 1 from category_rules r where r.category_id = c.id)
    and not exists (select 1 from budgets b where b.category_id = c.id);

-- investments whose holder is a family member by name (e.g. an SSY account held as "Asha")
update holdings h set member_id = (
    select f.id from family_members f
    where f.household_id = h.household_id and lower(f.name) = lower(btrim(h.holder_label))
    order by f.name, f.id::text limit 1)
  where h.member_id is null
    and exists (select 1 from family_members f where f.household_id = h.household_id and lower(f.name) = lower(btrim(h.holder_label)));

-- ---------- 4. new households: generic list ----------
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
revoke execute on function seed_categories(uuid) from public, anon, authenticated;

-- ---------- safety check: undo everything if a transaction was lost or changed ----------
do $$
declare bad text; left_over int; short text;
begin
  select string_agg(coalesce(b.household_id, a.household_id)::text || ' before ' || coalesce(b.n, 0) || '/' || coalesce(b.total, 0)
                    || ' after ' || coalesce(a.n, 0) || '/' || coalesce(a.total, 0), '; ')
    into bad
  from _v21_before b
  full join (select household_id, count(*) as n, coalesce(sum(amount), 0) as total from transactions group by household_id) a
    on a.household_id = b.household_id
  where a.n is distinct from b.n or a.total is distinct from b.total;
  if bad is not null then
    raise exception 'Tesoro v2.1 stopped, nothing was changed: transactions differ (%)', bad;
  end if;

  select string_agg(e.gen_id::text || '/' || e.member_id::text || ' expected ' || e.n || ' got ' || a.n, '; ')
    into short
  from _v21_expect e
  cross join lateral (select count(*) as n from transactions t where t.category_id = e.gen_id and t.member_id = e.member_id) a
  where a.n <> e.n;
  if short is not null then
    raise exception 'Tesoro v2.1 stopped, nothing was changed: moved transactions do not add up (%)', short;
  end if;

  select count(*) into left_over from _v21_move mv join categories c on c.id = mv.old_id;
  if left_over > 0 then
    raise exception 'Tesoro v2.1 stopped, nothing was changed: % per-person categories could not be emptied', left_over;
  end if;
end $$;

commit;
