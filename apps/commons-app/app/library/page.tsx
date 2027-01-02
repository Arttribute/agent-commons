"use client";
import dynamic from "next/dynamic";
import { desktopApiFetch } from "@/lib/desktop-api-fetch";


import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DashboardSideBar } from "@/components/layout/dashboard-side-bar";
import { PageTitle } from "@/components/layout/page-header";
import { CommonsAppsBar } from "@/components/plugins/apps-bar";
import { SeedanceGenerator } from "@/components/canvas/seedance-generator";
import { MeetingAccess } from "@/components/library/meeting-access";
import { AgentAvatar } from "@/components/agents/agent-avatar";
import { useAgents } from "@/hooks/use-agents";
import { useAuth } from "@/context/AuthContext";
import { useWorkspaceMode } from "@/context/WorkspaceModeContext";
import { normalizePrincipalId } from "@/lib/principal-id";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  AppWindow,
  PenLine,
  Cloud,
  Download,
  FileCode2,
  FileText,
  Film,
  Filter,
  Grid2X2,
  Heart,
  Image as ImageIcon,
  LayoutList,
  LibraryBig,
  Link2,
  Loader2,
  Lock,
  MoreHorizontal,
  Play,
  Search,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { canRender, RenderedThumbnail } from "@/components/artifacts/rendered-thumbnail";
import { ArtifactIcon } from "@/components/artifacts/artifact-icon";
import { useCanvasStore } from "@/stores/canvas-store";
import { apiErrorMessage } from "@/lib/api-error";
import {
  artifactKind,
  artifactLabel,
  artifactTitle,
  isCodeArtifact,
  isPagedDocument,
  prettyBytes,
} from "@/lib/artifacts";

const NewDesign = dynamic(() => import("@/components/design/new-design"), { ssr: false });

type LibraryItem = {
  itemId: string;
  name: string;
  description?: string | null;
  kind: string;
  mimeType: string;
  sizeBytes: number;
  source: string;
  status: string;
  visibility: string;
  sourceAgentId?: string | null;
  sourceSessionId?: string | null;
  sessionTitle?: string | null;
  textPreview?: string | null;
  previewUrl?: string | null;
  canLoadVideoThumbnail?: boolean;
  metadata?: Record<string, unknown>;
  isFavorite: boolean;
  /** Private Local only: the file may never be copied to Cloud. */
  keepOnDevice?: boolean;
  /** Private Local only: a Cloud copy exists. */
  cloudItemId?: string | null;
  createdAt: string;
  updatedAt: string;
};

type Grant = {
  grantId: string;
  subjectType: string;
  subjectId: string;
  permission: string;
};
type ItemDetail = LibraryItem & {
  grants: Grant[];
  blobs: Array<{ storageProvider: string }>;
};

const tabs = [
  ["all", "All", LibraryBig],
  ["images", "Images", ImageIcon],
  ["documents", "Documents", FileText],
  ["media", "Media", Film],
  ["apps", "Apps", AppWindow],
] as const;

