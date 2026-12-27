"use client";

import { useEffect, useState } from "react";
import { KeyRound, Loader2, MoreHorizontal, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Problem, useLoad } from "@/components/developers/kit";
import { cn } from "@/lib/utils";
import { ConsoleLink, useConsole, useParam, type Project } from "./context";
import { Pick } from "./pick";
import { presetOf, presets, scopeGroups, scopeLabel, scopeSummary } from "./scopes";
import { Confirm, CopyButton, Drawer, Empty, Environment, Field, Gate, Page, Status, Table, Waiting, ago, day, platform, useAction } from "./ui";

export type ApiKey = {
  id: string; projectId: string; keyPrefix: string; name: string; scopes: string[]; status: string;
  expiresAt: string | null; lastUsedAt: string | null; createdAt: string; createdById?: string; createdBy?: string | null;
  /** Whoever made it is no longer in the workspace. */
  creatorLeft?: boolean;
};
export type NewKey = ApiKey & { key: string };

export function Keys() {
  const { project } = useConsole();
  return project ? <List key={project.id} project={project} /> : <Page title="API keys" docs="keys"><Gate>{null}</Gate></Page>;
}

function List({ project }: { project: Project }) {
  const { can } = useConsole();
  const [asked, setAsked] = useParam("new");
  const keys = useLoad<ApiKey[]>(`/api/developers/platform/projects/${project.id}/api-keys`);
  const [made, setMade] = useState<{ key: NewKey; replaces?: { name: string; until: string } } | null>(null);
  const [editing, setEditing] = useState<{ key: ApiKey; what: "rename" | "rotate" | "revoke" | "view" } | null>(null);
  const live = keys.data?.filter((key) => stateOf(key) !== "Revoked") ?? [];
  const orphans = live.filter((key) => key.creatorLeft);
  const gone = keys.data?.filter((key) => stateOf(key) === "Revoked") ?? [];
  const create = can("keys.create") && <Button className="h-9 rounded-lg" onClick={() => setAsked("1")}><Plus strokeWidth={1.75} />Create key</Button>;
  const row = (key: ApiKey) => {
    const state = stateOf(key);
    return (
      <tr key={key.id} className={cn(state === "Revoked" && "text-muted-foreground")}>
        <td><button type="button" className="max-w-52 truncate text-left font-medium hover:underline" onClick={() => setEditing({ key, what: "view" })}>{key.name}</button></td>
        <td><code className="whitespace-nowrap text-xs text-muted-foreground">{key.keyPrefix}…</code></td>
        <td className="max-w-56"><span className="block truncate" title={key.scopes.map(scopeLabel).join("\n")}>{scopeSummary(key.scopes)}</span></td>
        <td className="whitespace-nowrap">{ago(key.lastUsedAt)}</td>
        <td className="whitespace-nowrap"><Status tone={state === "Active" ? "good" : state === "Expired" || state === "Revoked" ? "off" : "warn"}>{state}</Status></td>
        <td className="whitespace-nowrap text-muted-foreground">{key.createdBy ?? "–"}{key.creatorLeft && state !== "Revoked" && <span className="block text-xs text-amber-700 dark:text-amber-400">Has left</span>}</td>
        <td className="w-12 text-right">{state !== "Revoked" && can("keys.create") && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" aria-label={`Actions for ${key.name}`} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><MoreHorizontal className="h-4 w-4" strokeWidth={1.75} /></button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="rounded-lg">
              <DropdownMenuItem onSelect={() => setEditing({ key, what: "rename" })}>Rename</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setEditing({ key, what: "rotate" })}>Replace with a new key</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-red-700 focus:text-red-700 dark:text-red-400" onSelect={() => setEditing({ key, what: "revoke" })}>Revoke</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}</td>
      </tr>
    );
  };
  const head = ["Name", "Key", "Can use", "Last used", "Status", "Created by", { label: "Actions", hide: true }];
  return (
    <Page title="API keys" docs="keys" hint="A key lets your server use this project. Keep it out of browsers, apps and public code." actions={live.length > 0 && create}>
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">Keys for <span className="font-medium text-foreground">{project.name}</span><Environment value={project.environment} /></p>
      {keys.error && <Problem retry={keys.reload}>{keys.error}</Problem>}
      {orphans.length > 0 && can("keys.create") && (
        <p role="status" className="rounded-xl border border-border bg-white px-4 py-3 text-sm leading-6 shadow-card">{orphans.length === 1 ? "One key was" : `${orphans.length} keys were`} made by someone who has left, and who may still have a copy. Choose <span className="font-medium">Replace with a new key</span> in {orphans.length === 1 ? "its" : "each"} menu. The old key keeps working while you change your app.</p>
      )}
      {!keys.data ? !keys.error && <Waiting rows={2} />
        : !live.length ? <Empty icon={KeyRound} title="No keys yet" action={create}>Create one to call models, agents and storage from your own code.</Empty>
        : <Table label="API keys" min="52rem" head={head}>{live.map(row)}</Table>}
      {gone.length > 0 && (
        <details className="group"><summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">Revoked keys ({gone.length})</summary>
          <div className="mt-3"><Table label="Revoked keys" min="52rem" head={head}>{gone.map(row)}</Table></div></details>
      )}
      <CreateKey project={project} open={asked === "1"} onOpenChange={(open) => { if (!open) setAsked(null); }}
        onMade={(key) => { setAsked(null); setMade({ key }); void keys.reload(); }} />
      <Drawer open={Boolean(made)} onOpenChange={(open) => { if (!open) setMade(null); }} title={made?.replaces ? "Your new key" : "Key created"}
        footer={<><Button asChild variant="ghost" className="h-9 rounded-lg"><ConsoleLink href="/developers/start">Make a request</ConsoleLink></Button><Button className="h-9 rounded-lg" onClick={() => setMade(null)}>Done</Button></>}>
        {made && <Secret made={made.key} replaces={made.replaces} />}
      </Drawer>
      <Rename target={editing?.what === "rename" ? editing.key : null} close={() => setEditing(null)} done={() => void keys.reload()} />
      <Rotate target={editing?.what === "rotate" ? editing.key : null} close={() => setEditing(null)}
        done={(key, until, name) => { setEditing(null); setMade({ key, replaces: { name, until } }); void keys.reload(); }} />
      <Confirm open={editing?.what === "revoke"} onOpenChange={(open) => { if (!open) setEditing(null); }} title={`Revoke ${editing?.key.name ?? "key"}?`} action="Revoke key"
        onConfirm={async () => { await platform("DELETE", `api-keys/${editing!.key.id}`); await keys.reload(); }}>
        Anything still using this key stops working at once. This cannot be undone. To change keys without a break, replace it instead.
      </Confirm>
      <Drawer open={editing?.what === "view"} onOpenChange={(open) => { if (!open) setEditing(null); }} title={editing?.key.name ?? "Key"}>
        {editing && <About apiKey={editing.key} />}
      </Drawer>
    </Page>
  );
}

