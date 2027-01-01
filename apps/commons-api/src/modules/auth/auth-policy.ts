/** Only a local instance may opt out. A local .env copied to a deployed
 * process must never switch off authentication or workspace ownership. */
export function requiresAuth(
  flag: 'API_AUTH_REQUIRED' | 'OWNER_AUTH_REQUIRED',
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const deployed = [env.NODE_ENV, env.APP_ENV].some((value) =>
    /^(production|prod|staging|stage)$/i.test(value?.trim() ?? ''),
  );
  return (
    deployed ||
    Boolean(env.ECS_CONTAINER_METADATA_URI_V4) ||
    env[flag] !== 'false'
  );
}
