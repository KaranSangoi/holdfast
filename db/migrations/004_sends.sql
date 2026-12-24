-- Remembers each time someone presses Send in the test area, so the screen can say what became of exactly those.
create table lab_sends (
  id bigserial primary key,
  workspace_id text not null references workspaces on delete cascade,
  kind text not null,
  again boolean not null default false,
  at timestamptz not null default now()
);
create index lab_sends_latest on lab_sends (workspace_id, id desc);
alter table sender_events add column send_id bigint;
create index sender_events_send on sender_events (send_id) where send_id is not null;
create index sender_events_run on sender_events (run_id) where run_id is not null;