export default function LibraryPage() {
  const { authState } = useAuth();
  const { mode, desktop } = useWorkspaceMode();
  const local = mode === "private-local";
  const userAddress = normalizePrincipalId(authState.walletAddress);
  const { agents } = useAgents(userAddress || undefined);
  const agentsById = useMemo(() => new Map(agents.map((a) => [a.agentId, a])), [agents]);
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [designOpen, setDesignOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [view, setView] = useState("all");
  const [source, setSource] = useState("all");
  const [favorites, setFavorites] = useState(false);
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [groupByChat, setGroupByChat] = useState(false);
  const [selected, setSelected] = useState<ItemDetail | null>(null);
  const router = useRouter();
  const remember = useCanvasStore((state) => state.remember);
  const [grantType, setGrantType] = useState<"agent" | "user" | "workspace">(
    "agent",
  );
  const [grantId, setGrantId] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (query.trim()) params.set("query", query.trim());
    if (view !== "all") params.set("view", view);
    if (source !== "all") params.set("source", source);
    if (favorites) params.set("favorite", "true");
    try {
      const response = await desktopApiFetch(`/api/library?${params}`, {
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(apiErrorMessage(data, "Could not load library"));
      const list: LibraryItem[] = Array.isArray(data) ? data : data?.data || [];
      setItems(list);
      remember(list);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load library",
      );
    } finally {
      setLoading(false);
    }
  }, [query, view, source, favorites, remember]);

  useEffect(() => {
    const timer = setTimeout(load, 180);
    return () => clearTimeout(timer);
  }, [load]);

  const groups = useMemo<Array<[string, LibraryItem[]]>>(() => {
    if (!groupByChat) return [["All artifacts", items]];
    const grouped = new Map<string, LibraryItem[]>();
    for (const item of items) {
      const label =
        item.sessionTitle ||
        (item.source === "upload"
          ? "Uploaded directly"
          : "Created outside a chat");
      grouped.set(label, [...(grouped.get(label) || []), item]);
    }
    return [...grouped.entries()];
  }, [groupByChat, items]);

  async function upload(files: FileList | null, provider?: "s3" | "ipfs") {
    if (!files?.length) return;
    if (
      !local && provider === "ipfs" &&
      !window.confirm(
        "IPFS files are publicly addressable and may remain available after deletion. Publish these files to IPFS?",
      )
    )
      return;
    setUploading(true);
    setError("");
    setNotice("");
    try {
      const body = new FormData();
      [...files].forEach((file) => body.append("files", file));
      if (provider) body.set("storageProvider", provider);
      const response = await desktopApiFetch("/api/files/upload", {
        method: "POST",
        body,
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(apiErrorMessage(data, "Upload failed"));
      const uploaded = Array.isArray(data?.data) ? data.data : [];
      const reused = uploaded.filter(
        (item: { reused?: boolean }) => item.reused,
      );
      if (reused.length) {
        setNotice(
          reused.length === uploaded.length
            ? `${reused.length === 1 ? "This file was" : "These files were"} already in your Library, so the existing ${reused.length === 1 ? "item was" : "items were"} reused.`
            : `${reused.length} duplicate ${reused.length === 1 ? "file was" : "files were"} reused from your Library; only new files were uploaded.`,
        );
      }
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Upload failed");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function mutate(
    itemId: string,
    method: "PATCH" | "DELETE",
    body?: unknown,
  ) {
    const response = await desktopApiFetch(`/api/library/${itemId}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) throw new Error("Library update failed");
    await load();
  }

  async function download(item: LibraryItem) {
    if (local) { await window.agentCommonsLocal?.openLibraryItem(item.itemId); return; }
    const response = await desktopApiFetch(`/api/library/${item.itemId}/download`);
    const data = await response.json();
    if (data?.url) window.open(data.url, "_blank", "noopener,noreferrer");
  }

  async function saveToLocal(item: LibraryItem) {
    try {
      setError("");
      await window.agentCommonsDesktop?.importCloudLibraryItemToLocal(item.itemId, item.name, item.mimeType);
      setNotice(`${item.name} was copied to your Local Library.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not copy the file to Local"); }
  }

  async function shareLink(item: LibraryItem) {
    const response = await desktopApiFetch(`/api/library/${item.itemId}/share-links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
      }),
    });
    const data = await response.json();
    if (!response.ok || !data?.url)
      throw new Error(data?.message || "Could not create share link");
    await navigator.clipboard.writeText(data.url);
  }

  async function openAccess(item: LibraryItem) {
    const response = await desktopApiFetch(`/api/library/${item.itemId}`);
    const data = await response.json();
    if (response.ok) setSelected(data);
  }

  async function addGrant() {
    if (!selected || !grantId.trim()) return;
    const response = await desktopApiFetch(`/api/library/${selected.itemId}/grants`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subjectType: grantType,
        subjectId: grantId.trim(),
        permission: "read",
      }),
    });
    if (!response.ok) return;
    setGrantId("");
    await openAccess(selected);
  }

  return (
    <div className="h-app overflow-hidden bg-page text-stone-950">
      <div className="flex h-app flex-col md:flex-row">
        <DashboardSideBar username={userAddress} />
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1500px] px-5 py-6 sm:px-8 lg:px-12">
            <header className="flex flex-col gap-4 pb-3 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <PageTitle title="Library" />
                <p className="mt-1.5 text-sm text-muted-foreground">
                  Private files, images, documents, and apps created with your
                  agents.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative min-w-[240px] flex-1 lg:w-80">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search names and contents"
                    className="h-9 bg-white pl-9"
                  />
                </div>
                <input
                  ref={inputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const provider = e.currentTarget.dataset.provider as
                      | "s3"
                      | "ipfs"
                      | undefined;
                    delete e.currentTarget.dataset.provider;
                    upload(e.target.files, provider);
                  }}
                />
                <CommonsAppsBar />
                {!local && designOpen && <NewDesign close={() => setDesignOpen(false)} />}
                {!local && <Button variant="outline" size="sm" onClick={() => setDesignOpen(true)} aria-label="New design">
                  <PenLine size={15} /><span className="hidden md:inline">New design</span>
                </Button>}
                {!local && userAddress && <SeedanceGenerator key={userAddress} principalId={userAddress} onGenerated={load} />}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Add to library"
                      title="Add to library"
                      disabled={uploading}
                      className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full border border-border bg-background text-foreground shadow-card transition-colors hover:bg-muted disabled:opacity-50"
                    >
                      {uploading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Upload className="h-4 w-4" strokeWidth={1.75} />
                      )}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => inputRef.current?.click()}>
                      <ShieldCheck />
                      {local ? "Add files from this computer" : "Upload using account default"}
                    </DropdownMenuItem>
                    {!local && <>
                    <DropdownMenuItem
                      onClick={() => {
                        inputRef.current?.setAttribute("data-provider", "s3");
                        inputRef.current?.click();
                      }}
                    >
                      <Upload />
                      Upload privately to S3
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        inputRef.current?.setAttribute("data-provider", "ipfs");
                        inputRef.current?.click();
                      }}
                    >
                      <Link2 />
                      Publish to IPFS
                    </DropdownMenuItem>
                    </>}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </header>

            <div className="flex flex-wrap items-center justify-between gap-3 py-4">
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-stone-100 p-1">
                {tabs.map(([id, label, Icon]) => (
                  <button
                    key={id}
                    onClick={() => setView(id)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm",
                      view === id
                        ? "bg-white font-medium shadow-sm"
                        : "text-stone-500 hover:text-stone-900",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm">
                      <Filter className="mr-1.5 h-4 w-4" />
                      {source === "all"
                        ? "Any source"
                        : source.replace("_", " ")}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {["all", "upload", "agent_generated", "code_project"].map(
                      (value) => (
                        <DropdownMenuItem
                          key={value}
                          onClick={() => setSource(value)}
                        >
                          {value === "all"
                            ? "Any source"
                            : value.replace("_", " ")}
                        </DropdownMenuItem>
                      ),
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button
                  variant={favorites ? "secondary" : "ghost"}
                  size="icon"
                  onClick={() => setFavorites((v) => !v)}
                  title="Favorites"
                >
                  <Heart
                    className={cn("h-4 w-4", favorites && "fill-current")}
                  />
                </Button>
                <Button
                  variant={groupByChat ? "secondary" : "ghost"}
                  size="sm"
                  onClick={() => setGroupByChat((v) => !v)}
                >
                  By chat
                </Button>
                <Button
                  variant={layout === "grid" ? "secondary" : "ghost"}
                  size="icon"
                  aria-label="Grid view"
                  onClick={() => setLayout("grid")}
                >
                  <Grid2X2 className="h-4 w-4" />
                </Button>
                <Button
                  variant={layout === "list" ? "secondary" : "ghost"}
                  size="icon"
                  aria-label="List view"
                  onClick={() => setLayout("list")}
                >
                  <LayoutList className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {error && (
              <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {error}
              </div>
            )}
            {notice && (
              <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                {notice}
              </div>
            )}
            {loading ? (
              <div className="flex justify-center py-24">
                <Loader2 className="h-6 w-6 animate-spin text-stone-400" />
              </div>
            ) : items.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-stone-300 bg-white py-24 text-center">
                <LibraryBig className="mx-auto h-9 w-9 text-stone-300" />
                <p className="mt-3 font-medium">No artifacts here yet</p>
                <p className="mt-1 text-sm text-stone-500">
                  Upload a file or ask an agent to create one.
                </p>
              </div>
            ) : (
              <div className="space-y-9">
                {groups.map(([label, group]) => (
                  <section key={label}>
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="text-sm font-semibold">{label}</h2>
                      <span className="text-xs text-stone-400">
                        {group.length} item{group.length === 1 ? "" : "s"}
                      </span>
                    </div>
                    <div
                      className={cn(
                        layout === "grid"
                          ? "grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
                          : "divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white",
                      )}
                    >
                      {group.map((item) => (
                        <Artifact
                          key={item.itemId}
                          item={item}
                          agent={item.sourceAgentId ? agentsById.get(item.sourceAgentId) : undefined}
                          local={local}
                          layout={layout}
                          onOpen={() =>
                            router.push(`/library/${encodeURIComponent(item.itemId)}`)
                          }
                          onDownload={() => download(item)}
                          onSaveToLocal={desktop && !local ? () => void saveToLocal(item) : undefined}
                          onFavorite={() =>
                            mutate(item.itemId, "PATCH", {
                              isFavorite: !item.isFavorite,
                            })
                          }
                          onKeepOnDevice={local ? () =>
                            mutate(item.itemId, "PATCH", {
                              keepOnDevice: !item.keepOnDevice,
                            }) : undefined}
                          onShare={() => shareLink(item)}
                          onAccess={() => openAccess(item)}
                          onDelete={() =>
                            window.confirm(`Delete ${item.name}?`) &&
                            mutate(item.itemId, "DELETE")
                          }
                        />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        </main>
      </div>

      <Dialog
        open={!local && !!selected}
        onOpenChange={(open) => !open && setSelected(null)}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Access to {selected?.name}</DialogTitle>
            <DialogDescription>
              Manage reading and presenting separately.
            </DialogDescription>
          </DialogHeader>
          <details className="space-y-3">
          <summary className="cursor-pointer py-1 text-sm font-medium">Read access</summary>
          <div className="flex gap-2">
            <select
              value={grantType}
              onChange={(e) => setGrantType(e.target.value as typeof grantType)}
              className="rounded-md border bg-background px-2 text-sm"
            >
              <option value="agent">Agent</option>
              <option value="user">User</option>
              <option value="workspace">Workspace</option>
            </select>
            <Input
              value={grantId}
              onChange={(e) => setGrantId(e.target.value)}
              placeholder={`${grantType} ID`}
            />
            <Button onClick={addGrant}>Grant</Button>
          </div>
          <div className="space-y-2">
            {selected?.grants?.length ? (
              selected.grants.map((grant) => (
                <div
                  key={grant.grantId}
                  className="flex items-center justify-between rounded-md border px-3 py-2 text-sm"
                >
                  <span>
                    {grant.subjectType}: <code>{grant.subjectId}</code>
                  </span>
                  <Badge variant="outline">{grant.permission}</Badge>
                </div>
              ))
            ) : (
              <p className="text-sm text-stone-500">
                No additional read permissions.
              </p>
            )}
          </div>
          </details>
          {selected && ["pdf", "image", "presentation", "spreadsheet"].includes(selected.kind) &&
            <MeetingAccess key={selected.itemId} item={selected} agents={agents} />}
          <p className="text-xs text-stone-500">
            Storage:{" "}
            {selected?.blobs?.[0]?.storageProvider === "ipfs"
              ? "IPFS · publicly addressable"
              : "Private S3 · signed links only"}
          </p>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Artifact({
  item,
  agent,
  local,
  layout,
  onOpen,
  onDownload,
  onSaveToLocal,
  onKeepOnDevice,
  onFavorite,
  onShare,
  onAccess,
  onDelete,
}: {
  item: LibraryItem;
  agent?: { name: string; avatar?: string | null };
  local: boolean;
  layout: "grid" | "list";
  onOpen(): void;
  onDownload(): void;
  onSaveToLocal?(): void;
  onKeepOnDevice?(): void;
  onFavorite(): void;
  onShare(): void;
  onAccess(): void;
  onDelete(): void;
}) {
  const creator = item.sourceAgentId && (
    <span className="inline-flex shrink-0" title={agent?.name ? `Created by ${agent.name}` : "Created by an agent"}>
      <AgentAvatar agentId={item.sourceAgentId} name={agent?.name} src={agent?.avatar} size={26} />
    </span>
  );
  const livePreview = !local && canRender(item) && <RenderedThumbnail item={{fileId:item.itemId,name:item.name,kind:item.kind,mimeType:item.mimeType}}/>;
  const isVideo = artifactKind(item) === "video" || item.mimeType.startsWith("video/");
  const thumbnailRequest = isVideo && !local && item.canLoadVideoThumbnail
    ? `/api/library-file/${encodeURIComponent(item.itemId)}?variant=video-thumbnail`
    : null;
  const videoThumbnail = item.previewUrl ?? thumbnailRequest;
  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onDownload}>
          <Download />
          Open or download
        </DropdownMenuItem>
        {onSaveToLocal && <DropdownMenuItem onClick={onSaveToLocal}>
          <Download />
          Copy to Local Library
        </DropdownMenuItem>}
        {onKeepOnDevice && <DropdownMenuItem onClick={onKeepOnDevice}>
          <Lock />
          {item.keepOnDevice ? "Allow copying to Cloud" : "Never send to Cloud"}
        </DropdownMenuItem>}
        <DropdownMenuItem onClick={onFavorite}>
          <Heart />
          {item.isFavorite ? "Remove favorite" : "Favorite"}
        </DropdownMenuItem>
        {!local && <DropdownMenuItem onClick={onAccess}>
          <ShieldCheck />
          Manage access
        </DropdownMenuItem>}
        {!local && <DropdownMenuItem onClick={onShare}>
          <Share2 />
          Copy 7-day link
        </DropdownMenuItem>}
        <DropdownMenuItem className="text-red-600" onClick={onDelete}>
          <Trash2 />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  if (layout === "list")
    return (
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Open ${item.name}`}
          className={cn(
            "flex h-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-stone-100 hover:bg-stone-200",
            isVideo ? "w-14" : "w-9",
          )}
        >
          {isVideo ? (
            <VideoThumbnail src={videoThumbnail} compact />
          ) : livePreview || (
            <ArtifactIcon artifact={item} className="h-4 w-4" />
          )}
        </button>
        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 flex-1 text-left"
        >
          <p className="truncate text-sm font-medium">{artifactTitle(item.name)}</p>
          <p className="text-xs text-stone-500">
            {prettyBytes(item.sizeBytes)} · {artifactLabel(item)} ·{" "}
            {new Date(item.updatedAt).toLocaleDateString()}
          </p>
        </button>
        {creator}
        {item.visibility === "shared" && (
          <Badge variant="outline">Shared</Badge>
        )}
        {menu}
      </div>
    );
  return (
    <article className="group overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${item.name}`}
        className="relative block h-48 w-full overflow-hidden bg-stone-100 text-left"
      >
        {isVideo ? (
          <VideoThumbnail src={videoThumbnail} />
        ) : livePreview ? livePreview : item.previewUrl ? (
          <img
            src={item.previewUrl}
            alt=""
            className={cn(
              "h-full w-full",
              artifactKind(item) === "image"
                ? "object-cover"
                : "object-contain bg-stone-200 p-3",
            )}
          />
        ) : isCodeArtifact(item) ? (
          <div className="flex h-full flex-col items-center justify-center gap-2.5 bg-gradient-to-br from-white to-stone-100">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-violet-500 shadow-sm">
              <FileCode2 className="h-7 w-7" strokeWidth={1.6} />
            </span>
            <span className="max-w-[80%] truncate font-mono text-[10px] text-stone-400">
              {item.name}
            </span>
          </div>
        ) : item.textPreview && isPagedDocument(item) ? (
          <div className="flex h-full items-start justify-center overflow-hidden bg-stone-200 px-6 pt-4">
            <div className="h-[118%] w-[66%] overflow-hidden rounded-sm bg-white px-3 py-3 shadow-sm">
              <p className="line-clamp-[14] whitespace-pre-wrap break-words font-serif text-[7.5px] leading-[1.45] text-stone-700">
                {item.textPreview}
              </p>
            </div>
          </div>
        ) : item.textPreview ? (
          <div className="h-full overflow-hidden whitespace-pre-wrap bg-white p-5 text-xs leading-5 text-stone-600 [mask-image:linear-gradient(to_bottom,black_70%,transparent)]">
            {item.textPreview}
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-white to-stone-100">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-stone-400 shadow-sm">
              <ArtifactIcon artifact={item} className="h-7 w-7" />
            </span>
            <span className="text-[10px] font-medium uppercase tracking-widest text-stone-400">
              {artifactLabel(item)}
            </span>
          </div>
        )}
        <span className="absolute bottom-2 right-2 rounded-md bg-black/65 px-2 py-1 text-[10px] font-medium text-white backdrop-blur">
          {artifactLabel(item)}
        </span>
      </button>
      <div className="p-3">
        <div className="flex items-start gap-2">
          {creator}
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={onOpen}
              className="block max-w-full truncate text-left text-sm font-medium hover:underline"
            >
              {artifactTitle(item.name)}
            </button>
            <p className="mt-1 text-xs text-stone-500">
              {prettyBytes(item.sizeBytes)} ·{" "}
              {new Date(item.updatedAt).toLocaleDateString()}
            </p>
          </div>
          {local && item.keepOnDevice && (
            <Lock className="mt-1 h-3.5 w-3.5 text-stone-500" aria-label="Never leaves this computer" />
          )}
          {local && item.cloudItemId && !item.keepOnDevice && (
            <Cloud className="mt-1 h-3.5 w-3.5 text-stone-500" aria-label="Also in Commons Cloud" />
          )}
          {item.isFavorite && (
            <Heart className="mt-1 h-3.5 w-3.5 fill-stone-800" />
          )}
          {menu}
        </div>
      </div>
    </article>
  );
}

function VideoThumbnail({ src, compact = false }: { src: string | null; compact?: boolean }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  return (
    <span aria-hidden="true" className="relative flex h-full w-full items-center justify-center bg-stone-900 text-stone-300">
      <Film className={compact ? "h-4 w-4" : "h-8 w-8"} />
      {src && src !== failedSource && (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailedSource(src)}
          className="absolute inset-0 h-full w-full bg-stone-900 object-contain"
        />
      )}
      {!compact && (
        <span className="absolute bottom-2 left-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white">
          <Play className="h-3.5 w-3.5 fill-current" />
        </span>
      )}
    </span>
  );
}
