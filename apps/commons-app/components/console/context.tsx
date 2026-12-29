"use client";

import Link, { type LinkProps } from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useDeveloperCopilot } from "@/stores/developer-copilot-store";
import { developerCopilot } from "./copilot";
import { reason } from "@/components/developers/kit";

export type Permission =
  | "workspace.close" | "workspace.edit" | "members.read" | "members.manage" | "activity.read"
  | "projects.create" | "projects.manage" | "keys.read" | "keys.create" | "keys.manage"
  | "playground.run" | "logs.read" | "usage.read" | "limits.manage" | "billing.read" | "billing.manage";

export type Workspace = {
  id: string; name: string; kind: "personal" | "team" | "education"; role: string;
  permissions: Permission[]; members: number; projects: number; createdAt: string;
};
export type Project = {
  id: string; workspaceId: string; name: string; description: string | null;
  environment: "production" | "development" | "staging"; status: string; createdAt: string; mine: boolean;
};
export type PendingInvite = { id: string; workspace: string; role: string; invitedBy: string | null; expiresAt: string };

type Data = { workspaces: Workspace[]; projects: Project[]; invites: PendingInvite[] };
type Console = Data & {
  loading: boolean;
  error: { text: string; signedOut: boolean } | null;
  workspace?: Workspace;
  project?: Project;
  /** Every active project in the workspace that is open. */
  siblings: Project[];
  reload: () => Promise<void>;
  can: (permission: Permission) => boolean;
  choose: (next: { project?: string; workspace?: string }, path?: string) => void;
  /** A console address that keeps the open project. */
  href: (path: string, extra?: Record<string, string | null | undefined>) => string;
};

const Context = createContext<Console | null>(null);
const REMEMBER = "commons-console";

const remembered = () => {
  try {
    return JSON.parse(window.localStorage.getItem(REMEMBER) ?? "{}") as { project?: string; workspace?: string };
  } catch {
    return {};
  }
};

export function ConsoleProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams();
  const [data, setData] = useState<Data>({ workspaces: [], projects: [], invites: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Console["error"]>(null);
  const [last, setLast] = useState<{ project?: string; workspace?: string }>({});

  const reload = useCallback(async () => {
    try {
      const response = await fetch("/api/developers/console", { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const signedOut = response.status === 401;
        setError({ signedOut, text: signedOut ? "Your session has expired. Sign in again to continue." : reason(body, "Your projects could not be loaded.") });
        return;
      }
      setData(body.data);
      setError(null);
    } catch {
      setError({ signedOut: false, text: "Your projects could not be loaded. Check your connection." });
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    setLast(remembered());
    void reload();
  }, [reload]);

  const requestedSpace = query.get("workspace");
  // Deep links from personal Studio must not inherit the last developer team.
  const wanted = {
    project: query.get("project") ?? undefined,
    workspace: pathname === "/developers/logs" && requestedSpace === "personal"
      ? data.workspaces.find((space) => space.kind === "personal")?.id
      : requestedSpace ?? undefined,
  };
  const { workspace, project, siblings } = useMemo(() => {
    const active = data.projects.filter((item) => item.status === "active");
    const byId = (id?: string) => (id ? active.find((item) => item.id === id) : undefined);
    const space = (id?: string) => (id ? data.workspaces.find((item) => item.id === id) : undefined);
    const picked = byId(wanted.project);
    // The address wins, then what was open last, then the first of everything.
    const workspace = space(picked?.workspaceId) ?? space(wanted.workspace) ?? space(byId(last.project)?.workspaceId) ??
      space(last.workspace) ?? data.workspaces.find((item) => active.some((row) => row.workspaceId === item.id)) ?? data.workspaces[0];
    const siblings = active.filter((item) => item.workspaceId === workspace?.id);
    const kept = byId(last.project);
    const project = picked ?? (kept?.workspaceId === workspace?.id ? kept : undefined) ?? siblings[0];
    return { workspace, project, siblings };
  }, [data, last.project, last.workspace, wanted.project, wanted.workspace]);

  const view = query.get("view");
  const moving = query.get("move") === "1";
  useLayoutEffect(() => {
    const page = developerCopilot({ pathname, view, moving, workspace, project });
    useDeveloperCopilot.setState({ page });
    return () => useDeveloperCopilot.setState({ page: null });
  }, [pathname, view, moving, workspace, project]);

  useEffect(() => {
    if (!workspace) return;
    const next = { project: project?.id, workspace: workspace.id };
    window.localStorage.setItem(REMEMBER, JSON.stringify(next));
    setLast((now) => (now.project === next.project && now.workspace === next.workspace ? now : next));
  }, [project?.id, workspace]);

  const href = useCallback<Console["href"]>((path, extra = {}) => {
    const [base, search = ""] = path.split("?");
    const params = new URLSearchParams(search);
    if (project) params.set("project", project.id);
    else if (workspace) params.set("workspace", workspace.id);
    for (const [name, value] of Object.entries(extra)) if (value) params.set(name, value);
    const text = params.toString();
    return text ? `${base}?${text}` : base;
  }, [project, workspace]);

  const choose = useCallback<Console["choose"]>((next, path) => {
    const [base, search = ""] = (path ?? pathname).split("?");
    const params = new URLSearchParams(search);
    // Keep the current log view, but never carry a different workspace's
    // request ID, source, search terms or filters through the switcher.
    if (!path && pathname === "/developers/logs" && (view === "agents" || view === "workflows")) params.set("view", view);
    if (next.project) params.set("project", next.project);
    else if (next.workspace) params.set("workspace", next.workspace);
    setLast(next);
    router.push(`${base}?${params}`);
  }, [pathname, router, view]);

  const can = useCallback((permission: Permission) => {
    const held = workspace?.permissions ?? [];
    if (held.includes(permission)) return true;
    // People look after the projects they made.
    return Boolean(project?.mine) && held.includes("projects.create") && (permission === "projects.manage" || permission === "limits.manage");
  }, [project?.mine, workspace?.permissions]);

  const value = useMemo<Console>(() => ({ ...data, loading, error, workspace, project, siblings, reload, can, choose, href }),
    [data, loading, error, workspace, project, siblings, reload, can, choose, href]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useConsole() {
  const value = useContext(Context);
  if (!value) throw new Error("useConsole needs a ConsoleProvider");
  return value;
}

/** A link inside the console. It keeps the open project in the address. */
export function ConsoleLink({ href, extra, ...props }: Omit<LinkProps, "href"> & React.AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string; extra?: Record<string, string | null | undefined>;
}) {
  const console = useContext(Context);
  return <Link href={console ? console.href(href, extra) : href} {...props} />;
}

/** One value kept in the address, so a page can be shared, reloaded and returned to. */
export function useParam(name: string, fallback = ""): [string, (value: string | null) => void] {
  const query = useSearchParams();
  const set = useCallback((value: string | null) => {
    const params = new URLSearchParams(window.location.search);
    if (value && value !== fallback) params.set(name, value);
    else params.delete(name);
    const text = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${text ? `?${text}` : ""}`);
  }, [fallback, name]);
  return [query.get(name) ?? fallback, set];
}

/** What a page shows while the workspace loads, when it fails, or before a project exists. */
export function useReady() {
  const { loading, error, project, workspace } = useConsole();
  return { loading: loading && !workspace, error, project, workspace };
}
