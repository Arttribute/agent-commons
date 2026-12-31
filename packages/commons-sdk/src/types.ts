// ─── Core Types ───────────────────────────────────────────────────────────────

export type ModelProvider =
  | "openai"
  | "anthropic"
  | "google"
  | "byteplus"
  | "mistral"
  | "groq"
  | "ollama"
  | "openrouter"
  | "xai"
  | "custom"
  | "hosted-free";

export interface ModelConfig {
  provider: ModelProvider;
  modelId: string;
  apiKey?: string;
  baseUrl?: string;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  reasoningEffort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh";
  verbosity?: "low" | "medium" | "high";
}

// ─── Agent ────────────────────────────────────────────────────────────────────

export type AgentRuntimeType = "native" | "openclaw" | "hermes" | "custom";
export type AgentRuntimeStatus =
  | "disabled"
  | "provisioning"
  | "starting"
  | "ready"
  | "degraded"
  | "stopped"
  | "failed";

export interface AgentRuntimeConfig {
  deploymentMode?: "managed" | "external";
  channelPolicy?: "pairing" | "allowlist" | "open" | "disabled";
  enabledPlugins?: string[];
  enabledToolsets?: string[];
  memoryMode?: "native" | "platform" | "hybrid";
  metadata?: Record<string, string | number | boolean>;
}

export interface AgentRuntime {
  runtimeType: AgentRuntimeType;
  version?: string | null;
  status: AgentRuntimeStatus;
  config: AgentRuntimeConfig;
  capabilities: Record<string, boolean>;
  updatedAt?: string | null;
  managed: boolean;
  computer?: AgentComputer | null;
}

export interface Agent {
  agentId: string;
  name: string;
  owner?: string;
  /** What people and other agents read about this agent. */
  description?: string | null;
  instructions?: string;
  persona?: string;
  greeting?: string;
  conversationStarters?: string[];
  avatar?: string;
  modelProvider: ModelProvider;
  modelId: string;
  /** Whether the agent has its own provider key. The key itself is never returned. */
  hasModelApiKey?: boolean;
  /** Whether agents outside your account can find and call this one. */
  a2aEnabled?: boolean;
  /** What the agent card says it can do. */
  a2aSkills?: AgentCardSkill[] | null;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
  commonTools?: string[];
  externalTools?: string[];
  isLiaison?: boolean;
  externalUrl?: string;
  createdAt: string;
  isDefault?: boolean;
  isSystemManaged?: boolean;
  copilotAccessMode?: "full" | "scoped" | "confirm" | null;
  copilotScopes?: string[];
  runtimeType?: AgentRuntimeType;
  runtimeVersion?: string | null;
  runtimeStatus?: AgentRuntimeStatus;
  runtimeConfig?: AgentRuntimeConfig;
  runtimeCapabilities?: Record<string, boolean>;
}

export interface CopilotChange {
  changeId: string;
  agentId: string;
  ownerUserId: string;
  scope: string;
  resourceType: string;
  resourceId?: string | null;
  action: "create" | "update" | "delete";
  status: "pending" | "applied" | "rejected" | "reverted";
  title: string;
  description?: string | null;
  before?: unknown;
  after?: unknown;
  diff?: unknown;
  createdAt: string;
  reviewedAt?: string | null;
  appliedAt?: string | null;
}

// ─── Agent Computer ─────────────────────────────────────────────────────────

/** Agent computers are durable. Runtime pods may be replaced, but this identity persists. */
export type AgentComputerLifecycle = "persistent";
export type ComputerPersistence = AgentComputerLifecycle;
export type ComputerLifecycle = AgentComputerLifecycle;

export type ComputerResourceProfile =
  | "starter"
  | "standard"
  | "performance"
  | "gpu";
export type ComputerResourceMode = "fixed" | "elastic";
export type AgentComputerResourceProfile = ComputerResourceProfile;
export type AgentComputerResourceMode = ComputerResourceMode;

/**
 * Common accelerator names. Providers may expose additional values without
 * requiring an SDK release, so string extensions remain valid.
 */
export type ComputerGpuType =
  | "nvidia-t4"
  | "nvidia-l4"
  | "nvidia-a10"
  | "nvidia-a100"
  | "nvidia-h100"
  | "nvidia-h200"
  | "nvidia-b200"
  | (string & {});

export interface ComputerGpu {
  count: number;
  type?: ComputerGpuType;
}

export type AgentComputerGpuType = ComputerGpuType;
export type AgentComputerGpu = ComputerGpu;

/** Public, provider-neutral resource units. */
export interface ComputerResources {
  vcpu: number;
  memoryGiB: number;
  storageGiB: number;
  gpu?: ComputerGpu | null;
}

export type AgentComputerResources = ComputerResources;

export interface ComputerResourceUpdate {
  vcpu?: number;
  memoryGiB?: number;
  storageGiB?: number;
  gpu?: ComputerGpu | null;
}

export type AgentComputerDesiredState = "running" | "sleeping" | "disabled";
export type AgentComputerStatus =
  | "disabled"
  | "provisioning"
  | "starting"
  | "running"
  | "idle"
  | "sleeping"
  | "resizing"
  | "restarting"
  | "stopping"
  | "error"
  | "unavailable"
  // Deprecated wire states retained while older API deployments are upgraded.
  | "stopped"
  | "terminated"
  | "failed";

export type ComputerNetworkAccess =
  | "standard"
  | "restricted"
  | "disabled"
  | (string & {});

/**
 * Mutable computer settings only. Server-owned identity, provider, billing,
 * timestamps, and runtime fields intentionally cannot be submitted here.
 */
export interface ComputerConfigUpdate {
  enabled?: boolean;
  autoWake?: boolean;
  allowAgentUse?: boolean;
  allowBrowser?: boolean;
  allowTerminal?: boolean;
  allowFilesystem?: boolean;
  networkAccess?: ComputerNetworkAccess;
  resourceProfile?: ComputerResourceProfile;
  resourceMode?: ComputerResourceMode;
  resources?: ComputerResourceUpdate;
}

export interface AgentComputerConfig {
  configId: string;
  agentId: string;
  enabled: boolean;
  /** @deprecated Computers are always persistent. */
  defaultMode: AgentComputerLifecycle | "ephemeral";
  /** @deprecated Use autoWake. */
  autoStart: boolean;
  /** @deprecated Use allowAgentUse. */
  allowAgentStart: boolean;
  /** @deprecated The singleton computer is selected implicitly. */
  allowUserSelect: boolean;
  allowBrowser: boolean;
  allowTerminal: boolean;
  allowFilesystem: boolean;
  networkAccess: ComputerNetworkAccess;
  /** @deprecated The singleton limit is always one. */
  maxPersistentComputers: number;
  /** @deprecated Ephemeral computers are no longer supported. */
  maxEphemeralComputers: number;
  /** @deprecated The singleton limit is always one. */
  maxConcurrentComputers: number;
  /** @deprecated Use the service's sleep policy. */
  idleTtlMinutes: number;
  /** @deprecated Persistent computers are not scoped to chat sessions. */
  sessionTtlMinutes: number;
  image?: string | null;
  /** @deprecated Provider quantities are represented by resources. */
  cpuLimit?: string | null;
  /** @deprecated Provider quantities are represented by resources. */
  memoryLimit?: string | null;
  /** @deprecated Provider quantities are represented by resources. */
  storageLimit?: string | null;
  region?: string | null;
  provider: string;
  metadata?: Record<string, any> | null;
  createdAt: string;
  updatedAt: string;

  persistence?: ComputerPersistence;
  autoWake?: boolean;
  allowAgentUse?: boolean;
  resourceProfile?: ComputerResourceProfile;
  resourceMode?: ComputerResourceMode;
  resources?: ComputerResources;
  cpuRequest?: string | null;
  memoryRequest?: string | null;
  gpuType?: ComputerGpuType | null;
  gpuCount?: number;
  billingMode?: "tier" | "usage" | (string & {});
}

export interface AgentComputerBrowser {
  status?: "off" | "starting" | "on" | "error";
  url?: string | null;
  title?: string | null;
  screenshot?: string | null;
  lastAction?: string | null;
  error?: string | null;
  updatedAt?: string | null;
}

export interface AgentComputerTerminal {
  lastCommand?: string | null;
  lastExitCode?: number | null;
  lastOutput?: string | null;
  updatedAt?: string | null;
}

