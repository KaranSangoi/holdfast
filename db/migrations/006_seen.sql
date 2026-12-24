-- An outage stays at the top of the page until someone has seen it, however many days that takes.
alter table outages add column seen_at timestamptz;
create index events_outage on events (outage_id) where outage_id is not null;
