const models = ['runtime:chat', 'runtime:media', 'runtime:speech', 'runtime:transcribe', 'runtime:realtime', 'runtime:decisions'];
const agents = ['agents:run', 'agents:read', 'agents:create', 'agents:write'];

/** The same choices the console offers when someone creates a key. */
export const access = {
  app: { text: 'Models, agents, computers and files. It cannot delete files.', scopes: [...models, ...agents, 'compute:read', 'compute:write', 'storage:read', 'storage:write'] },
  models: { text: 'Chat, media, voice and checks, with storage for what they make.', scopes: [...models, 'storage:read', 'storage:write'] },
  agents: { text: 'Create, change and run agents with all of their tools.', scopes: [...agents, 'compute:read', 'compute:write'] },
  read: { text: 'Look at agents, files, usage and spending. It cannot change or spend anything.', scopes: ['agents:read', 'compute:read', 'storage:read', 'usage:read', 'activity:read', 'billing:read'] },
} as const;
export type Access = keyof typeof access;

export function scopesFor(name: string): string[] {
  if (!Object.hasOwn(access, name)) throw new Error(`Access must be one of ${Object.keys(access).join(', ')}.`);
  return [...access[name as Access].scopes];
}
