# Account run limits

This page covers people and their own agents. Apps that call with a project key
have their own limits, described in [app-capacity.md](app-capacity.md).

The subscription supplies the default concurrent AI run allowance. Trusted
database operations can set an exception in `agent_run_limit_override`, using
the canonical Commons Identity `usr_*` principal. Verify the email in Identity
before applying an exception. Do not key limits by a client-supplied email.

```sql
INSERT INTO agent_run_limit_override (principal_id, max_concurrent_runs, reason)
VALUES ('usr_REPLACE', 50, 'AI Kids Hacker Camp shared account, approved by owner')
ON CONFLICT (principal_id) DO UPDATE
SET max_concurrent_runs = EXCLUDED.max_concurrent_runs,
    reason = EXCLUDED.reason,
    updated_at = now();
```

Changes appear in `/v1/billing/entitlements` and `/v1/billing/subscription` within
60 seconds. Credit reservations enforce the effective limit atomically across
API replicas. The 51st active run is rejected for an account with a limit of 50;
a completed run frees its place. Separate conversations can run concurrently;
the existing one-active-turn guard still protects each individual conversation.

The exception grants no credits, model access, computers, or provider capacity.
Credit debits and provider rate limits continue to apply. The separately hosted
Commons Free inference service retains its own capacity limits.

Delete the principal's row to restore its subscription allowance. There is no
public mutation endpoint; browsers and ordinary authenticated users cannot edit
the exception. Database owners retain their normal operational privileges.
