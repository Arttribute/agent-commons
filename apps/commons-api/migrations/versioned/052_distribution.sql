-- Operations issues an immutable revision only after rights and terms are signed.
create table if not exists distribution_offer (
 id uuid primary key default gen_random_uuid(),
 project_id text not null,
 publisher text not null check (publisher in ('commonlab','common-arcade')),
 content_id text not null, revision text not null, title text not null,
 description text not null, min_age smallint not null check (min_age between 0 and 18),
 currency text not null check (currency ~ '^[A-Z]{3}$'),
 price_minor integer not null check (price_minor >= 0),
 publisher_bps integer not null check(publisher_bps between 0 and 10000),
 terms_ref text not null, approved_at timestamptz, expires_at timestamptz not null,
 revoked_at timestamptz, content jsonb not null,
 unique(project_id,publisher,content_id,revision)
);
create table if not exists distribution_grant (
 id uuid primary key default gen_random_uuid(),
 offer_id uuid not null references distribution_offer(id),
 subject uuid not null, receipt text not null unique,
 paid_minor integer not null, publisher_minor integer not null, channel_minor integer not null,
 created_at timestamptz not null default now(), refunded_at timestamptz,
 check(paid_minor=publisher_minor+channel_minor and publisher_minor>=0 and channel_minor>=0)
);
create unique index if not exists distribution_active on distribution_grant(offer_id,subject) where refunded_at is null;
alter table distribution_offer enable row level security;
alter table distribution_grant enable row level security;

-- Execute from the billing service after payment verification only. An exact retry
-- returns the previous grant. A reused receipt cannot cross offers or subjects.
create or replace function distribution_settle(p_project text,p_offer uuid,p_subject uuid,
 p_receipt text,p_currency text,p_amount integer) returns uuid language plpgsql as $$
declare result uuid;
begin
 if p_receipt is null or p_receipt like 'free:%' or length(p_receipt) not between 5 and 180 then
  raise exception 'invalid receipt';
 end if;
 insert into distribution_grant(offer_id,subject,receipt,paid_minor,publisher_minor,channel_minor)
 select id,p_subject,p_receipt,p_amount,share,p_amount-share from (
   select id,(price_minor::bigint*publisher_bps/10000)::integer share
   from distribution_offer where project_id=p_project and id=p_offer and currency=p_currency
     and price_minor=p_amount and price_minor>0 and approved_at<=now()
     and revoked_at is null and expires_at>now()
 ) terms
 on conflict(receipt) do update set receipt=excluded.receipt
 where distribution_grant.subject=excluded.subject and distribution_grant.offer_id=excluded.offer_id
 and distribution_grant.paid_minor=excluded.paid_minor and distribution_grant.refunded_at is null
 returning id into result;
 if result is null then raise exception 'receipt or offer mismatch'; end if;
 return result;
end $$;
revoke all on function distribution_settle(text,uuid,uuid,text,text,integer) from public;