/** The one persistent cloud computer assigned to an agent. */
export interface AgentComputer {
  computerId: string;
  agentId: string;
  enabled: boolean;
  persistence: ComputerPersistence;
  desiredState: AgentComputerDesiredState;
  status: AgentComputerStatus;
  resourceProfile: ComputerResourceProfile;
  resourceMode: ComputerResourceMode;
  resources: ComputerResources;
  provider?: string;
  cloudProvider?: string | null;
  region?: string | null;
  runtimeId?: string | null;
  runtimeGeneration?: number;
  namespaceId?: string | null;
  workspaceRoot?: string | null;
  browser?: AgentComputerBrowser | null;
  terminal?: AgentComputerTerminal | null;
  lastActivityAt?: string | null;
  startedAt?: string | null;
  sleptAt?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** @deprecated Use AgentComputer. */
export interface AgentComputerInstance {
  computerId: string;
  agentId: string;
  sessionId?: string | null;
  ownerUserId?: string | null;
  workspaceId?: string | null;
  name: string;
  /** @deprecated Ephemeral values may be read from historical records only. */
  lifecycle: AgentComputerLifecycle | "ephemeral";
  status: AgentComputerStatus;
  provider: string;
  cloudProvider?: string | null;
  region?: string | null;
  namespaceId?: string | null;
  podName?: string | null;
  image?: string | null;
  cpuLimit?: string | null;
  memoryLimit?: string | null;
  storageLimit?: string | null;
  workspaceRoot?: string | null;
  workspaceSnapshot?: string | null;
  browser?: AgentComputerBrowser | null;
  terminal?: AgentComputerTerminal | null;
  metadata?: Record<string, any> | null;
  lastActivityAt?: string | null;
  expiresAt?: string | null;
  startedAt?: string | null;
  stoppedAt?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;

