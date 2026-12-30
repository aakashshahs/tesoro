-- Tesoro v2.2 — split transactions. Safe to run more than once.
-- A split keeps the statement row untouched (so reconciliation still matches the bank) and adds parts that carry the categories.
begin;
alter table transactions add column if not exists split_of uuid references transactions(id) on delete cascade;
create index if not exists transactions_split_of_idx on transactions(split_of) where split_of is not null;
alter table transactions drop constraint if exists transactions_source_check;
alter table transactions add constraint transactions_source_check check (source in ('manual', 'import', 'split'));
commit;
