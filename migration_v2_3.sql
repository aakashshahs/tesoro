-- Tesoro v2.3 — removes investment holdings that were saved twice, and stops it from happening again.
-- Cause: two folder syncs ran at the same time (the automatic one when the app opened, and the Sync button),
-- and both saved the same statement's holdings. Bank and card transactions were NOT affected: they already
-- have a unique fingerprint per transaction.
--
-- What this does, in one transaction (all or nothing):
--   1. For holdings that came from a statement (source = 'import') and share the same identifier, keeps the
--      FIRST one saved and deletes the later copies. Ledger rows of a deleted copy go with it — the kept
--      holding already has the same rows (each statement row has one fingerprint per holding).
--   2. Adds a unique rule so the same imported holding can never be saved twice again.
-- Holdings you typed in by hand (source = 'manual') are never touched.
-- Safe to run more than once.

begin;

-- what will be removed (shown in the results pane)
select h.name, h.identifier, h.current_value, h.created_at
from holdings h
where h.source = 'import' and h.identifier is not null
  and exists (select 1 from holdings k
              where k.household_id = h.household_id and k.source = 'import' and k.identifier = h.identifier
                and (k.created_at, k.id) < (h.created_at, h.id));

delete from holdings h
where h.source = 'import' and h.identifier is not null
  and exists (select 1 from holdings k
              where k.household_id = h.household_id and k.source = 'import' and k.identifier = h.identifier
                and (k.created_at, k.id) < (h.created_at, h.id));

-- the kept holding's value is recalculated from its own ledger where it has one (SSY, EPF)
update holdings h set current_value = l.total
from (select holding_id, round(sum(amount), 2) as total from holding_txns group by holding_id) l
where l.holding_id = h.id and h.source = 'import' and h.asset_type in ('ssy', 'epf');

create unique index if not exists holdings_import_identifier_key
  on holdings (household_id, identifier) where source = 'import' and identifier is not null;

commit;