  canonical?: boolean;
  enabled?: boolean;
  persistence?: ComputerPersistence;
  desiredState?: AgentComputerDesiredState;
  resourceProfile?: ComputerResourceProfile;
  resourceMode?: ComputerResourceMode;
  resources?: ComputerResources;
  cpuRequest?: string | null;
  memoryRequest?: string | null;
  gpuType?: ComputerGpuType | null;
  gpuCount?: number;
  runtimeId?: string | null;
  runtimeGeneration?: number;
  persistentVolumeId?: string | null;
  computeTenantId?: string | null;
  computeCellId?: string | null;
}

export interface ComputerActionParams {
  reason?: string;
}

export interface ComputerResizeParams {
  resourceProfile?: ComputerResourceProfile;
  resourceMode?: ComputerResourceMode;
  resources?: ComputerResourceUpdate;
}

export interface ComputerCommandParams {
  command: string;
  cwd?: string;
  timeoutSeconds?: number;
}

export interface ComputerFile {
  path: string;
  content: string;
}

export interface ComputerBrowserOpenParams {
  url: string;
}

export interface AgentComputerEvent {
  eventId: string;
  computerId: string;
  agentId: string;
  sessionId?: string | null;
  eventType: string;
  actorType: string;
  actorId?: string | null;
  summary?: string | null;
  payload?: Record<string, any> | null;
  createdAt: string;
}

export interface AgentCardSkill {
  id: string;
  name: string;
  description?: string;
  tags?: string[];
}

export interface CreateAgentParams {
  name: string;
  /** What people and other agents read about this agent. */
  description?: string | null;
  /** Let agents outside your account find and call this one. */
  a2aEnabled?: boolean;
  a2aSkills?: AgentCardSkill[] | null;
  instructions?: string;
  persona?: string;
  greeting?: string;
  conversationStarters?: string[];
  owner?: string;
  ownerUserId?: string;
  workspaceId?: string | null;
  metadata?: Record<string, unknown>;
  modelProvider?: ModelProvider;
  modelId?: string;
  /** Your own key for the provider. Send null in an update to remove it. */
  modelApiKey?: string | null;
  modelBaseUrl?: string;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  commonTools?: string[];
  avatar?: string;
  runtimeType?: AgentRuntimeType;
  runtimeVersion?: string;
  runtimeConfig?: AgentRuntimeConfig;
}

export interface GenerateImageParams {
  prompt: string;
  n?: number;
  size?: "1024x1024" | "1024x1536" | "1536x1024" | "auto";
  quality?: "low" | "medium" | "high" | "auto";
  sessionId?: string;
  /** Stable caller-provided identifier used to make capability billing idempotent. */
  operationId?: string;
}

export interface GeneratedImageAsset {
  fileId: string;
  name: string;
  url?: string;
  prompt: string;
  model: string;
}

// ─── Session ──────────────────────────────────────────────────────────────────

export interface Session {
  sessionId: string;
  agentId: string;
  initiator: string;
  title?: string;
  model: ModelConfig & { name?: string };
  createdAt: string;
  /** 'cli' | 'web' — origin of the session, used for filtering in the UI */
  source?: "cli" | "web";
  /** Same as source; returned from the backend column `initiator_type` */
  initiatorType?: "cli" | "web";
}

// ─── Run / Stream ─────────────────────────────────────────────────────────────

/** The whole answer of a run. */
export interface RunAnswer {
  /** What the agent said. */
  content: string;
  /** Send it with the next message to continue the conversation. */
  sessionId: string;
  title?: string;
  traceId?: string;
  durationMs?: number;
  usage?: { inputTokens: number; outputTokens: number; cachedTokens: number; totalTokens: number; costUsd: number };
  metadata?: { toolCalls?: any[]; agentCalls?: any[]; model?: { provider: string; modelId: string }; [key: string]: any };
  [key: string]: any;
}

export interface RunParams {
  agentId: string;
  messages: ChatMessage[];
  sessionId?: string;
  /** Per-run provenance policy. Metadata capture is the platform default; on-chain anchoring is always explicit. */
  provenance?: {
    mode?: "off" | "metadata" | "full";
    onchain?: boolean;
  };
  initiatorId?: string;
  computerRequest?: {
    enabled: boolean;
    /** @deprecated The agent's singleton computer is selected implicitly. */
    computerIds?: string[];
    /** @deprecated Computers are always persistent; this value is ignored. */
    lifecycle?: AgentComputerLifecycle | "ephemeral";
  };
  /** Uploaded file references. Raw file bytes must be uploaded separately. */
  attachments?: Array<{ fileId: string }>;
  /** Extra text injected into the agent's system prompt. Used by the CLI to deliver the local tools manifest. */
  cliContext?: string;
  /** Caller-owned function catalog executed through cli_tool_request events. */
  cliTools?: Array<{
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  }>;
}

export interface ProvenanceLineage {
  schemaVersion: 1;
  kind:
    | "web_search"
    | "workflow"
    | "decision"
    | "delegation"
    | "library_retrieval"
    | "knowledge_retrieval"
    | "tool";
  tool?: { name: string; provider?: string; invocationId?: string };
  query?: { text: string; sha256?: string };
  sources?: Array<{
    url: string;
    domain: string;
    title?: string;
    rank?: number;
    publishedAt?: string;
    contentHash?: string;
  }>;
  workflow?: {
    workflowId: string;
    executionId?: string;
    nodeId?: string;
    nodeType?: string;
    version?: string | number;
    definitionHash?: string;
    parentExecutionId?: string;
  };
  decision?: {
    type: "condition" | "human_approval" | "policy" | "routing";
    outcome: string | boolean;
    rule?: string;
    alternatives?: string[];
  };
  delegation?: {
    fromAgentId?: string;
    toAgentId: string;
    role?: string;
    architecture?: string;
    handoffPolicy?: string;
    contextPolicy?: string;
  };
  library?: {
    query: string;
    algorithm: "hybrid" | "semantic" | "lexical";
    semanticWeight?: number;
    lexicalWeight?: number;
    results: Array<{
      itemId: string;
      name?: string;
      kind?: string;
      sourceSessionId?: string;
      sourceUri?: string;
      sourceType?: string;
      contentHash?: string;
      chunkIndex?: number;
      score: number;
      percentageMatch: number;
      rank: number;
    }>;
  };
  knowledge?: {
    query: string;
    algorithm: "hybrid_graph" | "semantic" | "lexical" | "graph";
    semanticWeight?: number;
    lexicalWeight?: number;
    graphExpansion?: boolean;
    embedding?: {
      model: string;
      dimensions: number;
      normalizationVersion: string;
      computedBy: "agent-commons" | "external";
      vectorIncluded: false;
    };
    results: Array<{
      spaceId: string;
      documentId: string;
      path: string;
      title?: string;
      heading?: string;
      contentHash?: string;
      revision?: number;
      chunkIndex?: number;
      score: number;
      percentageMatch: number;
      rank: number;
      embeddingModel?: string;
      matchedBy?: string[];
    }>;
  };
}

// ─── Knowledge Spaces ───────────────────────────────────────────────────────

export type KnowledgePermission = "read" | "write" | "manage";
export type KnowledgeProviderId = "native" | "browser_filesystem";

export interface KnowledgeProviderDefinition {
  id: KnowledgeProviderId;
  name: string;
  description: string;
  capabilities: {
    editable: boolean;
    import: boolean;
    clientSync: boolean;
  };
}

export interface KnowledgeGrant {
  grantId: string;
  spaceId: string;
  subjectType: "user" | "agent" | "workspace";
  subjectId: string;
  permission: KnowledgePermission;
  autoRetrieve: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeSpace {
  spaceId: string;
  name: string;
  description?: string | null;
  provider: KnowledgeProviderId;
  providerConfig: Record<string, unknown>;
  providerDefinition?: KnowledgeProviderDefinition;
  color: string;
  status: "active" | "disconnected";
  isDefault: boolean;
  autoGrantNewAgents: boolean;
  autoRetrieve?: boolean;
  permission: KnowledgePermission;
  counts: { documents: number; links: number; folders: number };
  grants?: KnowledgeGrant[];
  workspaceId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeFolder {
  folderId: string;
  spaceId: string;
  path: string;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeLink {
  linkId: string;
  relation: "wikilink" | "markdown" | "frontmatter";
  documentId?: string | null;
  title?: string | null;
  path?: string | null;
  targetPath?: string;
  label?: string | null;
}

export interface KnowledgeDocument {
  documentId: string;
  spaceId: string;
  path: string;
  title: string;
  content?: string;
  contentHash: string;
  revision: number;
  frontmatter: Record<string, unknown>;
  okf: {
    version: "0.2";
    kind: "concept" | "index" | "log";
    conceptId?: string;
    conformant: boolean;
    issues: string[];
    type?: string;
    description?: string;
    resource?: string;
    status?: "draft" | "stable" | "deprecated";
    staleAfter?: string;
    isStale: boolean;
    trustTier: "unverified" | "machine-confirmed" | "human-reviewed";
    generatedBy?: string;
    verifiedBy: string[];
    sourceCount: number;
  };
  tags: string[];
  providerDocumentId?: string | null;
  providerRevision?: string | null;
  createdByType: string;
  createdById: string;
  updatedByType: string;
  updatedById: string;
  outgoing?: KnowledgeLink[];
  backlinks?: KnowledgeLink[];
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeGraph {
  nodes: Array<{
    id: string;
    title: string;
    path: string;
    folder: string;
    tags: string[];
    degree: number;
    updatedAt: string;
  }>;
  edges: Array<{
    id: string;
    source: string;
    target: string | null;
    targetPath: string;
    relation: string;
    resolved: boolean;
  }>;
}

export interface KnowledgeSearchResult {
  spaceId: string;
  documentId: string;
  path: string;
  title: string;
  contentHash: string;
  revision: number;
  tags: string[];
  chunkIndex: number;
  heading?: string | null;
  excerpt: string;
  embeddingModel?: string | null;
  semantic: number;
  lexical: number;
  graphBoost: number;
  score: number;
  rank: number;
  percentageMatch: number;
  matchedBy: string[];
}

export interface ProvenanceRun {
  traceId: string;
  sessionId?: string;
  agentId?: string;
  scopeType: string;
  scopeId?: string;
  status: string;
  captureMode: "metadata" | "full";
  provider?: string;
  modelId?: string;
  startedAt: string;
  endedAt?: string;
  durationMs?: number;
  bundleHash?: string;
  anchorStatus?: string;
  anchorRef?: string;
}

export interface ProvenanceEvent {
  eventId: string;
  traceId: string;
  sequence: number;
  category: string;
  eventType: string;
  name: string;
  status: string;
  summary?: string;
  contentHash?: string;
  durationMs?: number;
  metadata?: { lineage?: ProvenanceLineage; [key: string]: unknown };
  startedAt: string;
  endedAt?: string;
}

export interface ProvenanceTrajectory {
  sessionId?: string;
  scopeType?: string;
  scopeId?: string;
  runs: ProvenanceRun[];
  events: ProvenanceEvent[];
  summary: {
    runs: number;
    events: number;
    modelCalls: number;
    toolCalls: number;
    durationMs: number;
    inputTokens: number;
    outputTokens: number;
    cachedTokens: number;
    costUsd: number;
    droppedEvents: number;
  };
}

export interface ChatMessage {
  role: "user" | "assistant" | "system" | "tool";
  content:
    | string
    | Array<
        | { type: "text"; text: string }
        | { type: "image_url"; image_url: { url: string } }
        | Record<string, any>
      >;
  tool_call_id?: string;
  name?: string;
}

export type StreamEventType =
  | "token"
  | "tool"
  | "toolProgress"
  | "toolStart"
  | "toolEnd"
  | "agent_step"
  | "run_started"
  | "final"
  | "completed"
  | "failed"
  | "cancelled"
  | "status"
  | "expression"
  | "keepalive"
  | "cli_tool_request"
  | "error";

export interface StreamEvent {
  type: StreamEventType;
  /** Identifies the run; pass to POST /v1/agents/runs/:runId/stream to resume a dropped stream. */
  runId?: string;
  /** Monotonic per-run sequence number; resume with `after: <last seen seq>` to avoid duplicates. */
  seq?: number;
  phase?: "commentary" | "final_answer" | string;
  role?: string;
  content?: string;
  stage?: string;
  status?: "queued" | "running" | "completed" | "failed" | string;
  name?: string;
  toolName?: string;
  tool?: string;
  toolCallId?: string;
  input?: string;
  args?: any;
  output?: any;
  result?: any;
  requestId?: string;
  timestamp?: string;
  sessionId?: string;
  payload?: any;
  message?: string;
  detail?: string;
}

// ─── Workflow ─────────────────────────────────────────────────────────────────

export interface Workflow {
  workflowId: string;
  name: string;
  description?: string;
  definition: WorkflowDefinition;
  ownerId: string;
  ownerType: "user" | "agent";
  isPublic?: boolean;
  category?: string;
  tags?: string[];
  createdAt: string;
}

export interface WorkflowDefinition {
  startNodeId?: string;
  endNodeId?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  outputMapping?: Record<string, string>;
}

export type WorkflowNodeType =
  | "tool" // invoke a registered tool
  | "input" // pass-through: outputs the workflow inputData
  | "output" // pass-through: marks final output
  | "condition" // evaluates config.expression → { result: boolean }; routes true/false branch
  | "transform" // field mapping via config.mapping; no tool call
  | "loop" // iterates config.iterations times or over config.itemsPath array
  | "agent_processor" // runs an LLM inference step via config.agentId
  | "workflow" // invokes another saved workflow
  | "human_approval"; // pauses execution until approved/rejected

export interface WorkflowNode {
  id: string;
  type: WorkflowNodeType | string;
  toolId?: string;
  toolName?: string;
  agentId?: string;
  agentAvatar?: string;
  workflowId?: string;
  label?: string;
  position?: { x: number; y: number };
  config?: Record<string, any>;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  /** For condition nodes: 'true' routes the true branch, 'false' the false branch */
  sourceHandle?: string;
  targetHandle?: string;
  mapping?: Record<string, string>;
  /** Runtime target types used for dynamic (`any`) values and safe coercion. */
  targetTypes?: Record<string, string>;
  mappingMode?: "exact" | "dynamic" | "coerce";
}

export interface WorkflowExecution {
  executionId: string;
  workflowId: string;
  status:
    | "running"
    | "completed"
    | "failed"
    | "cancelled"
    | "awaiting_approval";
  startedAt?: string;
  completedAt?: string;
  outputData?: any;
  /** Alias returned by the immediate execute/status REST response. */
  result?: any;
  nodeResults?: Record<string, any>;
  /** Alias returned by the immediate execute/status REST response. */
  stepResults?: Record<string, any>;
  errorMessage?: string;
  currentNode?: string;
  /** Set when status is 'awaiting_approval' */
  pausedAtNode?: string;
  approvalToken?: string;
}

// ─── Task ─────────────────────────────────────────────────────────────────────

export interface Task {
  taskId: string;
  agentId: string;
  sessionId: string;
  title: string;
  description?: string;
  status:
    | "pending"
    | "started"
    | "running"
    | "completed"
    | "failed"
    | "cancelled";
  executionMode: "single" | "workflow" | "sequential";
  workflowId?: string;
  cronExpression?: string;
  isRecurring?: boolean;
  scheduledFor?: string;
  nextRunAt?: string;
  lastRunAt?: string;
  actualStart?: string;
  actualEnd?: string;
  estimatedDuration?: number;
  dependsOn?: string[];
  metadata?: Record<string, any>;
  priority?: number;
  timeoutMs?: number;
  progress?: number;
  resultContent?: any;
  summary?: string;
  errorMessage?: string;
  createdBy: string;
  createdByType: "user" | "agent";
  createdAt: string;
  updatedAt?: string;
}

export interface CreateTaskParams {
  agentId: string;
  sessionId: string;
  title: string;
  description?: string;
  executionMode?: "single" | "workflow" | "sequential";
  workflowId?: string;
  workflowInputs?: Record<string, any>;
  cronExpression?: string;
  scheduledFor?: Date;
  isRecurring?: boolean;
  dependsOn?: string[];
  tools?: string[];
  toolConstraintType?: "hard" | "soft" | "none";
  toolInstructions?: string;
  priority?: number;
  /** Max execution time in milliseconds for workflow tasks */
  timeoutMs?: number;
  createdBy: string;
  createdByType: "user" | "agent";
}

// ─── Tool ─────────────────────────────────────────────────────────────────────

export interface Tool {
  toolId: string;
  name: string;
  displayName?: string;
  description?: string;
  schema: any;
  owner?: string;
  isPublic?: boolean;
  tags?: string[];
  createdAt: string;
}

export interface CreateToolParams {
  name: string;
  displayName?: string;
  description?: string;
  schema: any;
  apiSpec?: {
    baseUrl: string;
    path: string;
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | string;
    headers?: Record<string, string>;
    queryParams?: Record<string, string>;
    bodyTemplate?: any;
    authType?: "none" | "bearer" | "api-key" | "basic" | "oauth2" | string;
    authKeyName?: string;
    oauthProviderKey?: string;
    oauthScopes?: string[];
    oauthTokenLocation?: "header" | "query" | "body";
    oauthTokenKey?: string;
    oauthTokenPrefix?: string;
  };
  category?: string;
  icon?: string;
  inputSchema?: any;
  outputSchema?: any;
  owner?: string;
  ownerType?: "user" | "agent";
  visibility?: "private" | "public" | "platform";
  tags?: string[];
  version?: string;
  rateLimitPerMinute?: number;
  rateLimitPerHour?: number;
}

// ─── Tool Key ─────────────────────────────────────────────────────────────────

export interface ToolKey {
  keyId: string;
  toolId?: string;
  ownerId: string;
  ownerType: "user" | "agent";
  keyName: string;
  displayName?: string;
  description?: string;
  maskedValue?: string;
  isActive?: boolean;
  usageCount?: number;
  createdAt: string;
}

export interface CreateToolKeyParams {
  toolId?: string;
  /** @deprecated Ownership is derived from the authenticated principal. */
  ownerId?: string;
  /** @deprecated Ownership is derived from the authenticated principal. */
  ownerType?: "user" | "agent";
  keyName: string;
  value: string;
  displayName?: string;
  description?: string;
  keyType?: "api-key" | "bearer-token" | "oauth-token" | "secret";
  expiresAt?: string;
}

// ─── Tool Permission ──────────────────────────────────────────────────────────

export interface ToolPermission {
  id: string;
  toolId: string;
  subjectId: string;
  subjectType: "user" | "agent";
  permission: "read" | "execute" | "admin";
  grantedBy?: string;
  createdAt: string;
  expiresAt?: string;
}

// ─── A2A Protocol ─────────────────────────────────────────────────────────────

export type A2ATaskState =
  | "submitted"
  | "working"
  | "input-required"
  | "completed"
  | "failed"
  | "canceled";

export interface A2ATextPart {
  type: "text";
  text: string;
  metadata?: Record<string, any>;
}
export interface A2ADataPart {
  type: "data";
  data: Record<string, any>;
  metadata?: Record<string, any>;
}
export interface A2AFilePart {
  type: "file";
  file: { name?: string; mimeType?: string; bytes?: string; uri?: string };
  metadata?: Record<string, any>;
}
export type A2AMessagePart = A2ATextPart | A2ADataPart | A2AFilePart;

export interface A2AMessage {
  role: "user" | "agent";
  parts: A2AMessagePart[];
  contextId?: string;
  messageId?: string;
  taskId?: string;
  metadata?: Record<string, any>;
}

export interface A2AArtifact {
  artifactId?: string;
  name?: string;
  description?: string;
  parts: A2AMessagePart[];
  index?: number;
  metadata?: Record<string, any>;
}

export interface A2ATask {
  id: string;
  contextId?: string;
  status: {
    state: A2ATaskState;
    message?: A2AMessage;
    timestamp?: string;
  };
  artifacts?: A2AArtifact[];
  history?: A2AMessage[];
  metadata?: Record<string, any>;
}

export interface A2ASkill {
  id: string;
  name: string;
  description?: string;
  tags?: string[];
  examples?: string[];
  inputModes?: string[];
  outputModes?: string[];
}

export interface AgentCard {
  name: string;
  description?: string;
  url: string;
  version: string;
  capabilities: {
    streaming?: boolean;
    pushNotifications?: boolean;
    stateTransitionHistory?: boolean;
  };
  defaultInputModes: string[];
  defaultOutputModes: string[];
  skills: A2ASkill[];
}

export interface A2ASendTaskParams {
  id?: string;
  message: A2AMessage;
  pushNotification?: { url: string; token?: string };
}

// ─── MCP ──────────────────────────────────────────────────────────────────────

export type ApprovalMode = "never" | "request" | "automatic";

export interface ConnectorApp {
  id: string;
  providerKey: string;
  name: string;
  connected: boolean;
  connectionId?: string;
  accountName?: string;
  error?: string;
  tools: { name: string; readOnly: boolean; schema: unknown }[];
}

export type MeetingSource = {
  sourceServerId: string;
  agentName: string;
  region: string;
  spokenControls: boolean;
};

type MeetingConsent = { connectionId: string; confirmed: true };
/** Future start in UTC, for example 2030-05-20T15:00:00Z. No invitations are sent. */
type ScheduleMeeting = { action: "create"; title: string; startsAt: string; minutes: number };
type MeetingDetails = { meetingId: string; joinUrl: string; title?: string; startsAt?: string };
export type ZoomMeetingRequest = MeetingConsent & (
  | ScheduleMeeting
  | { action: "details"; meetingId: string }
  | { action: "transcript"; meetingId: string }
);
export type ZoomMeetingResult<T extends ZoomMeetingRequest> =
  T extends { action: "transcript" } ? { text: string } : MeetingDetails;

export type TeamsMeetingRequest = MeetingConsent & (
  | ScheduleMeeting
  | { action: "details"; joinUrl: string }
  | { action: "transcripts"; meetingId: string }
  | { action: "transcript"; meetingId: string; transcriptId: string }
);
export type TeamsMeetingResult<T extends TeamsMeetingRequest> =
  T extends { action: "transcript" } ? { text: string } :
  T extends { action: "transcripts" } ? { transcripts: { transcriptId: string; createdAt?: string }[] } :
  T extends ScheduleMeeting ? { eventId: string; joinUrl: string; title: string; startsAt: string } : MeetingDetails;

export type GoogleMeetRoom = {
  url: string; code: string; transcription: boolean; smartNotes: boolean;
};

type MeetTime = { startTime?: string; endTime?: string };
type MeetPage = { nextPageToken?: string };
type MeetChange = { transcription: boolean; smartNotes?: boolean } | { smartNotes: boolean; transcription?: boolean };

export type GoogleMeetRequest = { connectionId: string; confirmed: true } & (
  | { action: "settings"; meeting: string }
  | ({ action: "update"; meeting: string } & (
      (MeetChange & { consent: true }) |
      { transcription: false; smartNotes?: false } | { smartNotes: false; transcription?: false }
    ))
  | { action: "create" }
  | { action: "records"; meeting: string; pageToken?: string }
  | { action: "smartNotes" | "transcripts"; record: string; pageToken?: string }
  | { action: "entries"; transcript: string; pageToken?: string }
);

export type GoogleMeetResult<T extends GoogleMeetRequest> =
  T extends { action: "records" } ? MeetPage & { records: (MeetTime & { name: string })[] } :
  T extends { action: "smartNotes" | "transcripts" } ? MeetPage & { files: (MeetTime & { name: string; state?: string; url?: string })[] } :
  T extends { action: "entries" } ? MeetPage & { entries: (MeetTime & { text?: string; languageCode?: string })[] } :
  GoogleMeetRoom;

export type MeetingConnection =
  | { provider: "recall"; sourceServerId: string }
  | { provider: "fireflies" | "granola" | "otter" | "tldv"; apiKey: string }
  | { provider: "recall"; apiKey: string; verificationSecret?: string; region: "us-east-1" | "us-west-2" | "eu-central-1" | "ap-northeast-1" };

type MeetingCamera = { avatar?: never; background?: never; accent?: never; motion?: never }
  | { avatar: string; background?: string; accent?: string; motion?: true };

export type MeetingAsset = {
  grantId: string; agentId: string; itemId: string; kind: string; label: string;
  firstPage: number; lastPage: number; expiresAt: string | null;
};

export type MeetingPermissions = { supported: boolean; assets: MeetingAsset[] };

export type MeetingPreferences = {
  inviteOnCreate: boolean;
  showAvatar: boolean;
  library?: boolean;
  motion?: boolean;
  background: string;
  accent?: string;
  mode: "listen" | "chat" | "voice";
  voice: "marin" | "cedar";
  followUps?: boolean;
  role: "questions" | "recap" | "facilitator";
};

/** Explicit, per-invitation playback. Each frame is a raw base64 JPEG. */
export type MeetingPresentation = {
  shareConsent: true; library: true; control: "host"; verificationSecret?: string;
  frames?: never; computer?: never; seconds?: never;
} | { shareConsent: true; library?: never } & (
  | { frames: string[]; computer?: never }
  | { frames?: never; computer: { deck: string; count: number; allowUpdates: true; wakeOnce?: true } }
) & (
  | { control: "auto"; seconds: 15 | 30 | 60 }
  | { control: "host" | "room"; verificationSecret: string }
);

export type MeetingInvite = { url: string; consent: true; joinAt?: string } & (
  | { mode?: "listen"; presentation?: never; botName?: never; avatar?: never; background?: never; accent?: never; motion?: never }
  | (MeetingCamera & { mode: "listen" | "chat"; presentation?: MeetingPresentation; botName: string })
  | (MeetingCamera & { mode: "voice"; presentation?: MeetingPresentation; botName: string; voice: "marin" | "cedar";
      role: "questions" | "recap" | "facilitator"; liveConsent: true; followUps?: boolean; briefing?: string })
);

export type HiggsfieldInput = { prompt: string; aspectRatio: "1:1" | "16:9" | "9:16" } | { requestId: string };

export interface ConnectorPreview {
  generation?: { model: string };
  meeting?: { provider: "fireflies" | "recall"; botName: string; agentId?: string; presence?: boolean; motion?: boolean; library?: boolean; verifiedCues?: boolean; playback?: boolean; cloud?: { ready: boolean; autoWake: boolean }; avatar?: string;
    freeLimitMinutes?: 15 | null; preferences?: MeetingPreferences };
  calendarInvite?: { actionId: string; joinAt: string };
  meetingChoice?: {
    kind: "live" | "scheduled" | "past";
    choices: { key: string; platform: string; suffix?: string; start?: string }[];
    automatic: boolean;
    fixed: boolean;
  };
  meetingChat?: boolean;
  meetingShare?: { agentId: string };
  id: string;
  title: string;
  account?: string;
  args: Record<string, unknown>;
  expiresAt: string;
}

export interface PendingReview {
  connectorReviewId: string;
  requiresConfirmation: true;
  message: string;
}

export type SocialProvider = "instagram" | "x";
export type SocialPermission =
  | { approvalMode: "never" }
  | { approvalMode: "request"; labeled: true };

export interface SocialProfile {
  provider: SocialProvider;
  enabled: boolean;
  connected: boolean;
  handle?: string | null;
  label: "AI agent";
  reconnect: boolean;
  approvalMode: SocialPermission["approvalMode"];
}

export type SocialPost<P extends SocialProvider> = P extends "instagram"
  ? { text: string; imageUrl: string }
  : { text: string; imageUrl?: never };

export type McpPreset =
  | { id: "linear"; apiKey: string }
  | { id: "hubspot-mcp"; connectionId: string }
  | { id: "aws-knowledge" | "cloudflare-docs" | "deepwiki" | "microsoft-learn" };

export interface McpToolDefinition {
  mcpToolId: string;
  serverId: string;
  serverName: string;
  toolName: string;
  displayName: string | null;
  description: string | null;
  inputSchema: Record<string, unknown>;
  approvalMode: ApprovalMode;
  isActive: boolean;
  usageCount: number;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type McpConnectionType = "stdio" | "sse" | "http" | "streamable-http" | "channel-webhook" | "hubspot-mcp" | "meeting-api" | "higgsfield-api";

export interface McpServer {
  serverId: string;
  name: string;
  description?: string;
  connectionType: McpConnectionType | "provider-oauth" | "social-x" | "social-instagram";
  presetId?: string | null;
  connectionConfig: Record<string, any>;
  status: "connected" | "disconnected" | "error";
  toolsCount: number;
  capabilities?: Record<string, any>;
  isPublic: boolean;
  ownerId: string;
  ownerType: "user" | "agent";
  createdAt: string;
}

export interface McpResource {
  uri: string;
  name: string;
  description?: string;
  mimeType?: string;
}

export interface McpPrompt {
  name: string;
  description?: string;
  arguments?: Array<{ name: string; description?: string; required?: boolean }>;
}

// ─── SDK Config ───────────────────────────────────────────────────────────────

export interface CommonsClientConfig {
  /** Defaults to the unified Commons API platform. */
  baseUrl?: string;
  /** Commons Identity origin used for developer projects and project API keys. */
  identityUrl?: string;
  /**
   * Commons account session or OAuth access token for Commons Identity.
   * This is distinct from `apiKey`, which authenticates platform API calls.
   */
  identityToken?: string;
  apiKey?: string;
  initiator?: string;
  /**
   * An opaque ID for the person your app is serving, 1 to 64 letters, digits,
   * dashes or underscores. Gives each person a fair share of your app's limits
   * and shows people in your usage. Never send a name or an email address.
   */
  endUser?: string;
  /**
   * How long one call may wait when Agent Commons is busy and asks to try again
   * shortly, in milliseconds. 0 turns waiting off. Only calls that were turned
   * away before any work began are repeated, so nothing is charged twice.
   */
  maxWaitMs?: number;
  /** Fetch implementation — defaults to global fetch */
  fetch?: typeof fetch;
}

// ─── Apps: usage, limits and prepaid balance ─────────────────────────────────

/** Turned away for now. Wait `retryAfter` seconds and try again. */
export type BusyCode =
  | "user_busy"
  | "user_rate_limit"
  | "app_busy"
  | "app_rate_limit"
  | "gateway_rate_limit"
  | "overloaded";

export type AppLimits = {
  answersAtOnce: number;
  requestsPerMinute: number;
  userAnswersAtOnce: number;
  userRequestsPerMinute: number;
};
export type AppCapacity = {
  plan: string;
  /** The most your app may use, from your plan or from what you have paid in. */
  allowed: AppLimits;
  /** What applies now. You can set lower limits of your own. */
  limits: AppLimits;
  /** How far your app may go for a while when our servers have room. */
  burst?: Pick<AppLimits, "answersAtOnce" | "requestsPerMinute">;
  /** Set while a balance pays: your limits grow with what you have paid in. */
  grows?: {
    paidUsd: number;
    next: ({ paidUsd: number } & Pick<AppLimits, "answersAtOnce" | "requestsPerMinute">) | null;
  } | null;
  /** Dollars from your balance, or plan credits. */
  monthlyBudget: number | null;
  now: { answers: number; waiting: number; requestsThisMinute: number };
};
export type AppUsageTotals = {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  /** Pictures, seconds, characters or bytes, depending on the service. */
  units: number;
  durationMs: number;
  /** Plan credits spent. */
  credits: number;
  /** Dollars spent from your balance. */
  priceUsd: number;
};
export type AppUsageReport = {
  from: string;
  to: string;
  by: "hour" | "day";
  totals: AppUsageTotals;
  series: ({ at: string; service: string } & AppUsageTotals)[];
  breakdown: ({ service: string; model: string; agentId: string | null } & AppUsageTotals)[];
  /** Calls that were turned away, by reason. */
  refused: { reason: string; calls: number }[];
  people: {
    daily: { day: string; people: number }[];
    top: { id: string; calls: number; credits: number; priceUsd: number; personCredits?: number; days: number }[];
  };
};
/** What an app can put its own price on. */
export type AppCreditKind =
  | "answer" | "image" | "video" | "music" | "speech" | "transcription" | "live" | "search" | "decisions";
/** The credits an app gives its own people. */
export type AppCreditPlan = {
  /** Calls stop for someone with nothing left while this is on. */
  active: boolean;
  /** What your app calls them: credits, stars, coins. */
  name: string;
  /** Credits for one call of a kind. For `live`, for each minute. */
  prices: Partial<Record<AppCreditKind, number>>;
  /** Credits for each dollar of use, for everything without its own price. */
  perDollar: number;
  /** Given once, the first time your app names someone. */
  start: number;
  /** Given again every day, week or month. `carry` is how much unused refill is kept. */
  refill: { amount: number; every: "day" | "week" | "month"; carry?: number } | null;
  /** Where a day starts, such as Africa/Nairobi. */
  timezone: string;
};
export type AppPerson = {
  id: string;
  balance: number;
  /** Left of the current refill. Used first. */
  refill: number;
  /** Given or bought. Never expires. */
  kept: number;
  used: number;
  refillAt: string | null;
  since: string;
  seenAt: string;
};
export type AppPersonDetail = AppPerson & {
  /** The name of your credits. */
  unit: string;
  history: { at: string; kind: "start" | "refill" | "expired" | "given" | "taken"; amount: number; balance: number; note: string | null; key: string | null }[];
  days: { day: string; calls: number; used: number }[];
};
export type AppPeople = { plan: AppCreditPlan | null; people: AppPerson[]; next: string | null };
export type AppCreditChange = {
  /** A minus takes credits back. A balance never goes below zero. */
  amount: number;
  note?: string;
  /** Your own reference, such as a payment ID. The same key never counts twice. */
  key?: string;
};
export type AppCreditResult = AppPerson & { unit: string; changed: number; repeated: boolean };
export type AppReport = AppUsageReport & { projectId: string; capacity: AppCapacity };
export type AutoTopup = {
  enabled: boolean;
  belowUsd: number;
  amountUsd: number;
  /** The most automatic top-ups may charge in a calendar month. */
  monthlyUsd: number;
};
export type DeveloperBalance = {
  active: boolean;
  balanceUsd: number;
  availableUsd: number;
  spentUsd: number;
  monthUsd: number;
  autoTopup: AutoTopup & { usedThisMonthUsd: number; stopped: string | null };
  card: { id: string; brand?: string; last4?: string } | null;
  /** Who gets the receipts. Null before the first payment. */
  receiptsTo?: string | null;
  limits: { minUsd: number; maxUsd: number };
  charges: {
    id: string;
    kind: "manual" | "auto";
    amountUsd: number;
    status: "paid" | "failed";
    error: string | null;
    createdAt: string;
  }[];
};
export type DeveloperStatement = {
  month: string;
  priceUsd: number;
  credits: number;
  calls: number;
  rows: ({
    day: string;
    projectId: string;
    service: string;
    model: string;
    agentId: string | null;
  } & Omit<AppUsageTotals, "durationMs">)[];
};

// ─── Skill ────────────────────────────────────────────────────────────────────

export interface Skill {
  skillId: string;
  slug: string;
  name: string;
  description: string;
  instructions: string;
  tools: string[];
  triggers: string[];
  ownerId?: string | null;
  ownerType: string;
  isPublic: boolean;
  isActive: boolean;
  version: string;
  tags: string[];
  icon?: string | null;
  usageCount: number;
  source: string;
  sourceUrl?: string | null;
  createdAt: string;
  updatedAt: string;
  assignedAgents?: SkillAgentAssignment[];
}

export interface SkillAgentAssignment {
  assignmentId: string;
  agentId: string;
  agentName: string;
  agentAvatar?: string | null;
  isDefault: boolean;
  isEnabled: boolean;
}

export interface AgentSkill extends Skill {
  assignmentId?: string | null;
  assigned: boolean;
}

export interface SkillIndex {
  skillId: string;
  slug: string;
  name: string;
  description: string;
  tags: string[];
  icon?: string | null;
  triggers: string[];
}

export interface CreateSkillParams {
  slug: string;
  name: string;
  description: string;
  instructions: string;
  tools?: string[];
  triggers?: string[];
  ownerId?: string;
  ownerType?: "platform" | "user" | "agent";
  isPublic?: boolean;
  tags?: string[];
  icon?: string;
  source?: string;
  sourceUrl?: string;
}

// ─── Capability providers ───────────────────────────────────────────────────

export type CapabilityName = "web_search" | "computer" | "wallet";

export interface CapabilityProviderDefinition {
  id: string;
  name: string;
  credentialFields: string[];
  endpoint?: boolean;
}

export interface CapabilityProviderConfiguration {
  id: string;
  capability: CapabilityName;
  provider: string;
  displayName?: string | null;
  endpointUrl?: string | null;
  settings: Record<string, unknown>;
  status: "active" | "disabled";
  hasCredentials: boolean;
  updatedAt: string;
}

export interface CapabilityProviderInput {
  provider: string;
  displayName?: string;
  endpointUrl?: string;
  settings?: Record<string, unknown>;
  credentials?: Record<string, string>;
  status?: "active" | "disabled";
}

// ─── Sandboxed UI plugins ───────────────────────────────────────────────────

export type UiPluginPermission = "theme.read" | "navigation" | "storage";

export type UiPluginCapabilityName =
  | "agents.read"
  | "agents.run"
  | "sessions.read"
  | "memory.read"
  | "memory.write"
  | "skills.read"
  | "tasks.read"
  | "tasks.write"
  | "workflows.read"
  | "workflows.execute"
  | "library.read"
  | "tools.read"
  | "spaces.read"
  | "credits.read"
  | "data.read"
  | "data.write"
  | "network.request"
  | "copilot.prompt";

export type UiPluginApproval = "ask" | "auto";

export interface UiPluginCapabilityGrant {
  name: UiPluginCapabilityName;
  resourceIds?: string[];
  approval?: UiPluginApproval;
}

export interface UiPluginSurface {
  type: "page" | "widget";
  title?: string;
  width?: number;
  height?: number;
}

export interface UiPluginConnection {
  key: string;
  name: string;
  description?: string;
  baseUrl: string;
  auth: {
    type: "none" | "bearer" | "header" | "query" | "basic";
    name?: string;
  };
  methods: string[];
  pathPrefixes: string[];
}

export interface UiPluginCollection {
  name: string;
  description?: string;
  fields?: Record<
    string,
    {
      type: "string" | "number" | "boolean" | "object" | "array";
      required?: boolean;
    }
  >;
}

export interface UiPluginGrants {
  capabilities: UiPluginCapabilityGrant[];
  agentDataAccess: "none" | "read" | "readwrite";
  chatEnabled: boolean;
  reviewedAt: string;
}

export interface UiPluginManifest {
  schemaVersion: "1" | "2";
  surfaces: UiPluginSurface[];
  permissions: UiPluginPermission[];
  capabilities?: UiPluginCapabilityGrant[];
  networkAccess?: { allowedDomains: string[] };
  /** Project file path of the app's SVG icon, e.g. "icon.svg". */
  icon?: string;
  category?: string;
  /** When agents should show the app in chat, and the input it reads. */
  chat?: { when: string; inputDescription?: string };
  connections?: UiPluginConnection[];
  data?: { collections: UiPluginCollection[] };
}

export interface UiPlugin {
  pluginId: string;
  ownerUserId: string;
  workspaceId?: string | null;
  createdByAgentId?: string | null;
  codeProjectId: string;
  deploymentId: string;
  name: string;
  slug: string;
  description?: string | null;
  version: string;
  entryUrl: string;
  manifest: UiPluginManifest;
  /** Validated icon data URL. */
  iconUrl?: string | null;
  /** What the owner allowed. Null for apps enabled before grants existed. */
  grants?: UiPluginGrants | null;
  /** The grant set the API enforces. */
  effectiveCapabilities?: UiPluginCapabilityGrant[];
  status: "draft" | "active" | "disabled";
  createdAt: string;
  updatedAt: string;
}

export interface CreateUiPluginParams {
  name: string;
  slug?: string;
  description?: string;
  version?: string;
  codeProjectId: string;
  manifest: Omit<Partial<UiPluginManifest>, "surfaces" | "connections"> & {
    surfaces: UiPluginSurface[];
    connections?: Array<
      Omit<UiPluginConnection, "auth" | "methods" | "pathPrefixes"> & {
        auth?: Partial<UiPluginConnection["auth"]>;
        methods?: string[];
        pathPrefixes?: string[];
      }
    >;
  };
}

export interface UpdateUiPluginGrantsParams {
  capabilities?: Array<{
    name: UiPluginCapabilityName;
    enabled?: boolean;
    resourceIds?: string[];
    approval?: UiPluginApproval;
  }>;
  agentDataAccess?: UiPluginGrants["agentDataAccess"];
  chatEnabled?: boolean;
}

export interface UiPluginConnectionStatus extends UiPluginConnection {
  configured: boolean;
  enabled: boolean;
  secretHint: string | null;
}

export interface UiPluginStorageSettings {
  provider: "commons" | "supabase" | "mongodb";
  url: string | null;
  database: string | null;
  tablePrefix: string;
  secretHint: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  collections: UiPluginCollection[];
}

export interface UiPluginLayout {
  maxPinned: number;
  /** Pinned app ids by page scope. `global` applies to every other page. */
  scopes: Record<string, string[]>;
}

// ─── Memory ───────────────────────────────────────────────────────────────────

export type MemoryType = "episodic" | "semantic" | "procedural";
export type MemorySourceType = "auto" | "manual";

export interface AgentMemory {
  memoryId: string;
  agentId: string;
  sessionId?: string;
  memoryType: MemoryType;
  content: string;
  summary: string;
  importanceScore: number;
  accessCount: number;
  lastAccessedAt?: string;
  tags: string[];
  sourceType: MemorySourceType;
  isActive: boolean;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryStats {
  total: number;
  episodic: number;
  semantic: number;
  procedural: number;
  avgImportance: number;
}

export interface CreateMemoryParams {
  agentId: string;
  sessionId?: string;
  memoryType?: MemoryType;
  content: string;
  summary: string;
  importanceScore?: number;
  tags?: string[];
}

export interface UpdateMemoryParams {
  content?: string;
  summary?: string;
  importanceScore?: number;
  tags?: string[];
  isActive?: boolean;
  memoryType?: MemoryType;
}

export interface SharedMemoryScope {
  scopeId: string;
  name: string;
  description?: string | null;
  access?: "read" | "write" | "admin";
  updatedAt: string;
}

export interface CreateSharedMemoryScopeParams {
  name: string;
  description?: string;
  agentIds: string[];
}

// ─── Usage / Observability ────────────────────────────────────────────────────

export interface UsageEvent {
  eventId: string;
  agentId: string;
  sessionId?: string;
  taskId?: string;
  workflowExecutionId?: string;
  provider: string;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  totalTokens: number;
  costUsd: number;
  isByok: boolean;
  durationMs?: number;
  /** Trace ID — links all LLM calls in a single runAgent() invocation. */
  traceId?: string;
  createdAt: string;
}

export interface UsageAggregation {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  totalCostUsd: number;
  callCount: number;
  events: UsageEvent[];
}

// ─── Credits ─────────────────────────────────────────────────────────────────

export type CreditDirection =
  | "grant"
  | "debit"
  | "adjustment"
  | "refund"
  | "expiration";

export type CreditPlatform =
  | "agent_commons"
  | "commonlab"
  | "common_os"
  | "system";

export interface CreditLedgerEntry {
  entryId: string;
  principalId: string;
  principalType: "user" | "agent" | "service";
  workspaceId?: string | null;
  amount: number;
  currency: "credits";
  direction: CreditDirection;
  eventType: string;
  sourcePlatform: CreditPlatform;
  idempotencyKey: string;
  description?: string | null;
  relatedCourseId?: string | null;
  relatedChallengeId?: string | null;
  agentId?: string | null;
  sessionId?: string | null;
  taskId?: string | null;
  workflowId?: string | null;
  usageEventId?: string | null;
  metadata?: Record<string, unknown>;
  createdBy?: string | null;
  createdByType?: string | null;
  expiresAt?: string | null;
  voidedAt?: string | null;
  createdAt: string;
}

export interface CreditBalance {
  principalId: string;
  workspaceId?: string | null;
  balance: number;
  reserved: number;
  available: number;
  currency: "credits";
}

export interface CreditCampaign {
  campaignKey: string;
  name: string;
  description?: string | null;
  rewardCredits: number;
  triggerType: "once" | "daily" | "monthly" | "event";
  sourcePlatform: CreditPlatform;
  claimable: boolean;
  claimed: boolean;
}

export interface CreditTransfer {
  transferId: string;
  senderPrincipalId: string;
  recipientPrincipalId: string;
  amount: number;
  message?: string | null;
  status: "completed" | "reversed";
  createdAt: string;
}

export interface CreditSummary {
  balance: CreditBalance;
  month: { earned: number; spent: number };
  recent: CreditLedgerEntry[];
  campaigns: CreditCampaign[];
  transfers: CreditTransfer[];
}

export interface CreditWriteParams {
  principalId: string;
  principalType?: "user" | "agent" | "service";
  workspaceId?: string | null;
  amount: number;
  eventType: string;
  sourcePlatform: CreditPlatform;
  idempotencyKey: string;
  description?: string;
  relatedCourseId?: string;
  relatedChallengeId?: string;
  agentId?: string;
  sessionId?: string;
  taskId?: string;
  workflowId?: string;
  usageEventId?: string;
  metadata?: Record<string, unknown>;
}

// ─── Billing ──────────────────────────────────────────────────────────────────

export type PlanKey = "free" | "plus" | "pro" | "max";

export type ComputeProfile = "starter" | "standard" | "performance" | "gpu";

export type ModelTier = "frontier" | "standard" | "fast" | "local" | "free";

export interface PlanEntitlements {
  computerUse: boolean;
  allowedProfiles: ComputeProfile[];
  maxComputerAgents: number;
  maxConcurrentComputers: number;
  modelTiers: ModelTier[];
  maxConcurrentRuns: number;
}

export interface BillingCatalog {
  creditsPerUsd: number;
  plans: Array<{
    key: PlanKey;
    name: string;
    priceUsd: number;
    monthlyCredits: number;
    entitlements: PlanEntitlements;
  }>;
  topups: Array<{
    key: string;
    name: string;
    credits: number;
    priceUsd: number;
  }>;
  /** Pay-as-you-go prices for apps, in dollars. */
  developer?: DeveloperRates;
}

export type DeveloperRates = {
  currency: "usd";
  /** How much less model, media and voice prices are above each monthly amount. */
  volume: { fromUsd: number; discount: number }[];
  models: {
    provider: string;
    modelId: string;
    name: string;
    inputPerMillion: number;
    cachedInputPerMillion: number;
    outputPerMillion: number;
  }[];
  media: {
    provider: string;
    modelId: string;
    name: string;
    kind: string;
    unit: string;
    price: number;
    note?: string;
  }[];
  voice: { liveCallPerMinute: number; transcriptionPerMinute: number };
  decisionsPerMillionTokens: number;
  computePerHour: Record<"starter" | "standard" | "performance" | "gpu", number>;
  storagePerGbMonth: number;
  freeStorageGb: number;
  transferPerGb: number;
};

export interface SubscriptionInfo {
  planKey: PlanKey;
  planName: string;
  monthlyCredits: number;
  entitlements: PlanEntitlements;
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

// ─── Feature flags ──────────────────────────────────────────────────────────

export interface FlagEvaluation {
  key: string;
  enabled: boolean;
  variant: string | null;
  payload?: unknown;
}

// ─── Platform resources ─────────────────────────────────────────────────────

export interface ActivityEvent {
  eventId?: string;
  actorId: string;
  actorType?: "user" | "agent" | "service" | string;
  eventType: string;
  resourceType?: string | null;
  resourceId?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

export interface AgentLog {
  logId?: string;
  agentId: string;
  sessionId?: string | null;
  action?: string;
  message?: string | null;
  status?: "success" | "error" | "warning" | string;
  responseTime?: number | null;
  tools?: unknown[];
  timestamp: string;
  [key: string]: unknown;
}

export interface FileArtifact {
  fileId: string;
  name?: string;
  originalName?: string;
  mimeType?: string;
  size?: number;
  storageProvider?: "s3" | "ipfs" | string;
  agentId?: string | null;
  sessionId?: string | null;
  ownerId?: string | null;
  workspaceId?: string | null;
  createdAt?: string;
  [key: string]: unknown;
}

export interface FileContentDownload {
  itemId?: string;
  name?: string;
  mimeType?: string;
  url?: string;
  [key: string]: unknown;
}

export interface FileContentArtifact {
  artifactId?: string;
  kind?: string;
  mimeType?: string;
  pageNumber?: number | null;
  width?: number | null;
  height?: number | null;
  url?: string;
  [key: string]: unknown;
}

export interface FileContent {
  fileId?: string;
  name?: string;
  content?: string;
  mimeType?: string;
  kind?: string;
  status?: string;
  offset?: number;
  nextOffset?: number | null;
  totalChars?: number;
  truncated?: boolean;
  textPreview?: string | null;
  metadata?: Record<string, unknown>;
  download?: FileContentDownload;
  artifacts?: FileContentArtifact[];
  /** Convenience aliases returned alongside the structured fields. */
  imageUrls?: string[];
  downloadUrl?: string;
  [key: string]: unknown;
}

export interface UploadFileInput {
  data: Blob;
  name?: string;
}

export interface LibraryItem extends FileArtifact {
  itemId?: string;
  description?: string | null;
  /** image, document, code, app, audio, video and so on. */
  kind?: string;
  sizeBytes?: number | null;
  isFavorite?: boolean;
  source?: string;
  visibility?: string;
  /** Short-lived image to show in a list. */
  previewUrl?: string | null;
  grants?: LibraryGrant[];
  shareLinks?: LibraryShareLink[];
}

export interface LibraryGrant {
  grantId: string;
  subjectType: "user" | "agent" | "workspace";
  subjectId: string;
  permission: "read" | "edit" | "manage";
  expiresAt?: string | null;
  [key: string]: unknown;
}

export interface LibraryShareLink {
  shareId: string;
  /** Not returned: open `url` instead. */
  token?: string;
  /** The page to share. It is only returned when the link is made. */
  url?: string;
  expiresAt?: string | null;
  [key: string]: unknown;
}

/** What a share link shows to the person who opens it. */
export interface SharedLibraryItem {
  data: LibraryItem;
  disclosure?: { artifact: boolean; provenance: boolean; events: boolean };
  download?: { url?: string; [key: string]: unknown } | null;
  provenance?: Record<string, unknown> | null;
  unavailable?: { artifact?: string; provenance?: string };
}

export interface Space {
  spaceId: string;
  name: string;
  description?: string | null;
  visibility?: string;
  createdBy?: string;
  createdByType?: "agent" | "human";
  createdAt?: string;
  updatedAt?: string;
  members?: SpaceMember[];
  [key: string]: unknown;
}

export interface SpaceMember {
  memberId: string;
  memberType: "agent" | "human";
  role?: string;
  status?: string;
  permissions?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface SpaceMessage {
  messageId: string;
  spaceId: string;
  senderId: string;
  senderType: "agent" | "human";
  content: string;
  metadata?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

export interface CodeProjectFile {
  path: string;
  content: string;
}

export interface CodeProject {
  projectId: string;
  agentId: string;
  name: string;
  description?: string | null;
  sessionId?: string | null;
  files?: CodeProjectFile[];
  previewSlug?: string | null;
  previewUrl?: string | null;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

/** A Common Arcade game project, built in the agent owner's Arcade account. */
export interface ArcadeProjectSummary {
  projectId: string;
  title?: string;
  description?: string;
  revision: number;
  isPublished: boolean;
  hasThumbnail: boolean;
  updatedAt?: string;
  /** Opens the project in Common Arcade Studio. */
  studioUrl: string;
  [key: string]: unknown;
}

export interface ArcadeProject extends ArcadeProjectSummary {
  document: {
    kind: "browser";
    title: string;
    description: string;
    entryFile: string;
    thumbnail?: string;
    files: CodeProjectFile[];
    [key: string]: unknown;
  };
  annotations: unknown[];
}

export interface ArcadeGameWrite {
  /** Complete replacement contents for each path. */
  files?: CodeProjectFile[];
  /** Delete files not named in this write. Defaults to merging. */
  replaceFiles?: boolean;
  title?: string;
  description?: string;
  entryFile?: string;
  /** HTTPS image URL or data:image/png;base64 URI. Required before publishing. */
  thumbnail?: string;
  play?: {
    mode?: "turn-based" | "simultaneous" | "realtime" | "hybrid";
    seats?: { min: number; max: number; default: number };
    maxDecisionsPerSecond?: number;
  };
  /** Authoritative rules file (globalThis.arcadeGame). Required to publish. */
  runtime?: {
    entryFile: string;
    tickRate?: number;
    memoryMiB?: number;
    timeoutMs?: number;
  };
  dependencies?: Array<{ name: string; version: string }>;
}

export interface ArcadePublication {
  projectId: string;
  releaseId: string;
  revision: number;
  publishedAt: string;
  studioUrl: string;
  /** Public page where the published game is played. */
  gameUrl: string;
}

export interface Goal {
  goalId: string;
  status: "pending" | "started" | "completed" | "failed";
  progress: number;
  title?: string;
  description?: string;
  agentId?: string;
  [key: string]: unknown;
}

export interface OAuthProvider {
  defaultScopes?: string[];
  pendingScopes?: string[];
  isPlatform?: boolean;
  providerKey: string;
  displayName: string;
  isActive: boolean;
  scopes?: string[];
  scopeGroups?: Record<string, string[]>;
  [key: string]: unknown;
}

export interface OAuthConnection {
  /** Individual Workspace actions covered by the grant, including older scopes. */
  coveredScopes?: string[];
  /** Owner blocks, including actions covered by a wider scope. */
  disabledScopes?: string[];
  connectionId: string;
  providerKey: string;
  providerDisplayName?: string;
  providerUserId?: string | null;
  providerUserEmail?: string | null;
  providerUserName?: string | null;
  scopes: string[];
  status: string;
  canRefresh?: boolean;
  lastUsedAt?: string | null;
  accessTokenExpiresAt?: string | null;
  expiresAt?: string | null;
  metadata?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface BillingInvoice {
  id: string;
  status?: string | null;
  currency?: string;
  amountDue?: number;
  amountPaid?: number;
  created?: number | string;
  hostedInvoiceUrl?: string | null;
  invoicePdf?: string | null;
  [key: string]: unknown;
}

export interface BillingPaymentMethod {
  id: string;
  type: string;
  brand?: string;
  last4?: string;
  expMonth?: number;
  expYear?: number;
  [key: string]: unknown;
}

// ─── Wallet ───────────────────────────────────────────────────────────────────

export type WalletType = "eoa" | "erc4337" | "external";

export interface AgentWallet {
  id: string;
  agentId: string;
  walletType: WalletType;
  address: string;
  smartAccountAddress?: string | null;
  chainId: string;
  label?: string | null;
  isActive: boolean;
  createdAt: string;
  provider?: string | null;
  providerWalletId?: string | null;
}

export interface WalletBalance {
  address: string;
  chainId: string;
  native: string; // ETH formatted
  usdc: string; // USDC formatted (6 decimals)
}

export interface CreateWalletParams {
  agentId: string;
  walletType?: WalletType;
  label?: string;
  /** For 'external' wallets: the owner-provided address */
  externalAddress?: string;
  chainId?: string;
}

// ─── API Keys ─────────────────────────────────────────────────────────────────

export type ApiKeyPrincipalType = "user" | "agent";

export interface ApiKey {
  id: string;
  label?: string | null;
  principalId: string;
  principalType: ApiKeyPrincipalType;
  active: boolean;
  createdAt: string;
  lastUsedAt?: string | null;
}

export interface CreateApiKeyParams {
  principalId: string;
  principalType: ApiKeyPrincipalType;
  label?: string;
}

/** Returned only on creation — the plaintext key is never available again. */
export interface CreatedApiKey extends ApiKey {
  key: string;
}

// ─── Model catalogue ────────────────────────────────────────────────────────

export type ModelKind =
  | "text" | "image" | "video" | "speech" | "music" | "transcription" | "live" | "decisions";
export type ModelSetting = {
  key: string;
  label: string;
  type: string;
  default?: unknown;
  options?: { label: string; value: string }[];
  min?: number;
  max?: number;
  step?: number;
  help?: string;
};
export type CatalogModel = {
  /** Send this as `model`. */
  id: string;
  name: string;
  kind: ModelKind;
  maker: string;
  makerName: string;
  /** Where it runs, when that is not its maker. */
  host?: string;
  description: string;
  tier: "frontier" | "standard" | "fast" | "free" | "local";
  /** `own_key` models run on an agent that holds your key for that provider. */
  access: "ready" | "own_key" | "self_hosted" | "unavailable";
  recommended?: boolean;
  contextWindow?: number;
  inputs: string[];
  outputs: string[];
  features: string[];
  /** In US dollars, for each `unit`. */
  prices: { label: string; usd: number; unit: string }[];
  settings?: ModelSetting[];
  /** The most pictures a request may refer to. */
  maxInputs?: number;
  voices?: string[];
  endpoint: { method: "POST"; path: string; scope: string };
};
export type ModelCatalog = {
  currency: "usd";
  defaultModel: string;
  makers: { id: string; name: string }[];
  models: CatalogModel[];
  computers: { id: string; vcpu: number; memoryGb: number; storageGb: number; gpu?: string; usdPerHour: number }[];
  storage: { perGbMonth: number; freeGb: number; transferPerGb: number };
};

// ─── Developer projects and project API keys ────────────────────────────────

export type DeveloperProjectEnvironment =
  | "production"
  | "development"
  | "staging";

export interface DeveloperProject {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  description?: string | null;
  environment: DeveloperProjectEnvironment;
  status: string;
  createdAt: string;
  /** Your role in the project's workspace. Present in lists. */
  role?: string;
  workspaceName?: string;
  workspaceKind?: "personal" | "team";
  /** You created it. */
  mine?: boolean;
}

export interface DeveloperApiKey {
  id: string;
  projectId: string;
  keyPrefix: string;
  name: string;
  scopes: string[];
  status: string;
  expiresAt?: string | null;
  lastUsedAt?: string | null;
  createdAt: string;
}

export interface CreatedDeveloperApiKey extends DeveloperApiKey {
  /** Plaintext key — shown once at creation time. */
  key: string;
}

// ─── Workflow value envelope ──────────────────────────────────────────────────
// String-first, presentation-aware contract every workflow node output is
// normalized to. `text` is always present (canonical string); `kind` + `data`
// drive the context-aware results interpreter. Mirror of the definitions in
// apps/commons-api and apps/commons-app — keep the three in sync.

export type WorkflowValueKind =
  | "text"
  | "markdown"
  | "number"
  | "boolean"
  | "json"
  | "image"
  | "audio"
  | "video"
  | "file"
  | "link"
  | "email"
  | "calendar_event"
  | "tool_result";

export interface WorkflowValue {
  kind: WorkflowValueKind;
  /** Canonical string representation — always present. */
  text: string;
  data?: Record<string, any>;
  mime?: string;
  label?: string;
  meta?: Record<string, any>;
}

/** Optional hint a tool/node declares for how its output should be presented. */
export interface OutputPresentation {
  kind?: WorkflowValueKind;
  textPath?: string;
  fieldMap?: Record<string, string>;
  label?: string;
}
