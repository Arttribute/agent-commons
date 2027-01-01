"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2 } from "lucide-react";
import AgentAvatarUploader from "@/components/agents/agent-avatar-uploader";
import { newAgentAvatar } from "@agent-commons/agent-core/avatar";
import { PageTitle } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/context/AuthContext";
import {
  UpgradeDialog,
  upgradePromptFrom,
  type UpgradePrompt,
} from "@/components/billing/upgrade-dialog";
import { notifySessionsChanged } from "@/hooks/sessions/use-user-sessions";
import { saveSetup, setupKey } from "@/lib/agent-setup";
import { desktopApiFetch } from "@/lib/desktop-api-fetch";
import { notifyAgentsChanged } from "@/hooks/use-agents";
import { ModelField, needsOwnKey, providerName } from "@/components/agents/model-field";
import { InfoHint } from "@/components/ui/info-hint";
import { savedModelDefault, useModelCatalog } from "@/hooks/use-model-catalog";
import { useWorkspaceMode } from "@/context/WorkspaceModeContext";

export default function CreateAgentPage() {
  const router = useRouter();
  const { authState } = useAuth();
  const { mode } = useWorkspaceMode();
  const local = mode === "private-local";
  const userAddress = authState.walletAddress?.toLowerCase();

  const models = useModelCatalog(!local);
  const [localModels, setLocalModels] = useState<string[]>([]);
  const [form, setForm] = useState({
    name: "",
    modelProvider: "openai",
    modelId: "",
    modelApiKey: "",
  });
  const [avatar, setAvatar] = useState(() => newAgentAvatar());
  const [savedId, setSavedId] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [upgradePrompt, setUpgradePrompt] = useState<UpgradePrompt | null>(
    null,
  );

  useEffect(() => {
    if (local) {
      void Promise.all([
        window.agentCommonsLocal?.getState(),
        window.agentCommonsLocal?.listModels(),
      ]).then(([state, available]) => {
        setLocalModels(available ?? []);
        setForm((current) => ({
          ...current,
          modelProvider: "ollama",
          modelId: state?.settings.defaultModel ?? available?.[0] ?? "",
        }));
      }).catch(() => undefined);
      return;
    }
    const preferred = savedModelDefault();
    if (preferred) setForm((current) => ({ ...current, modelProvider: preferred.provider, modelId: preferred.modelId }));
  }, [local]);

  const choice = { provider: form.modelProvider, modelId: form.modelId.trim() };
  const ownKey = !local && needsOwnKey(models, choice);
  const canSubmit =
    Boolean(form.name.trim()) && Boolean(userAddress) && !creating &&
    (Boolean(choice.modelId) || form.modelProvider === "openai");

  // Save the chat before opening it. Retrying a failed chat request must
  // never create a second agent or send a fabricated user message.
  const startSetup = async (id: string) => {
    setSavedId(id);
    const title = `Set up ${form.name.trim()}`;
    const response = await desktopApiFetch("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agentId: id, title, agentSetup: true }),
    });
    const session = (await response.json().catch(() => null))?.data;
    const sessionId = session?.sessionId;
    if (!response.ok || !sessionId) throw new Error("Could not start setup.");
    if (local || !Array.isArray(session?.query?.metadata?.agentSetup)) saveSetup(setupKey(id, sessionId), []);
    notifySessionsChanged({ sessionId, title });
    router.replace(`/studio/agents/${encodeURIComponent(id)}?session=${encodeURIComponent(sessionId)}&setup=1`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    if (!userAddress) {
      setError("Connect a wallet before creating an agent.");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      if (savedId) return await startSetup(savedId);
      if (local) {
        const state = await window.agentCommonsLocal?.saveAgent({
          name: form.name.trim(),
          avatar,
          instructions: "",
          model: choice.modelId,
        });
        if (!state) throw new Error("The local Desktop provider is unavailable.");
        const created = state?.agents.at(-1);
        if (!created) throw new Error("The local agent could not be saved.");
        await startSetup(created.id);
        return;
      }
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          avatar,
          mode: "userDriven",
          common_tools: [],
          external_tools: [],
          owner: userAddress,
          runtimeType: "native",
          runtimeConfig: {
            deploymentMode: "managed",
            channelPolicy: "pairing",
            memoryMode: "hybrid",
          },
          modelProvider: form.modelProvider,
          ...(choice.modelId ? { modelId: choice.modelId } : {}),
          ...(ownKey && form.modelApiKey.trim() ? { modelApiKey: form.modelApiKey.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      const upgrade = upgradePromptFrom(res.status, data);
      if (upgrade) {
        setUpgradePrompt(upgrade);
        setCreating(false);
        return;
      }
      if (!res.ok) {
        throw new Error(
          data?.message || data?.error || "Failed to create agent",
        );
      }
      const agentId = data?.data?.agentId;
      notifyAgentsChanged();
      if (!agentId) return router.replace("/studio/agents");
      await startSetup(agentId);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Failed to create agent",
      );
      setCreating(false);
    }
  };

  if (savedId) {
    return (
      <form onSubmit={handleSubmit} className="space-y-4 py-10 text-center" role="status">
        <p className="text-sm">
          {form.name.trim()} is saved. {creating ? "Opening your setup chat…" : "Your setup chat couldn’t open."}
        </p>
        {!creating && <Button type="submit">Retry setup chat</Button>}
      </form>
    );
  }

  return (
    <div className="flex h-full min-w-0 flex-col bg-page">
      <div className="flex items-center gap-2 px-3 pb-3 pt-4 sm:px-6 sm:pt-5">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0"
          onClick={() => router.push("/studio/agents")}
          aria-label="Back to agents"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <PageTitle title="New agent" />
      </div>

      <UpgradeDialog
        prompt={upgradePrompt}
        onOpenChange={(open) => {
          if (!open) setUpgradePrompt(null);
        }}
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <form
          onSubmit={handleSubmit}
          className="mx-auto grid w-full max-w-xl gap-6 px-4 pb-12 pt-4 sm:px-6"
        >
          {error && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              {error}
            </div>
          )}

          <div className="flex items-center gap-5">
            <AgentAvatarUploader
              name={form.name}
              avatarUrl={avatar}
              size={80}
              disabled={creating}
              onApply={(url, name) => {
                setAvatar(url);
                setForm((current) => ({ ...current, name }));
              }}
            />
            <div className="grid flex-1 gap-1.5">
              <Label htmlFor="agent-name">Name</Label>
              <Input
                id="agent-name"
                value={form.name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, name: e.target.value }))
                }
                placeholder="My Awesome Agent"
                autoFocus
              />
            </div>
          </div>

          {local ? (
            <div className="grid gap-1.5">
              <Label htmlFor="local-model">Model</Label>
              <Select value={form.modelId} onValueChange={(modelId) => setForm((f) => ({ ...f, modelId }))}>
                <SelectTrigger id="local-model">
                  <SelectValue placeholder="Choose an installed model" />
                </SelectTrigger>
                <SelectContent>
                  {localModels.map((modelId) => <SelectItem key={modelId} value={modelId}>{modelId}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <ModelField
              models={models}
              value={{ provider: form.modelProvider, modelId: form.modelId }}
              onChange={({ provider, modelId }) => setForm((f) => ({
                ...f,
                modelProvider: provider,
                modelId,
                ...(provider !== f.modelProvider ? { modelApiKey: "" } : {}),
              }))}
            />
          )}
          {ownKey && (
            <div className="grid gap-1.5">
              <Label htmlFor="own-model-key" className="flex items-center gap-1.5">
                {providerName(form.modelProvider)} API key
                <InfoHint label="About your key" docs="agentKey">Kept encrypted and used only by this agent. You can add or change it later in the agent&apos;s model settings.</InfoHint>
              </Label>
              <Input
                id="own-model-key"
                type="password"
                autoComplete="new-password"
                value={form.modelApiKey}
                onChange={(event) => setForm((f) => ({ ...f, modelApiKey: event.target.value }))}
              />
            </div>
          )}

          <p className="break-words text-sm leading-5 text-muted-foreground">
            In chat, you’ll describe what {form.name.trim() || "your agent"} should do, fine-tune the look and set up apps, schedules and computer access.
          </p>
          <Button
            type="submit"
            disabled={!canSubmit}
            className="mt-2 w-full gap-1.5"
          >
            {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {creating ? "Creating…" : "Create agent"}
          </Button>
        </form>
      </div>
    </div>
  );
}
