-- Today only looks at the last 24 hours, however many updates there are in total.
create index events_recent on events (workspace_id, (coalesce(received_at, missed_at)) desc);

-- Lists are shown by when things happened, not by when we heard about them.
create index events_by_time on events (workspace_id, sent_at desc, seq desc);
