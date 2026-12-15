"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2 } from "lucide-react";
import ImageUploader from "@/components/agents/ImageUploader";
import { PageTitle } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { useEntitlements } from "@/hooks/use-entitlements";
import { notifyAgentsChanged } from "@/hooks/use-agents";
import { useModelCatalog, type ModelCatalogEntry } from "@/hooks/use-model-catalog";
import type { AgentRuntimeType } from "@/types/agent";
import { useWorkspaceMode } from "@/context/WorkspaceModeContext";

const FALLBACK_PROVIDERS = [
  "openai",
  "anthropic",
  "google",
  "mistral",
  "groq",
  "openrouter",
  "xai",
  "ollama",
];

const CUSTOM_MODEL = "__custom__";

const runtimeDescriptions: Record<string, string> = {
  native:
    "The mature native Agent Commons runtime with fast streaming and the full tool experience.",
  openclaw:
    "Runs on an isolated persistent managed computer. Sessions, tools, memory, and billing stay unified in Agent Commons.",
  hermes:
    "Runs on an isolated persistent managed computer. Sessions, tools, memory, and billing stay unified in Agent Commons.",
  custom:
    "Custom runtimes use the same session and capability contract and require a compatible managed image.",
};

export default function CreateAgentPage() {
  const router = useRouter();
  const { authState } = useAuth();
  const { mode } = useWorkspaceMode();
  const local = mode === "private-local";
  const { entitlements } = useEntitlements();
  const userAddress = authState.walletAddress?.toLowerCase();

  const cloudModels = useModelCatalog(!local);
  const [localModels, setLocalModels] = useState<ModelCatalogEntry[]>([]);
  const models = local ? localModels : cloudModels;
  const [form, setForm] = useState({
    name: "",
    avatar: "",
    instructions: "",
    runtimeType: "native" as AgentRuntimeType,
    modelProvider: "openai",
    modelId: "",
    customModelId: "",
  });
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
        setLocalModels((available ?? []).map((modelId) => ({ provider: "ollama", modelId })));
        setForm((current) => ({
          ...current,
          modelProvider: "ollama",
          modelId: state?.settings.defaultModel ?? available?.[0] ?? "",
          runtimeType: "native",
        }));
      }).catch(() => undefined);
    }
  }, [local]);

  const providers = useMemo(() => {
    const fromRegistry = models
      .filter((model) => model.provider !== "byteplus" || form.runtimeType === "native")
      .map((model) => model.provider);
    return local ? ["ollama"] : [...new Set([...FALLBACK_PROVIDERS, ...fromRegistry])];
  }, [models, local, form.runtimeType]);

  const providerModels = useMemo(
    () => models.filter((m) => m.provider === form.modelProvider),
    [models, form.modelProvider],
  );

  const effectiveModelId =
    form.modelId === CUSTOM_MODEL ? form.customModelId.trim() : form.modelId;

  const canSubmit =
    Boolean(form.name.trim()) && Boolean(userAddress) && !creating;

  const selectRuntime = (runtimeType: AgentRuntimeType) => {
    if (runtimeType !== "native" && entitlements && !entitlements.computerUse) {
      const runtimeName =
        runtimeType === "openclaw"
          ? "OpenClaw"
          : runtimeType === "hermes"
            ? "Hermes"
            : "A custom runtime";
      setUpgradePrompt({
        code: "upgrade_required",
        feature: "computer_use",
        message: `${runtimeName} needs a dedicated agent computer. Upgrade to Plus or higher to use it.`,
      });
      return;
    }
    setForm((current) => ({
      ...current,
      runtimeType,
      ...(runtimeType !== "native" && current.modelProvider === "byteplus"
        ? { modelProvider: "openai", modelId: "" }
        : {}),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userAddress) {
      setError("Connect a wallet before creating an agent.");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      if (local) {
        const state = await window.agentCommonsLocal?.saveAgent({
          name: form.name.trim(),
          avatar: form.avatar || undefined,
          instructions: form.instructions.trim(),
          description: form.instructions.trim(),
          model: effectiveModelId,
        });
        if (!state) throw new Error("The local Desktop provider is unavailable.");
        const created = state?.agents.at(-1);
        router.push(created ? `/studio/agents/${created.id}` : "/studio/agents");
        return;
      }
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          avatar: form.avatar || undefined,
          description: form.instructions.trim() || undefined,
          instructions: form.instructions.trim() || undefined,
          mode: "userDriven",
          common_tools: [],
          external_tools: [],
          owner: userAddress,
          runtimeType: form.runtimeType,
          runtimeConfig: {
            deploymentMode: "managed",
            channelPolicy: "pairing",
            memoryMode: "hybrid",
          },
          modelProvider: form.modelProvider,
          ...(effectiveModelId ? { modelId: effectiveModelId } : {}),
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
      router.push(agentId ? `/studio/agents/${agentId}` : "/studio/agents");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Failed to create agent",
      );
      setCreating(false);
    }
  };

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
            <ImageUploader
              local={local}
              onImageChange={(imageUrl) =>
                setForm((f) => ({ ...f, avatar: imageUrl }))
              }
              defaultImage={form.avatar}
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

          <div className="grid gap-1.5">
            <Label htmlFor="agent-instructions">
              Description & system prompt
            </Label>
            <Textarea
              id="agent-instructions"
              className="min-h-36"
              value={form.instructions}
              onChange={(e) =>
                setForm((f) => ({ ...f, instructions: e.target.value }))
              }
              placeholder="What is this agent for, and how should it behave?"
            />
            <p className="text-xs text-muted-foreground">
              You can refine behavior, tools, and advanced settings after the
              agent is created.
            </p>
          </div>

          <div className="grid gap-1.5">
            <Label>Runtime</Label>
            <Select value={form.runtimeType} onValueChange={selectRuntime}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="native">Agent Commons</SelectItem>
                <SelectItem value="openclaw">OpenClaw</SelectItem>
                <SelectItem value="hermes">Hermes</SelectItem>
                <SelectItem value="custom">Custom runtime</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs leading-5 text-muted-foreground">
              {runtimeDescriptions[form.runtimeType] ??
                runtimeDescriptions.native}
              {form.runtimeType !== "native" && " Paid plan required."}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>Model provider</Label>
              <Select
                value={form.modelProvider}
                onValueChange={(value) =>
                  setForm((f) => ({
                    ...f,
                    modelProvider: value,
                    modelId: value === "byteplus"
                      ? models.find((model) => model.provider === value)?.modelId ?? ""
                      : "",
                    customModelId: "",
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {providers.map((provider) => (
                    <SelectItem key={provider} value={provider}>
                      {provider === "byteplus" ? "BytePlus ModelArk" : provider}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>Model</Label>
              <Select
                value={form.modelId}
                onValueChange={(value) =>
                  setForm((f) => ({ ...f, modelId: value }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Provider default" />
                </SelectTrigger>
                <SelectContent>
                  {providerModels.map((model) => (
                    <SelectItem key={model.modelId} value={model.modelId}>
                      {model.displayName || model.modelId}
                    </SelectItem>
                  ))}
                  {form.modelProvider !== "byteplus" && (
                    <SelectItem value={CUSTOM_MODEL}>Type a model ID…</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
            {form.modelId === CUSTOM_MODEL && (
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="custom-model-id">Model ID</Label>
                <Input
                  id="custom-model-id"
                  value={form.customModelId}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, customModelId: e.target.value }))
                  }
                  placeholder="e.g. claude-sonnet-5"
                />
              </div>
            )}
          </div>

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
