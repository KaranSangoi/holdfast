-- Today only looks at the last 24 hours, however many updates there are in total.
create index events_recent on events (workspace_id, (coalesce(received_at, missed_at)) desc);