function stateOf(key: ApiKey) {
  if (key.status !== "active") return "Revoked";
  if (!key.expiresAt) return "Active";
  const left = Date.parse(key.expiresAt) - Date.now();
  if (left <= 0) return "Expired";
  const days = Math.ceil(left / 86_400_000);
  return days <= 14 ? `Ends in ${days} ${days === 1 ? "day" : "days"}` : "Active";
}

const lifetimes = [{ id: "", label: "Never" }, { id: "30", label: "In 30 days" }, { id: "90", label: "In 90 days" }, { id: "365", label: "In a year" }];

export function CreateKey({ project, open, onOpenChange, onMade }: { project: Project; open: boolean; onOpenChange: (open: boolean) => void; onMade: (key: NewKey) => void }) {
  const { busy, problem, run, clear } = useAction();
  const [name, setName] = useState("");
  const [preset, setPreset] = useState("app");
  const [scopes, setScopes] = useState<string[]>(presets[0].scopes);
  const [days, setDays] = useState("");
  useEffect(() => { if (open) { setName(""); setPreset("app"); setScopes(presets[0].scopes); setDays(""); clear(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (id: string, on: boolean) => setScopes(on ? [...scopes, id] : scopes.filter((scope) => scope !== id));
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title="Create API key" description={`For ${project.name}`} docs="keyAccess"
      footer={<><Button variant="ghost" className="h-9 rounded-lg" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button form="create-key" type="submit" className="h-9 rounded-lg" disabled={busy || !name.trim() || !scopes.length}>{busy && <Loader2 className="animate-spin" />}Create key</Button></>}>
      <form id="create-key" className="space-y-6" onSubmit={(event) => {
        event.preventDefault();
        void run(async () => onMade(await platform<NewKey>("POST", `projects/${project.id}/api-keys`, {
          name, scopes, expiresAt: days ? new Date(Date.now() + Number(days) * 86_400_000).toISOString() : null,
        })));
      }}>
        <Field label="Name" htmlFor="key-name" note="Where it is used, such as Website server.">
          <Input id="key-name" autoFocus autoComplete="off" className="h-9 rounded-lg" value={name} maxLength={80} placeholder="Website server" onChange={(event) => setName(event.target.value)} />
        </Field>
        <fieldset><legend className="mb-2 text-sm">What it can use</legend>
          <div className="space-y-2">
            {[...presets, { id: "custom", label: "Choose each permission", text: "", scopes: [] }].map((item) => (
              <label key={item.id} className={cn("flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring", preset === item.id ? "border-foreground bg-accent/60" : "border-border hover:bg-accent/40")}>
                <input type="radio" name="preset" className="mt-1 accent-stone-900 dark:accent-stone-200" checked={preset === item.id} onChange={() => { setPreset(item.id); if (item.id !== "custom") setScopes(item.scopes); }} />
                <span className="text-sm">{item.label}{item.text && <span className="block text-xs leading-5 text-muted-foreground">{item.text}</span>}</span>
              </label>
            ))}
          </div>
          {preset === "custom" && (
            <div className="mt-4 space-y-4">
              {scopeGroups.map((group) => (
                <div key={group.title}><p className="mb-1.5 text-xs text-muted-foreground">{group.title}</p>
                  <div className="space-y-1.5">{group.scopes.map((scope) => (
                    <label key={scope.id} className="flex cursor-pointer items-center gap-2.5 text-sm">
                      <Checkbox checked={scopes.includes(scope.id)} onCheckedChange={(on) => toggle(scope.id, on === true)} />
                      <span className="flex-1">{scope.label}</span><code className="text-xs text-muted-foreground">{scope.id}</code>
                    </label>
                  ))}</div></div>
              ))}
              {scopes.includes("agents:run") && !scopes.includes("agents:read") && scopes.some((scope) => /^(runtime|storage|distribution|billing):/.test(scope)) &&
                <p className="rounded-lg bg-muted px-3 py-2 text-xs leading-5 text-muted-foreground">With this set, agents answer in isolated text turns, without their tools or memory. Add &ldquo;See agents&rdquo; to run them whole.</p>}
            </div>
          )}
        </fieldset>
        <Field label="Expires" htmlFor="key-expires"><Pick id="key-expires" label="Expires" value={days} onChange={setDays} options={lifetimes} className="w-full" /></Field>
        {problem && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{problem}</p>}
      </form>
    </Drawer>
  );
}

/** The only time a key is ever shown. */
export function Secret({ made, replaces }: { made: NewKey; replaces?: { name: string; until: string } }) {
  const line = `AGENT_COMMONS_API_KEY=${made.key}`;
  return (
    <div className="space-y-5">
      <p className="text-sm leading-6 text-muted-foreground">Copy it now. For your safety, we keep only a fingerprint and cannot show it again.</p>
      <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 py-1.5 pl-3 pr-1.5"><code className="min-w-0 flex-1 break-all text-xs leading-5">{made.key}</code><CopyButton value={made.key} label="Copy key" text="Copy" className="bg-white shadow-card" /></div>
      <Field label="For your server's environment"><div className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 py-1.5 pl-3 pr-1.5"><code className="min-w-0 flex-1 truncate text-xs">{line}</code><CopyButton value={line} label="Copy line" text="Copy" className="bg-white shadow-card" /></div></Field>
      {replaces && <p className="text-sm leading-6 text-muted-foreground">{Date.parse(replaces.until) > Date.now() ? <>The old key keeps working until {new Date(replaces.until).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}, so you have time to switch.</> : "The old key has stopped working."}</p>}
    </div>
  );
}

function About({ apiKey: key }: { apiKey: ApiKey }) {
  const preset = presetOf(key.scopes);
  return (
    <div className="space-y-6 text-sm">
      <dl className="[&>div]:flex [&>div]:justify-between [&>div]:gap-6 [&>div]:border-t [&>div]:border-border [&>div]:py-2 [&>div:first-child]:border-0 [&_dt]:text-muted-foreground">
        <div><dt>Starts with</dt><dd><code className="text-xs">{key.keyPrefix}</code></dd></div>
        <div><dt>Status</dt><dd>{stateOf(key)}</dd></div>
        <div><dt>Last used</dt><dd>{ago(key.lastUsedAt)}</dd></div>
        <div><dt>Created</dt><dd>{day(key.createdAt)}{key.createdBy && ` by ${key.createdBy}`}</dd></div>
        <div><dt>Expires</dt><dd>{key.expiresAt ? day(key.expiresAt) : "Never"}</dd></div>
      </dl>
      <div><h3 className="mb-2 font-medium">{preset?.label ?? "Permissions"}</h3>
        <ul className="space-y-1.5">{key.scopes.map((scope) => <li key={scope} className="flex justify-between gap-4"><span>{scopeLabel(scope)}</span><code className="text-xs text-muted-foreground">{scope}</code></li>)}</ul></div>
      <p className="text-xs leading-5 text-muted-foreground">Permissions cannot change on a key that exists. Create a new key to use different ones.</p>
      <Button asChild variant="outline" className="h-9 rounded-lg bg-white"><ConsoleLink href="/developers/logs" extra={{ key: key.id }}>See its requests</ConsoleLink></Button>
    </div>
  );
}

function Rename({ target, close, done }: { target: ApiKey | null; close: () => void; done: () => void }) {
  const { busy, problem, run, clear } = useAction();
  const [name, setName] = useState("");
  useEffect(() => { if (target) { setName(target.name); clear(); } }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Drawer open={Boolean(target)} onOpenChange={(open) => { if (!open) close(); }} title="Rename key"
      footer={<><Button variant="ghost" className="h-9 rounded-lg" onClick={close}>Cancel</Button><Button form="rename-key" type="submit" className="h-9 rounded-lg" disabled={busy || !name.trim()}>{busy && <Loader2 className="animate-spin" />}Save</Button></>}>
      <form id="rename-key" onSubmit={(event) => { event.preventDefault(); void run(async () => { await platform("PATCH", `api-keys/${target!.id}`, { name }); done(); close(); }); }}>
        <Field label="Name" htmlFor="rename-key-name"><Input id="rename-key-name" autoFocus autoComplete="off" className="h-9 rounded-lg" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} /></Field>
        {problem && <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">{problem}</p>}
      </form>
    </Drawer>
  );
}

const graces = [{ id: "24", label: "In 24 hours" }, { id: "1", label: "In an hour" }, { id: "168", label: "In 7 days" }, { id: "0", label: "At once" }];
function Rotate({ target, close, done }: { target: ApiKey | null; close: () => void; done: (key: NewKey, until: string, name: string) => void }) {
  const { busy, problem, run, clear } = useAction();
  const [hours, setHours] = useState("24");
  useEffect(() => { if (target) { setHours("24"); clear(); } }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Drawer open={Boolean(target)} onOpenChange={(open) => { if (!open) close(); }} title="Replace key" description={target?.name}
      footer={<><Button variant="ghost" className="h-9 rounded-lg" onClick={close}>Cancel</Button><Button className="h-9 rounded-lg" disabled={busy} onClick={() => void run(async () => {
        const key = await platform<NewKey>("POST", `api-keys/${target!.id}/rotate`, { graceHours: Number(hours) });
        done(key, new Date(Date.now() + Number(hours) * 3_600_000).toISOString(), target!.name);
      })}>{busy && <Loader2 className="animate-spin" />}Create new key</Button></>}>
      <div className="space-y-5">
        <p className="text-sm leading-6 text-muted-foreground">You get a new key with the same name and permissions. The old one keeps working for a while, so you can switch your app over without a break.</p>
        <Field label="The old key stops working" htmlFor="grace"><Pick id="grace" label="The old key stops working" value={hours} onChange={setHours} options={graces} className="w-full" /></Field>
        {problem && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{problem}</p>}
      </div>
    </Drawer>
  );
}
