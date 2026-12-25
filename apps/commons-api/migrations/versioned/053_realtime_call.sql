-- Live voice calls. The row lets any API replica meter, control or finish a
-- call if the replica that opened it goes away. Instructions and audio are
-- never stored. Transcripts are erased an hour after the call ends.
create table if not exists realtime_call (
 id uuid primary key,
 provider_id text not null unique,
 project_id text not null,
 workspace_id text not null,
 principal_id text not null,
 agent_id text,
 model text not null,
 status text not null default 'live' check (status in ('live','ended')),
 config jsonb not null,
 reservation_id text,
 seconds integer not null default 0 check (seconds >= 0),
 checks_usd double precision not null default 0 check (checks_usd >= 0),
 strikes integer not null default 0,
 turns jsonb not null default '[]'::jsonb,
 end_reason text,
 started_at timestamptz not null default now(),
 ends_at timestamptz not null,
 heartbeat_at timestamptz not null default now(),
 ended_at timestamptz
);
create index if not exists realtime_call_live on realtime_call(heartbeat_at) where status = 'live';
create index if not exists realtime_call_project on realtime_call(project_id, started_at desc);
alter table realtime_call enable row level security;
