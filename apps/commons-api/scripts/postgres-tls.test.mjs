import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { test } from 'node:test';
import { postgresConnection, postgresTls } from './postgres-tls.cjs';

test('verify the server certificate and name for managed Postgres even with legacy settings', () => {
  for (const host of ['aws-1-eu-west-1.pooler.supabase.com', 'db.project.supabase.co']) {
    for (const setting of [undefined, 'disable', 'require', 'true']) {
      const options = postgresTls(host, setting);
      assert.equal(options.rejectUnauthorized, true);
      assert.equal(options.servername, host);
      // https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt
      const cert = new X509Certificate(options.ca);
      assert.equal(cert.fingerprint256, '80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA');
      assert.ok(cert.ca && Date.parse(cert.validTo) > Date.now() + 90 * 86400000,
        'Rotate the Supabase CA before it expires');
    }
  }
});

test('preserve the role, password and application options while removing URL TLS overrides', () => {
  const source = 'postgresql://user:a%2Fb%40c@db.project.supabase.co:5432/db?sslmode=disable&sslrootcert=old&ssl=false&application_name=one';
  const result = postgresConnection(source, 'disable');
  assert.equal(result.connectionString, 'postgresql://user:a%2Fb%40c@db.project.supabase.co:5432/db?application_name=one');
  assert.deepEqual(result.ssl, postgresTls('db.project.supabase.co'));
  assert.equal(postgresTls('localhost', 'disable'), undefined);
  assert.equal(postgresTls('db.example.org', 'require').rejectUnauthorized, true);
  assert.equal(postgresTls('db.project.supabase.co.example.org', 'require').ca, undefined);
});
