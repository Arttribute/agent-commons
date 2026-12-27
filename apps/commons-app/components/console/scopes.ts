/** What a key may do, in plain words, grouped the way people think about it. */
export const scopeGroups: { title: string; scopes: { id: string; label: string }[] }[] = [
  { title: "Models", scopes: [
    { id: "runtime:chat", label: "Chat with language models" },
    { id: "runtime:media", label: "Make images, video and music" },
    { id: "runtime:speech", label: "Read text aloud" },
    { id: "runtime:transcribe", label: "Turn recordings into text" },
    { id: "runtime:realtime", label: "Hold live calls" },
    { id: "runtime:decisions", label: "Run checks" },
  ] },
  { title: "Agents", scopes: [
    { id: "agents:run", label: "Run agents" },
    { id: "agents:read", label: "See agents and use them with their tools" },
    { id: "agents:create", label: "Create agents" },
    { id: "agents:write", label: "Change agents" },
  ] },
  { title: "Computers", scopes: [
    { id: "compute:read", label: "See computers and read their files" },
    { id: "compute:write", label: "Wake computers and run commands" },
  ] },
  { title: "Storage", scopes: [
    { id: "storage:read", label: "List and download files" },
    { id: "storage:write", label: "Upload files" },
    { id: "storage:delete", label: "Delete files for good" },
  ] },
  { title: "Records", scopes: [
    { id: "usage:read", label: "See usage" },
    { id: "activity:read", label: "See activity" },
    { id: "billing:read", label: "See spending" },
    { id: "people:credits", label: "See and change people's credits in your app" },
  ] },
  { title: "Courses and games", scopes: [
    { id: "distribution:read", label: "Show licensed courses and games" },
    { id: "distribution:claim", label: "Claim free offers" },
  ] },
];
export const scopeLabel = (id: string) => scopeGroups.flatMap((group) => group.scopes).find((scope) => scope.id === id)?.label ?? id;

const models = scopeGroups[0].scopes.map((scope) => scope.id);
const agents = ["agents:run", "agents:read", "agents:create", "agents:write"];
export const presets: { id: string; label: string; text: string; scopes: string[] }[] = [
  { id: "app", label: "Everything an app needs", text: "Models, agents, computers and files. It cannot delete files.", scopes: [...models, ...agents, "compute:read", "compute:write", "storage:read", "storage:write"] },
  { id: "models", label: "Models only", text: "Chat, media, voice and checks, with storage for what they make.", scopes: [...models, "storage:read", "storage:write"] },
  { id: "agents", label: "Agents and their computers", text: "Create, change and run agents with all of their tools.", scopes: [...agents, "compute:read", "compute:write"] },
  { id: "checked", label: "Checked chat", text: "Run agents for text only, one isolated turn at a time, and check what goes in and out.", scopes: ["agents:run", "runtime:decisions"] },
  { id: "read", label: "Read only", text: "Look at agents, files, usage and spending. It cannot change or spend anything.", scopes: ["agents:read", "compute:read", "storage:read", "usage:read", "activity:read", "billing:read"] },
];
const same = (a: string[], b: string[]) => a.length === b.length && a.every((item) => b.includes(item));
export const presetOf = (scopes: string[]) => presets.find((preset) => same(preset.scopes, scopes));
/** One phrase for a table row. */
export function scopeSummary(scopes: string[]) {
  const preset = presetOf(scopes);
  if (preset) return preset.label;
  if (scopes.length === 1) return scopeLabel(scopes[0]);
  const touched = scopeGroups.filter((group) => group.scopes.some((scope) => scopes.includes(scope.id))).map((group) => group.title.toLowerCase());
  const text = touched.length > 1 ? `${touched.slice(0, -1).join(", ")} and ${touched.at(-1)}` : touched[0] ?? "nothing";
  return text[0].toUpperCase() + text.slice(1);
}
