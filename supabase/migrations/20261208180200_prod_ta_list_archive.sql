-- Storage contract for TA confirmation receipts from Bloomscapes v3.1.121.
-- The confirmation command requires a production outbox renderer and worker.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '25s';

create table if not exists prod_private.prod_ta_list_archive (
  command_id uuid not null,
  farm text not null,
  row_id text not null,
  prior_revision uuid not null,
  confirmed_ta_qty integer not null check (confirmed_ta_qty > 0),
  submitted_by text not null,
  submitted_at timestamptz not null,
  flag_receipt jsonb not null,
  event_id uuid not null,
  primary key (command_id, row_id)
);

alter table prod_private.prod_ta_list_archive enable row level security;
alter table prod_private.prod_ta_list_archive force row level security;
revoke all on prod_private.prod_ta_list_archive from public, anon, authenticated, service_role;

commit;
