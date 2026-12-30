-- Tesoro v2.0 (Phase 0) — safe to run more than once. Back up first: Supabase → Database → Backups (or Table editor → Export).
-- 1. Learning rules remember tags and direction; one rule per payee per direction.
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
