declare module "*postgres-tls.cjs" {
  type Verified = { rejectUnauthorized: true; ca?: string; servername?: string };
  export function postgresTls(host?: string, setting?: string): Verified | undefined;
  export function postgresConnection(connectionString?: string, setting?: string): {
    connectionString: string | undefined;
    ssl: Verified | undefined;
  };
}
