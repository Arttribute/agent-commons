/**
 * Tables behind the developer platform: teammates, invitations, activity and
 * request logs. The platform deploy rolls this container without a separate
 * migration task, so the same SQL runs at startup and from `db:migrate`.
 * Every statement is additive and safe to run again.
 */
export const PLATFORM_SCHEMA = `
alter table commons_workspace add column if not exists closed_at timestamptz;

alter table commons_project add column if not exists description text;
alter table commons_project add column if not exists principal_id text;

alter table commons_project_api_key add column if not exists kind text not null default 'standard';

create table if not exists commons_workspace_invite (
  id text primary key,
  workspace_id text not null references commons_workspace(id) on delete cascade,
  email text not null,
  role text not null check (role in ('owner', 'admin', 'member', 'billing', 'viewer')),
  token_hash text not null unique,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'revoked')),
  invited_by_user_id text not null references "user"(id) on delete cascade,
  accepted_by_user_id text references "user"(id) on delete set null,
  sent_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists commons_workspace_invite_workspace_idx
  on commons_workspace_invite(workspace_id, status);
create index if not exists commons_workspace_invite_email_idx
  on commons_workspace_invite(email, status);

create table if not exists commons_audit_event (
  id bigserial primary key,
  workspace_id text not null references commons_workspace(id) on delete cascade,
  project_id text,
  actor_user_id text,
  action text not null,
  target text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists commons_audit_event_workspace_idx
  on commons_audit_event(workspace_id, id);

-- An owner may invite the person who takes over from them.
do $$ begin
  if exists (select 1 from pg_constraint where conrelid = 'commons_workspace_invite'::regclass
      and conname = 'commons_workspace_invite_role_check' and pg_get_constraintdef(oid) not like '%owner%') then
    alter table commons_workspace_invite drop constraint commons_workspace_invite_role_check;
    alter table commons_workspace_invite add constraint commons_workspace_invite_role_check
      check (role in ('owner', 'admin', 'member', 'billing', 'viewer'));
  end if;
end $$;

alter table commons_api_usage_event add column if not exists api_key_id text;
alter table commons_api_usage_event add column if not exists error_type text;
alter table commons_api_usage_event add column if not exists error_message text;
alter table commons_api_usage_event add column if not exists first_byte_ms integer;
`;
