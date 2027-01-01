#!/usr/bin/env bash
# Run inside the disposable Postgres service used by CI. There is no
# connection-string option and no production data, credentials or network.
set -euo pipefail
container=${1:?CI Postgres container ID required}
[[ "$container" =~ ^[0-9a-f]{12,64}$ && "${GITHUB_ACTIONS:-}" == true ]] || exit 2
db() { docker exec -i -u postgres "$container" "$@"; }
db createdb drill_source
db createdb drill_restore
db psql -qX -v ON_ERROR_STOP=1 drill_source < apps/commons-identity/migrations/better-auth.sql
db psql -qX -v ON_ERROR_STOP=1 drill_source <<'SQL'
INSERT INTO "user" (id,name,email,"emailVerified") VALUES
  ('alpha','Alpha','alpha@example.invalid',true), ('beta','Beta','beta@example.invalid',true);
INSERT INTO "session" (id,"expiresAt",token,"updatedAt","userId") VALUES
  ('one',now()+interval '1 hour','fixture-one',now(),'alpha'),
  ('two',now()+interval '1 hour','fixture-two',now(),'beta');
CREATE ROLE drill_reader NOLOGIN;
GRANT SELECT ON "session" TO drill_reader;
ALTER TABLE "session" ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_sessions ON "session" TO drill_reader USING ("userId" = 'alpha');
SQL
# Keep the archive on the service container's filesystem. No CI artifacts.
db pg_dump -Fc --file=/tmp/drill.dump drill_source
db pg_restore --single-transaction --exit-on-error --dbname=drill_restore /tmp/drill.dump
db rm /tmp/drill.dump
db psql -qX -v ON_ERROR_STOP=1 drill_restore <<'SQL'
DO $$
BEGIN
  IF (SELECT count(*) FROM "session" s JOIN "user" u ON u.id=s."userId"
      WHERE (u.id, s.token) IN (('alpha','fixture-one'),('beta','fixture-two'))) <> 2 THEN
    RAISE EXCEPTION 'Restored rows do not match';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = '"session"'::regclass AND contype='f') THEN
    RAISE EXCEPTION 'Missing session foreign key';
  END IF;
END $$;
SET ROLE drill_reader;
DO $$
BEGIN
  IF (SELECT array_agg("userId") FROM "session") IS DISTINCT FROM ARRAY['alpha'] THEN
    RAISE EXCEPTION 'Restored row policy does not isolate sessions';
  END IF;
END $$;
SQL
echo 'Synthetic identity backup restored. Rows, foreign key, grants and row policy verified.'
