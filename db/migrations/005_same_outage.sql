-- An app that comes back and drops again within moments is having one outage, not several.
alter table outages add column times int not null default 1;            -- how many times it dropped
alter table outages add column resumed_at timestamptz;                 -- start of the latest drop, when there was more than one
alter table outages add column down_before int not null default 0;     -- seconds down in the earlier drops
