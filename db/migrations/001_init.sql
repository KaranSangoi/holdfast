-- One workspace per visitor, so two people testing at once never affect each other.
create table workspaces (
  id text primary key,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  receiver_on boolean not null default true,          -- the "Holdfast itself" switch in the test area
  ask_after_minutes int not null default 60,          -- 0 = always ask before getting missed updates back
  message_url text,                                   -- Slack or Discord address for messages
  compare_at timestamptz,                             -- when to compare our list with the senders' next
  compared_at timestamptz,
  gap_from timestamptz,                               -- set when Holdfast itself was really unreachable
  lab_since timestamptz not null default now()
);

create table sources (
  workspace_id text not null references workspaces on delete cascade,
  name text not null check (name in ('stripe', 'shopify', 'github')),
  secret text not null,
  rejected int not null default 0,                    -- messages with a wrong signature
  rejected_at timestamptz,
  primary key (workspace_id, name)
);

create table apps (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references workspaces on delete cascade,
  name text not null,
  url text not null,
  secret text not null,
  lookup_url text,                                    -- answers "do you already have this order?"
  makes_orders boolean not null default false,        -- hold possible double orders for this app
  skips_repeats boolean not null default false,       -- safe to send again when a reply never came
  test_mode text check (test_mode in ('ok', 'slow', 'down')),
  check_seconds int not null default 30,
  state text not null default 'ok' check (state in ('ok', 'down')),
  catching_up boolean not null default false,
  failures int not null default 0,
  failing_since timestamptz,
  last_problem text,
  next_check_at timestamptz,
  checks int not null default 0,
  created_at timestamptz not null default now()
);
create index apps_workspace on apps (workspace_id, created_at);
create index apps_to_check on apps (next_check_at) where state = 'down';

-- app_id is null when it was Holdfast itself that was down.
create table outages (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references workspaces on delete cascade,
  app_id uuid references apps on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz,
  finished_at timestamptz,                            -- everything it held up is dealt with or handed to a person
  reminded_at timestamptz
);
create index outages_workspace on outages (workspace_id, started_at desc);
create unique index outages_one_open on outages (workspace_id, coalesce(app_id, '00000000-0000-0000-0000-000000000000')) where ended_at is null;

create table events (
  id uuid primary key default gen_random_uuid(),
  seq bigserial,
  workspace_id text not null references workspaces on delete cascade,
  source text not null,
  external_id text not null,                          -- the sender's own ID
  type text not null,
  kind text not null check (kind in ('order', 'refund', 'stock', 'address', 'code', 'other')),
  title text not null,
  subtitle text not null,
  order_no text,
  customer text,
  email text,
  amount int,                                         -- in paise
  currency text,
  details jsonb not null default '[]',
  raw text not null,
  sent_at timestamptz not null,
  received_at timestamptz,                            -- null = the sender has it and we never got it
  missed_at timestamptz,                              -- when we found out it was missing
  outage_id uuid references outages on delete set null,
  repeats int not null default 0,
  status text not null default 'moving' check (status in ('missed', 'moving', 'kept', 'needs', 'recovered', 'ok', 'closed')),
  unique (workspace_id, source, external_id)          -- this line is what makes a repeat harmless
);
create index events_list on events (workspace_id, seq desc);
create index events_by_status on events (workspace_id, status, seq desc);
create index events_same_customer on events (workspace_id, email, amount) where kind = 'order';

-- One slip per event per app. A broken app can only ever hold up its own slips.
create table deliveries (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references workspaces on delete cascade,
  event_id uuid not null references events on delete cascade,
  app_id uuid not null references apps on delete cascade,
  status text not null default 'waiting' check (status in ('waiting', 'sending', 'arrived', 'held', 'closed')),
  priority int not null default 5,                    -- paid orders go first
  tries int not null default 0,                       -- since the app was last known to be fine
  last_result text,
  next_at timestamptz not null default now(),
  lease_until timestamptz,                            -- if a worker dies mid-send, the slip frees itself
  kept boolean not null default false,                -- it had to wait for the app to come back
  outage_id uuid references outages on delete set null,
  sure boolean not null default false,                -- a person said "send it", so skip the double checks
  held_for text check (held_for in ('unclear', 'paid_twice', 'typed_by_hand', 'refused', 'gave_up')),
  note text,
  arrived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (event_id, app_id)
);
create index deliveries_due on deliveries (app_id, priority, created_at) where status = 'waiting';
create index deliveries_sending on deliveries (lease_until) where status = 'sending';
create index deliveries_outage on deliveries (outage_id) where outage_id is not null;

create table attempts (
  id bigserial primary key,
  delivery_id uuid not null references deliveries on delete cascade,
  at timestamptz not null default now(),
  ms int not null,
  result text not null check (result in ('ok', 'down', 'refused', 'unclear', 'skipped')),
  status_code int,
  reply text
);
create index attempts_delivery on attempts (delivery_id, id);

create table messages (
  id bigserial primary key,
  workspace_id text not null references workspaces on delete cascade,
  at timestamptz not null default now(),
  tone text not null check (tone in ('red', 'amber', 'green')),
  body text not null,
  sent boolean not null default false
);
create index messages_workspace on messages (workspace_id, id desc);

-- A heartbeat tells us, after a restart, how long Holdfast itself was gone.
create table beats (name text primary key, at timestamptz not null default now());

-- ---------------------------------------------------------------- test area
-- The test sender's own list. It stands in for the record Stripe keeps on its side.
create table sender_events (
  id bigserial primary key,
  workspace_id text not null references workspaces on delete cascade,
  source text not null,
  external_id text not null,
  type text not null,
  raw text not null,
  run_id bigint,
  send_at timestamptz not null default now(),
  sent_at timestamptz,
  accepted boolean
);
create index sender_events_due on sender_events (send_at) where sent_at is null;
create index sender_events_list on sender_events (workspace_id, id desc);

-- What the test apps really received, so a test can check them instead of trusting us.
create table test_orders (
  id bigserial primary key,
  app_id uuid not null references apps on delete cascade,
  external_id text,                                   -- null = typed in by hand
  order_no text,
  customer text,
  email text,
  amount int,
  times int not null default 1,
  created_at timestamptz not null default now(),
  unique (app_id, external_id)
);

create table lab_runs (
  id bigserial primary key,
  workspace_id text not null references workspaces on delete cascade,
  test text not null,
  step int not null default 0,
  step_at timestamptz not null default now(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  passed boolean,
  result text,
  run_next boolean not null default false
);
create unique index lab_runs_one_active on lab_runs (workspace_id) where finished_at is null;
