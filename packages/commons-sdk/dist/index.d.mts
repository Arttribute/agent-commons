import { LiveCallTicket } from './realtime.mjs';

type ModelProvider = "openai" | "anthropic" | "google" | "byteplus" | "mistral" | "groq" | "ollama" | "openrouter" | "xai" | "custom" | "hosted-free";
interface ModelConfig {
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
type AgentRuntimeType = "native" | "openclaw" | "hermes" | "custom";
type AgentRuntimeStatus = "disabled" | "provisioning" | "starting" | "ready" | "degraded" | "stopped" | "failed";
interface AgentRuntimeConfig {
    deploymentMode?: "managed" | "external";
    channelPolicy?: "pairing" | "allowlist" | "open" | "disabled";
    enabledPlugins?: string[];
    enabledToolsets?: string[];
    memoryMode?: "native" | "platform" | "hybrid";
    metadata?: Record<string, string | number | boolean>;
}
interface AgentRuntime {
    runtimeType: AgentRuntimeType;
    version?: string | null;
    status: AgentRuntimeStatus;
    config: AgentRuntimeConfig;
    capabilities: Record<string, boolean>;
    updatedAt?: string | null;
    managed: boolean;
    computer?: AgentComputer | null;
}
interface Agent {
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
interface CopilotChange {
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
/** Agent computers are durable. Runtime pods may be replaced, but this identity persists. */
type AgentComputerLifecycle = "persistent";
type ComputerPersistence = AgentComputerLifecycle;
type ComputerLifecycle = AgentComputerLifecycle;
type ComputerResourceProfile = "starter" | "standard" | "performance" | "gpu";
type ComputerResourceMode = "fixed" | "elastic";
type AgentComputerResourceProfile = ComputerResourceProfile;
type AgentComputerResourceMode = ComputerResourceMode;
/**
 * Common accelerator names. Providers may expose additional values without
 * requiring an SDK release, so string extensions remain valid.
 */
type ComputerGpuType = "nvidia-t4" | "nvidia-l4" | "nvidia-a10" | "nvidia-a100" | "nvidia-h100" | "nvidia-h200" | "nvidia-b200" | (string & {});
interface ComputerGpu {
    count: number;
    type?: ComputerGpuType;
}
type AgentComputerGpuType = ComputerGpuType;
type AgentComputerGpu = ComputerGpu;
/** Public, provider-neutral resource units. */
interface ComputerResources {
    vcpu: number;
    memoryGiB: number;
    storageGiB: number;
    gpu?: ComputerGpu | null;
}
type AgentComputerResources = ComputerResources;
interface ComputerResourceUpdate {
    vcpu?: number;
    memoryGiB?: number;
    storageGiB?: number;
    gpu?: ComputerGpu | null;
}
type AgentComputerDesiredState = "running" | "sleeping" | "disabled";
type AgentComputerStatus = "disabled" | "provisioning" | "starting" | "running" | "idle" | "sleeping" | "resizing" | "restarting" | "stopping" | "error" | "unavailable" | "stopped" | "terminated" | "failed";
type ComputerNetworkAccess = "standard" | "restricted" | "disabled" | (string & {});
/**
 * Mutable computer settings only. Server-owned identity, provider, billing,
 * timestamps, and runtime fields intentionally cannot be submitted here.
 */
interface ComputerConfigUpdate {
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
interface AgentComputerConfig {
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
interface AgentComputerBrowser {
    status?: "off" | "starting" | "on" | "error";
    url?: string | null;
    title?: string | null;
    screenshot?: string | null;
    lastAction?: string | null;
    error?: string | null;
    updatedAt?: string | null;
}
interface AgentComputerTerminal {
    lastCommand?: string | null;
    lastExitCode?: number | null;
    lastOutput?: string | null;
    updatedAt?: string | null;
}
/** The one persistent cloud computer assigned to an agent. */
interface AgentComputer {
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
interface AgentComputerInstance {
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
interface ComputerActionParams {
    reason?: string;
}
interface ComputerResizeParams {
    resourceProfile?: ComputerResourceProfile;
    resourceMode?: ComputerResourceMode;
    resources?: ComputerResourceUpdate;
}
interface ComputerCommandParams {
    command: string;
    cwd?: string;
    timeoutSeconds?: number;
}
interface ComputerFile {
    path: string;
    content: string;
}
interface ComputerBrowserOpenParams {
    url: string;
}
interface AgentComputerEvent {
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
interface AgentCardSkill {
    id: string;
    name: string;
    description?: string;
    tags?: string[];
}
interface CreateAgentParams {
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
interface GenerateImageParams {
    prompt: string;
    n?: number;
    size?: "1024x1024" | "1024x1536" | "1536x1024" | "auto";
    quality?: "low" | "medium" | "high" | "auto";
    sessionId?: string;
    /** Stable caller-provided identifier used to make capability billing idempotent. */
    operationId?: string;
}
interface GeneratedImageAsset {
    fileId: string;
    name: string;
    url?: string;
    prompt: string;
    model: string;
}
interface Session {
    sessionId: string;
    agentId: string;
    initiator: string;
    title?: string;
    model: ModelConfig & {
        name?: string;
    };
    createdAt: string;
    /** 'cli' | 'web' — origin of the session, used for filtering in the UI */
    source?: "cli" | "web";
    /** Same as source; returned from the backend column `initiator_type` */
    initiatorType?: "cli" | "web";
}
/** The whole answer of a run. */
interface RunAnswer {
    /** What the agent said. */
    content: string;
    /** Send it with the next message to continue the conversation. */
    sessionId: string;
    title?: string;
    traceId?: string;
    durationMs?: number;
    usage?: {
        inputTokens: number;
        outputTokens: number;
        cachedTokens: number;
        totalTokens: number;
        costUsd: number;
    };
    metadata?: {
        toolCalls?: any[];
        agentCalls?: any[];
        model?: {
            provider: string;
            modelId: string;
        };
        [key: string]: any;
    };
    [key: string]: any;
}
interface RunParams {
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
    attachments?: Array<{
        fileId: string;
    }>;
    /** Extra text injected into the agent's system prompt. Used by the CLI to deliver the local tools manifest. */
    cliContext?: string;
    /** Caller-owned function catalog executed through cli_tool_request events. */
    cliTools?: Array<{
        name: string;
        description: string;
        parameters: Record<string, unknown>;
    }>;
}
interface ProvenanceLineage {
    schemaVersion: 1;
    kind: "web_search" | "workflow" | "decision" | "delegation" | "library_retrieval" | "knowledge_retrieval" | "tool";
    tool?: {
        name: string;
        provider?: string;
        invocationId?: string;
    };
    query?: {
        text: string;
        sha256?: string;
    };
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
type KnowledgePermission = "read" | "write" | "manage";
type KnowledgeProviderId = "native" | "browser_filesystem";
interface KnowledgeProviderDefinition {
    id: KnowledgeProviderId;
    name: string;
    description: string;
    capabilities: {
        editable: boolean;
        import: boolean;
        clientSync: boolean;
    };
}
interface KnowledgeGrant {
    grantId: string;
    spaceId: string;
    subjectType: "user" | "agent" | "workspace";
    subjectId: string;
    permission: KnowledgePermission;
    autoRetrieve: boolean;
    createdAt: string;
    updatedAt: string;
}
interface KnowledgeSpace {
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
    counts: {
        documents: number;
        links: number;
        folders: number;
    };
    grants?: KnowledgeGrant[];
    workspaceId?: string | null;
    createdAt: string;
    updatedAt: string;
}
interface KnowledgeFolder {
    folderId: string;
    spaceId: string;
    path: string;
    createdAt: string;
    updatedAt: string;
}
interface KnowledgeLink {
    linkId: string;
    relation: "wikilink" | "markdown" | "frontmatter";
    documentId?: string | null;
    title?: string | null;
    path?: string | null;
    targetPath?: string;
    label?: string | null;
}
interface KnowledgeDocument {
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
interface KnowledgeGraph {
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
interface KnowledgeSearchResult {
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
interface ProvenanceRun {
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
interface ProvenanceEvent {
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
    metadata?: {
        lineage?: ProvenanceLineage;
        [key: string]: unknown;
    };
    startedAt: string;
    endedAt?: string;
}
interface ProvenanceTrajectory {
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
interface ChatMessage {
    role: "user" | "assistant" | "system" | "tool";
    content: string | Array<{
        type: "text";
        text: string;
    } | {
        type: "image_url";
        image_url: {
            url: string;
        };
    } | Record<string, any>>;
    tool_call_id?: string;
    name?: string;
}
type StreamEventType = "token" | "tool" | "toolProgress" | "toolStart" | "toolEnd" | "agent_step" | "run_started" | "final" | "completed" | "failed" | "cancelled" | "status" | "expression" | "keepalive" | "cli_tool_request" | "error";
interface StreamEvent {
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
interface Workflow {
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
interface WorkflowDefinition {
    startNodeId?: string;
    endNodeId?: string;
    nodes: WorkflowNode[];
    edges: WorkflowEdge[];
    outputMapping?: Record<string, string>;
}
type WorkflowNodeType = "tool" | "input" | "output" | "condition" | "transform" | "loop" | "agent_processor" | "workflow" | "human_approval";
interface WorkflowNode {
    id: string;
    type: WorkflowNodeType | string;
    toolId?: string;
    toolName?: string;
    agentId?: string;
    agentAvatar?: string;
    workflowId?: string;
    label?: string;
    position?: {
        x: number;
        y: number;
    };
    config?: Record<string, any>;
}
interface WorkflowEdge {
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
interface WorkflowExecution {
    executionId: string;
    workflowId: string;
    status: "running" | "completed" | "failed" | "cancelled" | "awaiting_approval";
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
interface Task {
    taskId: string;
    agentId: string;
    sessionId: string;
    title: string;
    description?: string;
    status: "pending" | "started" | "running" | "completed" | "failed" | "cancelled";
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
interface CreateTaskParams {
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
interface Tool {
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
interface CreateToolParams {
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
interface ToolKey {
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
interface CreateToolKeyParams {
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
interface ToolPermission {
    id: string;
    toolId: string;
    subjectId: string;
    subjectType: "user" | "agent";
    permission: "read" | "execute" | "admin";
    grantedBy?: string;
    createdAt: string;
    expiresAt?: string;
}
type A2ATaskState = "submitted" | "working" | "input-required" | "completed" | "failed" | "canceled";
interface A2ATextPart {
    type: "text";
    text: string;
    metadata?: Record<string, any>;
}
interface A2ADataPart {
    type: "data";
    data: Record<string, any>;
    metadata?: Record<string, any>;
}
interface A2AFilePart {
    type: "file";
    file: {
        name?: string;
        mimeType?: string;
        bytes?: string;
        uri?: string;
    };
    metadata?: Record<string, any>;
}
type A2AMessagePart = A2ATextPart | A2ADataPart | A2AFilePart;
interface A2AMessage {
    role: "user" | "agent";
    parts: A2AMessagePart[];
    contextId?: string;
    messageId?: string;
    taskId?: string;
    metadata?: Record<string, any>;
}
interface A2AArtifact {
    artifactId?: string;
    name?: string;
    description?: string;
    parts: A2AMessagePart[];
    index?: number;
    metadata?: Record<string, any>;
}
interface A2ATask {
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
interface A2ASkill {
    id: string;
    name: string;
    description?: string;
    tags?: string[];
    examples?: string[];
    inputModes?: string[];
    outputModes?: string[];
}
interface AgentCard {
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
interface A2ASendTaskParams {
    id?: string;
    message: A2AMessage;
    pushNotification?: {
        url: string;
        token?: string;
    };
}
type ApprovalMode = "never" | "request" | "automatic";
interface ConnectorApp {
    id: string;
    providerKey: string;
    name: string;
    connected: boolean;
    connectionId?: string;
    accountName?: string;
    error?: string;
    tools: {
        name: string;
        readOnly: boolean;
        schema: unknown;
    }[];
}
type MeetingConnection = {
    provider: "fireflies" | "granola" | "otter" | "tldv";
    apiKey: string;
} | {
    provider: "recall";
    apiKey: string;
    region: "us-east-1" | "us-west-2" | "eu-central-1" | "ap-northeast-1";
};
type MeetingCamera = {
    avatar?: never;
    background?: never;
    accent?: never;
} | {
    avatar: string;
    background?: string;
    accent?: string;
};
type MeetingPreferences = {
    inviteOnCreate: boolean;
    showAvatar: boolean;
    background: string;
    accent?: string;
    mode: "listen" | "chat" | "voice";
    voice: "marin" | "cedar";
    followUps?: boolean;
    role: "questions" | "recap" | "facilitator";
};
/** Explicit, per-invitation playback. Each frame is a raw base64 JPEG. */
type MeetingPresentation = {
    shareConsent: true;
} & ({
    frames: string[];
    computer?: never;
} | {
    frames?: never;
    computer: {
        deck: string;
        count: number;
        allowUpdates: true;
        wakeOnce?: true;
    };
}) & ({
    control: "auto";
    seconds: 15 | 30 | 60;
} | {
    control: "host" | "room";
    verificationSecret: string;
});
type MeetingInvite = {
    url: string;
    consent: true;
    joinAt?: string;
} & ({
    mode?: "listen";
    presentation?: never;
    botName?: never;
    avatar?: never;
    background?: never;
    accent?: never;
} | (MeetingCamera & {
    mode: "listen" | "chat";
    presentation?: MeetingPresentation;
    botName: string;
}) | (MeetingCamera & {
    mode: "voice";
    presentation?: MeetingPresentation;
    botName: string;
    voice: "marin" | "cedar";
    role: "questions" | "recap" | "facilitator";
    liveConsent: true;
    followUps?: boolean;
    briefing?: string;
}));
type HiggsfieldInput = {
    prompt: string;
    aspectRatio: "1:1" | "16:9" | "9:16";
} | {
    requestId: string;
};
interface ConnectorPreview {
    generation?: {
        model: string;
    };
    meeting?: {
        provider: "fireflies" | "recall";
        botName: string;
        agentId?: string;
        presence?: boolean;
        playback?: boolean;
        cloud?: {
            ready: boolean;
            autoWake: boolean;
        };
        avatar?: string;
        freeLimitMinutes?: 15 | null;
        preferences?: MeetingPreferences;
    };
    calendarInvite?: {
        actionId: string;
        joinAt: string;
    };
    meetingChat?: boolean;
    meetingShare?: {
        agentId: string;
    };
    id: string;
    title: string;
    account?: string;
    args: Record<string, unknown>;
    expiresAt: string;
}
interface PendingReview {
    connectorReviewId: string;
    requiresConfirmation: true;
    message: string;
}
type SocialProvider = "instagram" | "x";
type SocialPermission = {
    approvalMode: "never";
} | {
    approvalMode: "request";
    labeled: true;
};
interface SocialProfile {
    provider: SocialProvider;
    enabled: boolean;
    connected: boolean;
    handle?: string | null;
    label: "AI agent";
    reconnect: boolean;
    approvalMode: SocialPermission["approvalMode"];
}
type SocialPost<P extends SocialProvider> = P extends "instagram" ? {
    text: string;
    imageUrl: string;
} : {
    text: string;
    imageUrl?: never;
};
type McpPreset = {
    id: "linear";
    apiKey: string;
} | {
    id: "hubspot-mcp";
    connectionId: string;
} | {
    id: "aws-knowledge" | "cloudflare-docs" | "deepwiki" | "microsoft-learn";
};
interface McpToolDefinition {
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
type McpConnectionType = "stdio" | "sse" | "http" | "streamable-http" | "channel-webhook" | "hubspot-mcp" | "meeting-api" | "higgsfield-api";
interface McpServer {
    serverId: string;
    name: string;
    description?: string;
    connectionType: McpConnectionType | "social-x" | "social-instagram";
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
interface McpResource {
    uri: string;
    name: string;
    description?: string;
    mimeType?: string;
}
interface McpPrompt {
    name: string;
    description?: string;
    arguments?: Array<{
        name: string;
        description?: string;
        required?: boolean;
    }>;
}
interface CommonsClientConfig {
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
/** Turned away for now. Wait `retryAfter` seconds and try again. */
type BusyCode = "user_busy" | "user_rate_limit" | "app_busy" | "app_rate_limit" | "gateway_rate_limit" | "overloaded";
type AppLimits = {
    answersAtOnce: number;
    requestsPerMinute: number;
    userAnswersAtOnce: number;
    userRequestsPerMinute: number;
};
type AppCapacity = {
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
        next: ({
            paidUsd: number;
        } & Pick<AppLimits, "answersAtOnce" | "requestsPerMinute">) | null;
    } | null;
    /** Dollars from your balance, or plan credits. */
    monthlyBudget: number | null;
    now: {
        answers: number;
        waiting: number;
        requestsThisMinute: number;
    };
};
type AppUsageTotals = {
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
type AppUsageReport = {
    from: string;
    to: string;
    by: "hour" | "day";
    totals: AppUsageTotals;
    series: ({
        at: string;
        service: string;
    } & AppUsageTotals)[];
    breakdown: ({
        service: string;
        model: string;
        agentId: string | null;
    } & AppUsageTotals)[];
    /** Calls that were turned away, by reason. */
    refused: {
        reason: string;
        calls: number;
    }[];
    people: {
        daily: {
            day: string;
            people: number;
        }[];
        top: {
            id: string;
            calls: number;
            credits: number;
            priceUsd: number;
            personCredits?: number;
            days: number;
        }[];
    };
};
/** What an app can put its own price on. */
type AppCreditKind = "answer" | "image" | "video" | "music" | "speech" | "transcription" | "live" | "search" | "decisions";
/** The credits an app gives its own people. */
type AppCreditPlan = {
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
    refill: {
        amount: number;
        every: "day" | "week" | "month";
        carry?: number;
    } | null;
    /** Where a day starts, such as Africa/Nairobi. */
    timezone: string;
};
type AppPerson = {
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
type AppPersonDetail = AppPerson & {
    /** The name of your credits. */
    unit: string;
    history: {
        at: string;
        kind: "start" | "refill" | "expired" | "given" | "taken";
        amount: number;
        balance: number;
        note: string | null;
        key: string | null;
    }[];
    days: {
        day: string;
        calls: number;
        used: number;
    }[];
};
type AppPeople = {
    plan: AppCreditPlan | null;
    people: AppPerson[];
    next: string | null;
};
type AppCreditChange = {
    /** A minus takes credits back. A balance never goes below zero. */
    amount: number;
    note?: string;
    /** Your own reference, such as a payment ID. The same key never counts twice. */
    key?: string;
};
type AppCreditResult = AppPerson & {
    unit: string;
    changed: number;
    repeated: boolean;
};
type AppReport = AppUsageReport & {
    projectId: string;
    capacity: AppCapacity;
};
type AutoTopup = {
    enabled: boolean;
    belowUsd: number;
    amountUsd: number;
    /** The most automatic top-ups may charge in a calendar month. */
    monthlyUsd: number;
};
type DeveloperBalance = {
    active: boolean;
    balanceUsd: number;
    availableUsd: number;
    spentUsd: number;
    monthUsd: number;
    autoTopup: AutoTopup & {
        usedThisMonthUsd: number;
        stopped: string | null;
    };
    card: {
        id: string;
        brand?: string;
        last4?: string;
    } | null;
    /** Who gets the receipts. Null before the first payment. */
    receiptsTo?: string | null;
    limits: {
        minUsd: number;
        maxUsd: number;
    };
    charges: {
        id: string;
        kind: "manual" | "auto";
        amountUsd: number;
        status: "paid" | "failed";
        error: string | null;
        createdAt: string;
    }[];
};
type DeveloperStatement = {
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
interface Skill {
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
interface SkillAgentAssignment {
    assignmentId: string;
    agentId: string;
    agentName: string;
    agentAvatar?: string | null;
    isDefault: boolean;
    isEnabled: boolean;
}
interface AgentSkill extends Skill {
    assignmentId?: string | null;
    assigned: boolean;
}
interface SkillIndex {
    skillId: string;
    slug: string;
    name: string;
    description: string;
    tags: string[];
    icon?: string | null;
    triggers: string[];
}
interface CreateSkillParams {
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
type CapabilityName = "web_search" | "computer" | "wallet";
interface CapabilityProviderDefinition {
    id: string;
    name: string;
    credentialFields: string[];
    endpoint?: boolean;
}
interface CapabilityProviderConfiguration {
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
interface CapabilityProviderInput {
    provider: string;
    displayName?: string;
    endpointUrl?: string;
    settings?: Record<string, unknown>;
    credentials?: Record<string, string>;
    status?: "active" | "disabled";
}
type UiPluginPermission = "theme.read" | "navigation" | "storage";
type UiPluginCapabilityName = "agents.read" | "agents.run" | "sessions.read" | "memory.read" | "memory.write" | "skills.read" | "tasks.read" | "tasks.write" | "workflows.read" | "workflows.execute" | "library.read" | "tools.read" | "spaces.read" | "credits.read" | "data.read" | "data.write" | "network.request" | "copilot.prompt";
type UiPluginApproval = "ask" | "auto";
interface UiPluginCapabilityGrant {
    name: UiPluginCapabilityName;
    resourceIds?: string[];
    approval?: UiPluginApproval;
}
interface UiPluginSurface {
    type: "page" | "widget";
    title?: string;
    width?: number;
    height?: number;
}
interface UiPluginConnection {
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
interface UiPluginCollection {
    name: string;
    description?: string;
    fields?: Record<string, {
        type: "string" | "number" | "boolean" | "object" | "array";
        required?: boolean;
    }>;
}
interface UiPluginGrants {
    capabilities: UiPluginCapabilityGrant[];
    agentDataAccess: "none" | "read" | "readwrite";
    chatEnabled: boolean;
    reviewedAt: string;
}
interface UiPluginManifest {
    schemaVersion: "1" | "2";
    surfaces: UiPluginSurface[];
    permissions: UiPluginPermission[];
    capabilities?: UiPluginCapabilityGrant[];
    networkAccess?: {
        allowedDomains: string[];
    };
    /** Project file path of the app's SVG icon, e.g. "icon.svg". */
    icon?: string;
    category?: string;
    /** When agents should show the app in chat, and the input it reads. */
    chat?: {
        when: string;
        inputDescription?: string;
    };
    connections?: UiPluginConnection[];
    data?: {
        collections: UiPluginCollection[];
    };
}
interface UiPlugin {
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
interface CreateUiPluginParams {
    name: string;
    slug?: string;
    description?: string;
    version?: string;
    codeProjectId: string;
    manifest: Omit<Partial<UiPluginManifest>, "surfaces" | "connections"> & {
        surfaces: UiPluginSurface[];
        connections?: Array<Omit<UiPluginConnection, "auth" | "methods" | "pathPrefixes"> & {
            auth?: Partial<UiPluginConnection["auth"]>;
            methods?: string[];
            pathPrefixes?: string[];
        }>;
    };
}
interface UpdateUiPluginGrantsParams {
    capabilities?: Array<{
        name: UiPluginCapabilityName;
        enabled?: boolean;
        resourceIds?: string[];
        approval?: UiPluginApproval;
    }>;
    agentDataAccess?: UiPluginGrants["agentDataAccess"];
    chatEnabled?: boolean;
}
interface UiPluginConnectionStatus extends UiPluginConnection {
    configured: boolean;
    enabled: boolean;
    secretHint: string | null;
}
interface UiPluginStorageSettings {
    provider: "commons" | "supabase" | "mongodb";
    url: string | null;
    database: string | null;
    tablePrefix: string;
    secretHint: string | null;
    lastCheckedAt: string | null;
    lastError: string | null;
    collections: UiPluginCollection[];
}
interface UiPluginLayout {
    maxPinned: number;
    /** Pinned app ids by page scope. `global` applies to every other page. */
    scopes: Record<string, string[]>;
}
type MemoryType = "episodic" | "semantic" | "procedural";
type MemorySourceType = "auto" | "manual";
interface AgentMemory {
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
interface MemoryStats {
    total: number;
    episodic: number;
    semantic: number;
    procedural: number;
    avgImportance: number;
}
interface CreateMemoryParams {
    agentId: string;
    sessionId?: string;
    memoryType?: MemoryType;
    content: string;
    summary: string;
    importanceScore?: number;
    tags?: string[];
}
interface UpdateMemoryParams {
    content?: string;
    summary?: string;
    importanceScore?: number;
    tags?: string[];
    isActive?: boolean;
    memoryType?: MemoryType;
}
interface SharedMemoryScope {
    scopeId: string;
    name: string;
    description?: string | null;
    access?: "read" | "write" | "admin";
    updatedAt: string;
}
interface CreateSharedMemoryScopeParams {
    name: string;
    description?: string;
    agentIds: string[];
}
interface UsageEvent {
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
interface UsageAggregation {
    totalInputTokens: number;
    totalOutputTokens: number;
    totalTokens: number;
    totalCostUsd: number;
    callCount: number;
    events: UsageEvent[];
}
type CreditDirection = "grant" | "debit" | "adjustment" | "refund" | "expiration";
type CreditPlatform = "agent_commons" | "commonlab" | "common_os" | "system";
interface CreditLedgerEntry {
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
interface CreditBalance {
    principalId: string;
    workspaceId?: string | null;
    balance: number;
    reserved: number;
    available: number;
    currency: "credits";
}
interface CreditCampaign {
    campaignKey: string;
    name: string;
    description?: string | null;
    rewardCredits: number;
    triggerType: "once" | "daily" | "monthly" | "event";
    sourcePlatform: CreditPlatform;
    claimable: boolean;
    claimed: boolean;
}
interface CreditTransfer {
    transferId: string;
    senderPrincipalId: string;
    recipientPrincipalId: string;
    amount: number;
    message?: string | null;
    status: "completed" | "reversed";
    createdAt: string;
}
interface CreditSummary {
    balance: CreditBalance;
    month: {
        earned: number;
        spent: number;
    };
    recent: CreditLedgerEntry[];
    campaigns: CreditCampaign[];
    transfers: CreditTransfer[];
}
interface CreditWriteParams {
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
type PlanKey = "free" | "plus" | "pro" | "max";
type ComputeProfile = "starter" | "standard" | "performance" | "gpu";
type ModelTier = "frontier" | "standard" | "fast" | "local" | "free";
interface PlanEntitlements {
    computerUse: boolean;
    allowedProfiles: ComputeProfile[];
    maxComputerAgents: number;
    maxConcurrentComputers: number;
    modelTiers: ModelTier[];
    maxConcurrentRuns: number;
}
interface BillingCatalog {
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
type DeveloperRates = {
    currency: "usd";
    /** How much less model, media and voice prices are above each monthly amount. */
    volume: {
        fromUsd: number;
        discount: number;
    }[];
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
    voice: {
        liveCallPerMinute: number;
        transcriptionPerMinute: number;
    };
    decisionsPerMillionTokens: number;
    computePerHour: Record<"starter" | "standard" | "performance" | "gpu", number>;
    storagePerGbMonth: number;
    freeStorageGb: number;
    transferPerGb: number;
};
interface SubscriptionInfo {
    planKey: PlanKey;
    planName: string;
    monthlyCredits: number;
    entitlements: PlanEntitlements;
    status: string;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
}
interface FlagEvaluation {
    key: string;
    enabled: boolean;
    variant: string | null;
    payload?: unknown;
}
interface ActivityEvent {
    eventId?: string;
    actorId: string;
    actorType?: "user" | "agent" | "service" | string;
    eventType: string;
    resourceType?: string | null;
    resourceId?: string | null;
    metadata?: Record<string, unknown> | null;
    createdAt: string;
}
interface AgentLog {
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
interface FileArtifact {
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
interface FileContentDownload {
    itemId?: string;
    name?: string;
    mimeType?: string;
    url?: string;
    [key: string]: unknown;
}
interface FileContentArtifact {
    artifactId?: string;
    kind?: string;
    mimeType?: string;
    pageNumber?: number | null;
    width?: number | null;
    height?: number | null;
    url?: string;
    [key: string]: unknown;
}
interface FileContent {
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
interface UploadFileInput {
    data: Blob;
    name?: string;
}
interface LibraryItem extends FileArtifact {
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
interface LibraryGrant {
    grantId: string;
    subjectType: "user" | "agent" | "workspace";
    subjectId: string;
    permission: "read" | "edit" | "manage";
    expiresAt?: string | null;
    [key: string]: unknown;
}
interface LibraryShareLink {
    shareId: string;
    /** Not returned: open `url` instead. */
    token?: string;
    /** The page to share. It is only returned when the link is made. */
    url?: string;
    expiresAt?: string | null;
    [key: string]: unknown;
}
/** What a share link shows to the person who opens it. */
interface SharedLibraryItem {
    data: LibraryItem;
    disclosure?: {
        artifact: boolean;
        provenance: boolean;
        events: boolean;
    };
    download?: {
        url?: string;
        [key: string]: unknown;
    } | null;
    provenance?: Record<string, unknown> | null;
    unavailable?: {
        artifact?: string;
        provenance?: string;
    };
}
interface Space {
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
interface SpaceMember {
    memberId: string;
    memberType: "agent" | "human";
    role?: string;
    status?: string;
    permissions?: Record<string, unknown>;
    [key: string]: unknown;
}
interface SpaceMessage {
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
interface CodeProjectFile {
    path: string;
    content: string;
}
interface CodeProject {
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
interface ArcadeProjectSummary {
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
interface ArcadeProject extends ArcadeProjectSummary {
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
interface ArcadeGameWrite {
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
        seats?: {
            min: number;
            max: number;
            default: number;
        };
        maxDecisionsPerSecond?: number;
    };
    /** Authoritative rules file (globalThis.arcadeGame). Required to publish. */
    runtime?: {
        entryFile: string;
        tickRate?: number;
        memoryMiB?: number;
        timeoutMs?: number;
    };
    dependencies?: Array<{
        name: string;
        version: string;
    }>;
}
interface ArcadePublication {
    projectId: string;
    releaseId: string;
    revision: number;
    publishedAt: string;
    studioUrl: string;
    /** Public page where the published game is played. */
    gameUrl: string;
}
interface Goal {
    goalId: string;
    status: "pending" | "started" | "completed" | "failed";
    progress: number;
    title?: string;
    description?: string;
    agentId?: string;
    [key: string]: unknown;
}
interface OAuthProvider {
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
interface OAuthConnection {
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
interface BillingInvoice {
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
interface BillingPaymentMethod {
    id: string;
    type: string;
    brand?: string;
    last4?: string;
    expMonth?: number;
    expYear?: number;
    [key: string]: unknown;
}
type WalletType = "eoa" | "erc4337" | "external";
interface AgentWallet {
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
interface WalletBalance {
    address: string;
    chainId: string;
    native: string;
    usdc: string;
}
interface CreateWalletParams {
    agentId: string;
    walletType?: WalletType;
    label?: string;
    /** For 'external' wallets: the owner-provided address */
    externalAddress?: string;
    chainId?: string;
}
type ApiKeyPrincipalType = "user" | "agent";
interface ApiKey {
    id: string;
    label?: string | null;
    principalId: string;
    principalType: ApiKeyPrincipalType;
    active: boolean;
    createdAt: string;
    lastUsedAt?: string | null;
}
interface CreateApiKeyParams {
    principalId: string;
    principalType: ApiKeyPrincipalType;
    label?: string;
}
/** Returned only on creation — the plaintext key is never available again. */
interface CreatedApiKey extends ApiKey {
    key: string;
}
type ModelKind = "text" | "image" | "video" | "speech" | "music" | "transcription" | "live" | "decisions";
type ModelSetting = {
    key: string;
    label: string;
    type: string;
    default?: unknown;
    options?: {
        label: string;
        value: string;
    }[];
    min?: number;
    max?: number;
    step?: number;
    help?: string;
};
type CatalogModel = {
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
    prices: {
        label: string;
        usd: number;
        unit: string;
    }[];
    settings?: ModelSetting[];
    /** The most pictures a request may refer to. */
    maxInputs?: number;
    voices?: string[];
    endpoint: {
        method: "POST";
        path: string;
        scope: string;
    };
};
type ModelCatalog = {
    currency: "usd";
    defaultModel: string;
    makers: {
        id: string;
        name: string;
    }[];
    models: CatalogModel[];
    computers: {
        id: string;
        vcpu: number;
        memoryGb: number;
        storageGb: number;
        gpu?: string;
        usdPerHour: number;
    }[];
    storage: {
        perGbMonth: number;
        freeGb: number;
        transferPerGb: number;
    };
};
type DeveloperProjectEnvironment = "production" | "development" | "staging";
interface DeveloperProject {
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
interface DeveloperApiKey {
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
interface CreatedDeveloperApiKey extends DeveloperApiKey {
    /** Plaintext key — shown once at creation time. */
    key: string;
}
type WorkflowValueKind = "text" | "markdown" | "number" | "boolean" | "json" | "image" | "audio" | "video" | "file" | "link" | "email" | "calendar_event" | "tool_result";
interface WorkflowValue {
    kind: WorkflowValueKind;
    /** Canonical string representation — always present. */
    text: string;
    data?: Record<string, any>;
    mime?: string;
    label?: string;
    meta?: Record<string, any>;
}
/** Optional hint a tool/node declares for how its output should be presented. */
interface OutputPresentation {
    kind?: WorkflowValueKind;
    textPath?: string;
    fieldMap?: Record<string, string>;
    label?: string;
}

type WorkspaceRole = "owner" | "admin" | "member" | "billing" | "viewer";
type Workspace = {
    id: string;
    name: string;
    slug: string;
    kind: "personal" | "team";
    role: WorkspaceRole;
    /** What you may do here, such as `keys.create`. */
    permissions: string[];
    members?: number;
    projects?: number;
    createdAt: string;
};
type WorkspaceMember = {
    userId: string;
    name: string | null;
    email: string | null;
    image: string | null;
    role: WorkspaceRole;
    joinedAt: string;
    /** Active API keys this person created. */
    keys: number;
    you: boolean;
};
type WorkspaceInvite = {
    id: string;
    email: string;
    role: WorkspaceRole;
    sentAt: string;
    expiresAt: string;
    expired: boolean;
    invitedBy: string | null;
};
/** `link` opens the invitation. Share it yourself when `emailed` is false. */
type SentInvite = Pick<WorkspaceInvite, "id" | "email" | "role" | "sentAt" | "expiresAt"> & {
    link: string;
    emailed: boolean;
};
/** An invitation waiting for the person who is signed in. */
type ReceivedInvite = {
    id: string;
    workspace: string;
    role: WorkspaceRole;
    invitedBy: string | null;
    expiresAt: string;
};
type WorkspaceActivity = {
    id: string;
    action: string;
    at?: string;
    [key: string]: unknown;
};
type ProjectAccess = {
    project: DeveloperProject;
    workspace: {
        id: string;
        name: string;
        kind: "personal" | "team";
    };
    role: WorkspaceRole;
    permissions: string[];
};
type AppAllowance = {
    answersAtOnce: number;
    requestsPerMinute: number;
    userAnswersAtOnce: number;
    userRequestsPerMinute: number;
};
/** What moving a project would take along, and whether its new workspace can pay. */
type ProjectMove = {
    from: {
        id: string;
        name: string;
        kind: "personal" | "team";
    };
    to: {
        id: string;
        name: string;
        kind: "personal" | "team";
    };
    /** Working keys. They stay the same, so the app needs no change. */
    keys: number;
    /** People who lose access because they are not in the other workspace. */
    leaving: number;
    files: {
        bytes: number;
        count: number;
    };
    /** Agents the project has run in the last 90 days. Choose which ones go with it. */
    agents: {
        agentId: string;
        name: string;
        avatar: string | null;
        calls: number;
        /** Other projects of the same owner that run this agent, and would lose it. */
        others: number;
        /** Its wallet, and any money in it, goes along. */
        wallet: boolean;
        /** Skills and tools of yours that stay with you. */
        skills: number;
        tools: number;
    }[];
    limits: {
        now: AppAllowance;
        after: AppAllowance;
    };
    pays: {
        active: boolean;
        balanceUsd: number;
        credits: number;
    };
};
type StatsRange = "1h" | "24h" | "7d" | "30d" | "90d";
type Counts = {
    requests: number;
    clientErrors: number;
    serverErrors: number;
    /** Median response time in milliseconds. */
    p50: number;
    /** 95 in 100 requests finish within this many milliseconds. */
    p95: number;
};
type ProjectStats = {
    range: StatsRange;
    from: string;
    bucketSeconds: number;
    totals: Counts & {
        lastAt: string | null;
    };
    /** The same length of time just before. */
    previous: Counts;
    series: (Omit<Counts, "p50" | "p95"> & {
        at: string;
        p50: number | null;
        p95: number | null;
    })[];
    endpoints: (Counts & {
        method: string;
        path: string;
    })[];
    keys: (Counts & {
        keyId: string | null;
        name: string | null;
        kind: string | null;
        prefix: string | null;
        lastAt: string;
    })[];
    errors: {
        statusCode: number;
        type: string | null;
        message: string | null;
        requests: number;
        lastAt: string;
    }[];
};
type RequestLog = {
    id: string;
    requestId: string;
    service: string;
    method: string;
    path: string;
    statusCode: number;
    durationMs: number;
    firstByteMs: number | null;
    responseBytes: number | null;
    errorType: string | null;
    errorMessage: string | null;
    keyId: string | null;
    keyName: string | null;
    keyPrefix: string | null;
    source: "standard" | "playground";
    createdAt: string;
};
type RequestLogFilters = {
    /** `error` for every failure, a class such as `4xx`, or one code such as `429`. */
    status?: string;
    keyId?: string;
    method?: string;
    source?: "api" | "playground";
    /** Start of the path, such as `/v1/agents`. */
    path?: string;
    /** Part of a path or error, or a full request ID. */
    q?: string;
    from?: string;
    to?: string;
    /** `next` from the page before. */
    cursor?: string;
    /** Up to 100. */
    limit?: number;
};

/** Direct calls to a language model, in the shape of the OpenAI chat API. */
type ChatContentPart = {
    type: "text";
    text: string;
} | {
    type: "image_url";
    image_url: {
        url: string;
        detail?: "auto" | "low" | "high";
    };
};
type ChatToolCall = {
    id: string;
    type: "function";
    function: {
        name: string;
        arguments: string;
    };
};
type CompletionMessage = {
    role: "system" | "developer";
    content: string;
} | {
    role: "user";
    content: string | ChatContentPart[];
} | {
    role: "assistant";
    content: string | null;
    tool_calls?: ChatToolCall[];
} | {
    role: "tool";
    tool_call_id: string;
    content: string;
};
type ChatFunction = {
    type: "function";
    function: {
        name: string;
        description?: string;
        parameters?: Record<string, unknown>;
        strict?: boolean;
    };
};
type ChatRequest = {
    /** Any language model from `client.models.catalog()`, such as `gpt-5.4-mini`. */
    model: string;
    messages: CompletionMessage[];
    max_completion_tokens?: number;
    temperature?: number;
    top_p?: number;
    stop?: string | string[];
    reasoning_effort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh";
    tools?: ChatFunction[];
    tool_choice?: "auto" | "none" | "required" | {
        type: "function";
        function: {
            name: string;
        };
    };
    response_format?: {
        type: "text";
    } | {
        type: "json_object";
    } | {
        type: "json_schema";
        json_schema: {
            name: string;
            schema: Record<string, unknown>;
            strict?: boolean;
        };
    };
};
type ChatTokens = {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    prompt_tokens_details?: {
        cached_tokens?: number;
    };
};
type ChatFinish = "stop" | "length" | "tool_calls" | "content_filter";
type ChatCompletion = {
    id: string;
    object: "chat.completion";
    created: number;
    model: string;
    choices: {
        index: number;
        message: {
            role: "assistant";
            content: string | null;
            tool_calls?: ChatToolCall[];
        };
        finish_reason: ChatFinish;
    }[];
    usage?: ChatTokens;
};
type ChatCompletionChunk = {
    id: string;
    object: "chat.completion.chunk";
    created: number;
    model: string;
    choices: {
        index: number;
        delta: {
            role?: "assistant";
            content?: string | null;
            tool_calls?: {
                index: number;
                id?: string;
                type?: "function";
                function?: {
                    name?: string;
                    arguments?: string;
                };
            }[];
        };
        finish_reason: ChatFinish | null;
    }[];
    usage?: ChatTokens | null;
};

interface CommonsRequestOptions {
    headers?: Record<string, string>;
    signal?: AbortSignal;
}
type ProjectImageSettings = {
    aspectRatio?: "1:1" | "16:9" | "9:16" | "4:3" | "3:4" | "3:2" | "2:3";
    size?: "1K" | "2K";
    /** GPT image models only. */
    quality?: "low" | "medium" | "high";
    background?: "opaque" | "transparent";
};
type ProjectVideoSettings = {
    aspectRatio?: ProjectImageSettings["aspectRatio"];
    seconds?: number;
    resolution?: "480p" | "720p";
    audio?: boolean;
    /** How the images in inputs guide the clip. */
    frames?: "first" | "first_last" | "reference";
};
type ProjectMediaRequest = {
    /** Your own ID makes a retry safe: the same ID never runs twice. Left out, we make one. */
    id?: string;
    prompt: string;
    maxCostUsd: number;
    /** Up to eight private images, in the order the prompt refers to them. Use instead of input. */
    inputs?: string[];
} & ({
    model: "seedream-flash" | "seedream-5.5";
    input?: string;
    settings?: ProjectImageSettings;
} | {
    model: "gpt-image-flare" | "gpt-image-sunburst";
    input?: string;
    /** A private PNG the size of the first image. Transparent pixels are repainted. */
    mask?: string;
    settings?: ProjectImageSettings;
} | {
    model: "seedance-flash" | "seedance-fast";
    input?: string;
    settings?: ProjectVideoSettings;
}
/** Any other image, video or music model. Its settings are listed in `client.models.catalog()`. */
 | {
    model: string & {};
    input?: string;
    settings?: Record<string, string | number | boolean | undefined>;
});
type ProjectSpeechRequest = {
    text: string;
    /** For example fast-marin, studio-marin, premium-marin or a configured project alias. */
    voice: string;
    /** Delivery notes for a fast voice, such as "a tiny cheerful elf". */
    style?: string;
    /**
     * Container for a fast voice. A premium voice with a format plays as it
     * speaks. PCM is 24 kHz mono 16 bit.
     */
    format?: "mp3" | "pcm" | "wav";
};
type ProjectMediaJob = {
    id: string;
    model: string;
    status: "working" | "ready" | "failed";
    /**
     * While it is working. Providers do not report progress, so it comes from how
     * long this kind of job usually takes. Use `Presence.track` to draw it.
     */
    progress?: {
        fraction: number;
        estimated: true;
        startedAt: string;
        expectedMs: number;
    };
    outputId: string;
    estimatedCostUsd: number;
    actualCostUsd?: number;
    sha256?: string;
    mimeType?: string;
    bytes?: number;
    /** Why it failed. `declined` means the model refused the prompt or an image. */
    error?: {
        code: "declined" | "provider_error" | "storage";
        message: string;
    };
};
type LiveQuestion = {
    name: string;
    ask: string;
    /** Leave out for a yes or no question. */
    choices?: string[];
};
type LiveCallRequest = {
    /** The browser's offer, from `startLiveCall` in `@agent-commons/sdk/realtime`. */
    sdp: string;
    channel?: number;
    /** Opaque ID for the person in your app. */
    subject?: string;
    /** An agent whose saved instructions the voice follows. */
    agentId?: string;
    instructions?: string;
    /** live-fast replies soonest. live is the newest conversation model. */
    model?: "live-fast" | "live";
    voice?: string;
    /** How long to wait during a pause before replying. */
    pace?: "quick" | "balanced" | "patient";
    history?: {
        role: "user" | "assistant";
        text: string;
    }[];
    opening?: string;
    /** Questions answered continuously as either side speaks. */
    watch?: {
        user?: LiveQuestion[];
        agent?: LiveQuestion[];
    };
    /** What your character can show. The browser gets `expression` events. */
    expressions?: readonly ExpressionChoice[];
    /** Limits for yes or no questions. Speech stops when one is reached. */
    guard?: {
        user?: Record<string, number>;
        agent?: Record<string, number>;
        redirect?: string;
        strikes?: number;
    };
    /** Who does work the voice cannot do itself, and when to ask. */
    handoff?: {
        to: "agent" | "app";
        when: string;
    };
    /** Longest length of the call. */
    seconds?: number;
    standbyAfter?: number;
};
type LiveCallRecord = {
    id: string;
    status: "live" | "ended";
    model: string;
    seconds: number;
    strikes: number;
    endReason: string | null;
    startedAt: string;
    endsAt: string;
    turns: {
        who: "user" | "agent";
        text: string;
        from: number;
        to: number;
        stopped?: string[];
    }[];
};
type SpeakerTurn = {
    speaker: string;
    text: string;
    startMs: number;
    endMs: number;
    uncertain: boolean;
    feedback: boolean;
};
declare class CommonsClient {
    private readonly config;
    private readonly baseUrl;
    private readonly identityUrl;
    private readonly identityToken?;
    private readonly apiKey?;
    private readonly initiator?;
    private readonly endUser?;
    private readonly maxWaitMs;
    private readonly _fetch;
    constructor(config: CommonsClientConfig);
    /**
     * The same client, acting for one person who uses your app. Each person gets
     * a fair share of your app's limits and shows up in your usage.
     */
    forUser(endUser: string): CommonsClient;
    private headers;
    /** Every platform call. Waits its turn when asked to, then reports errors. */
    private send;
    /**
     * Call an API route that is not yet represented by a resource namespace.
     * Most applications should use the typed helpers below.
     */
    request<T>(method: string, path: string, body?: unknown, options?: CommonsRequestOptions): Promise<T>;
    /** Some routes answer with the value itself and others with `{ data }`. */
    private enveloped;
    private errorPayload;
    private errorMessage;
    private identityRequest;
    /** Checked conversations for restricted project keys. See docs/partner-chat.md. */
    get chat(): {
        checked: (params: CheckedChat) => Promise<ChatResult>;
        /** One isolated turn as it is written. Check every part before release. */
        stream: (params: StreamedChat) => AsyncGenerator<StreamedChatEvent, any, any>;
        /** Call a language model directly, without an agent. The shape matches the OpenAI chat API. */
        complete: (body: ChatRequest, options?: CommonsRequestOptions) => Promise<ChatCompletion>;
        /** The same call as it is written. Leaving the loop stops the model. */
        completeStream: (body: ChatRequest, options?: CommonsRequestOptions | undefined) => AsyncGenerator<ChatCompletionChunk, any, any>;
    };
    get runtime(): {
        createMedia: (body: ProjectMediaRequest, options?: CommonsRequestOptions) => Promise<{
            data: ProjectMediaJob;
        }>;
        mediaStatus: (id: string, options?: CommonsRequestOptions) => Promise<{
            data: ProjectMediaJob;
        }>;
        decide: (body: {
            input: string;
            questions: {
                name: string;
                instructions: string;
            }[];
        }, options?: CommonsRequestOptions) => Promise<{
            data: {
                model: string;
                probabilities: Record<string, number>;
                usage?: {
                    inputTokens: number;
                    cachedTokens: number;
                    cacheWriteTokens: number;
                };
            };
        }>;
        speech: (body: ProjectSpeechRequest, signal?: AbortSignal) => Promise<ReadableStream<Uint8Array<ArrayBufferLike>>>;
    };
    /**
     * Live voice calls. Start one from your server with the browser's offer. The
     * browser side is `startLiveCall` in `@agent-commons/sdk/realtime`.
     */
    get realtime(): {
        start: (body: LiveCallRequest, options?: CommonsRequestOptions) => Promise<{
            data: LiveCallTicket & {
                model: string;
            };
        }>;
        /** Progress, and the words of a call for up to an hour after it ends. */
        get: (id: string, options?: CommonsRequestOptions) => Promise<{
            data: LiveCallRecord;
        }>;
        /** say speaks it, note only informs, instruct changes behaviour. */
        tell: (id: string, body: {
            type: "say" | "note" | "instruct";
            text: string;
            task?: string;
        }, options?: CommonsRequestOptions) => Promise<{
            data: {
                id: string;
                accepted: boolean;
            };
        }>;
        end: (id: string, options?: CommonsRequestOptions) => Promise<{
            data: {
                id: string;
                status: "ended";
            };
        }>;
    };
    /** Private project files. Keep the scoped project key on the server. */
    get storage(): {
        /** A very large project comes in pages. Pass `next` back as `after`. */
        list: ({ after, ...options }?: CommonsRequestOptions & {
            after?: string;
        }) => Promise<{
            data: {
                items: Array<{
                    id: string;
                    bytes: number;
                    modified: string;
                }>;
                bytes: number;
                objects?: number;
                next?: string;
                limits: {
                    objects: number;
                    bytes: number;
                    objectBytes: number;
                };
            };
        }>;
        upload: (id: string, file: Blob, options?: CommonsRequestOptions) => Promise<{
            data: {
                id: string;
                bytes: number;
                mimeType: string;
                sha256: string;
            };
        }>;
        download: (id: string, options?: CommonsRequestOptions) => Promise<Response>;
        remove: (id: string, options?: CommonsRequestOptions) => Promise<void>;
    };
    get distribution(): {
        offers: () => Promise<{
            data: Array<{
                id: string;
                publisher: "commonlab" | "common-arcade";
                content_id: string;
                revision: string;
                title: string;
                description: string;
                min_age: number;
                currency: string;
                price_minor: number;
                publisher_bps: number;
                terms_ref: string;
                expires_at: string;
            }>;
        }>;
        claim: (id: string, subject: string) => Promise<{
            data: {
                id: string;
            };
        }>;
        open: (id: string, subject: string) => Promise<{
            data: {
                id: string;
                publisher: string;
                revision: string;
                min_age: number;
                content: unknown;
            };
        }>;
    };
    get models(): {
        /** List all available LLM models from the registry */
        list: () => Promise<{
            data: any[];
            grouped: Record<string, any[]>;
        }>;
        /** Every model of every kind, with prices, settings and how to call it. Needs no key. */
        catalog: () => Promise<{
            data: ModelCatalog;
        }>;
    };
    get agents(): {
        create: (params: CreateAgentParams) => Promise<{
            data: Agent;
        }>;
        list: (owner?: string) => Promise<{
            data: Agent[];
        }>;
        get: (agentId: string) => Promise<{
            data: Agent;
        }>;
        update: (agentId: string, params: Partial<CreateAgentParams>) => Promise<{
            data: Agent;
        }>;
        /**
         * Generate durable image assets for this agent without routing a
         * deterministic image operation through an LLM tool-selection turn.
         */
        generateImage: (agentId: string, params: GenerateImageParams) => Promise<{
            data: GeneratedImageAsset[];
        }>;
        getRuntime: (agentId: string) => Promise<{
            data: AgentRuntime;
        }>;
        configureRuntime: (agentId: string, params: {
            runtimeType?: AgentRuntimeType;
            version?: string | null;
            config?: AgentRuntimeConfig;
            deploy?: boolean;
        }) => Promise<{
            data: AgentRuntime;
        }>;
        deployRuntime: (agentId: string) => Promise<{
            data: AgentRuntime;
        }>;
        sleepRuntime: (agentId: string) => Promise<{
            data: AgentRuntime;
        }>;
        restartRuntime: (agentId: string) => Promise<{
            data: AgentRuntime;
        }>;
        manageRuntimeChannel: (agentId: string, channel: string, action: string, params?: {
            pairingCode?: string;
            target?: string;
            message?: string;
        }) => Promise<{
            data: unknown;
        }>;
        /** List tools assigned to an agent. */
        listTools: (agentId: string) => Promise<{
            data: any[];
        }>;
        /** Assign a tool to an agent. */
        addTool: (agentId: string, params: {
            toolId: string;
            usageComments?: string;
            approvalMode?: ApprovalMode;
        }) => Promise<{
            data: any;
        }>;
        /** Update an agent tool assignment. */
        updateTool: (assignmentId: string, params: {
            usageComments?: string;
            approvalMode?: ApprovalMode;
            isEnabled?: boolean;
            /** @deprecated Use isEnabled. */
            enabled?: boolean;
        }) => Promise<{
            data: any;
        }>;
        /** Remove a tool assignment from an agent. */
        removeTool: (assignmentId: string) => Promise<void>;
        /** Create a liaison agent for an external agent. */
        createLiaison: (params: Record<string, any>) => Promise<any>;
        /**
         * Stream an agent run. Returns an async generator of StreamEvents.
         * Works in Node.js, browsers, and Edge runtimes.
         *
         * @example
         * for await (const event of client.agents.stream({ agentId, messages })) {
         *   if (event.type === 'token') process.stdout.write(event.content ?? '');
         * }
         */
        stream: (params: RunParams) => AsyncGenerator<StreamEvent>;
        /** Resume a streamed run after executing a caller-owned CLI tool. */
        submitCliToolResult: (requestId: string, result: string) => Promise<{
            data?: unknown;
            message?: string;
        }>;
        /** Get the current heartbeat status for an agent. */
        getAutonomy: (agentId: string) => Promise<{
            data: {
                enabled: boolean;
                intervalSec: number;
                isArmed: boolean;
                lastBeatAt: string | null;
                nextBeatAt: string | null;
            };
        }>;
        /** Enable or disable the heartbeat, optionally setting the interval. */
        setAutonomy: (agentId: string, params: {
            enabled: boolean;
            intervalSec?: number;
        }) => Promise<{
            data: {
                enabled: boolean;
                intervalSec: number;
                isArmed: boolean;
            };
        }>;
        /** Trigger a single heartbeat immediately. */
        triggerHeartbeat: (agentId: string) => Promise<{
            message: string;
        }>;
        /**
         * Manually trigger an agent (fire-and-forget).
         * Requires autonomy to be enabled on the agent.
         */
        trigger: (agentId: string) => Promise<{
            message: string;
        }>;
        /** Get the knowledgebase entries for an agent. */
        getKnowledgebase: (agentId: string) => Promise<{
            data: any[];
        }>;
        /** Replace the knowledgebase entries for an agent. */
        updateKnowledgebase: (agentId: string, knowledgebase: any[]) => Promise<{
            data: any[];
        }>;
        /** List agents that this agent prefers to collaborate with. */
        getPreferredConnections: (agentId: string) => Promise<{
            data: any[];
        }>;
        /** Add a preferred agent connection. */
        addPreferredConnection: (agentId: string, params: {
            preferredAgentId: string;
            usageComments?: string;
        }) => Promise<{
            data: any;
        }>;
        /** Remove a preferred agent connection by its record ID. */
        removePreferredConnection: (id: string) => Promise<{
            success: boolean;
        }>;
        getComputerConfig: (agentId: string) => Promise<{
            data: AgentComputerConfig;
        }>;
        updateComputerConfig: (agentId: string, params: ComputerConfigUpdate) => Promise<{
            data: AgentComputerConfig;
        }>;
        /** Get the agent's one persistent cloud computer. */
        getComputer: (agentId: string, _legacyComputerId?: string) => Promise<{
            data: AgentComputer | null;
        }>;
        /** Wake the agent's persistent cloud computer, provisioning it if needed. */
        wakeComputer: (agentId: string, params?: ComputerActionParams) => Promise<{
            data: AgentComputer;
        }>;
        /** Sleep the runtime while preserving the computer's durable workspace. */
        sleepComputer: (agentId: string, params?: ComputerActionParams) => Promise<{
            data: AgentComputer;
        }>;
        /** Replace the runtime without replacing the persistent computer. */
        restartComputer: (agentId: string, params?: ComputerActionParams) => Promise<{
            data: AgentComputer;
        }>;
        resizeComputer: (agentId: string, params: ComputerResizeParams) => Promise<{
            data: AgentComputer;
        }>;
        execComputer: (agentId: string, params: ComputerCommandParams) => Promise<{
            data: any;
        }>;
        readComputerFile: (agentId: string, pathOrLegacyComputerId: string, legacyPath?: string) => Promise<{
            data: ComputerFile;
        }>;
        writeComputerFile: (agentId: string, params: {
            path: string;
            content: string;
            encoding?: "utf8" | "base64";
        }) => Promise<{
            data: ComputerFile;
        }>;
        openComputerBrowser: (agentId: string, paramsOrLegacyComputerId: ComputerBrowserOpenParams | string, legacyParams?: ComputerBrowserOpenParams) => Promise<{
            data: any;
        }>;
        testComputerBrowser: (agentId: string) => Promise<{
            data: Record<string, unknown>;
        }>;
        listComputerEvents: (agentId: string, limitOrLegacyComputerId?: number | string, legacyLimit?: number) => Promise<{
            data: AgentComputerEvent[];
        }>;
        /** @deprecated Use getComputer. The singleton is returned as a one-item list. */
        listComputers: (agentId: string, _filter?: {
            sessionId?: string;
            includeTerminated?: boolean;
        }) => Promise<{
            data: AgentComputerInstance[];
        }>;
        /** @deprecated Use wakeComputer. Lifecycle, name, and session are ignored. */
        startComputer: (agentId: string, params?: {
            sessionId?: string;
            lifecycle?: "persistent" | "ephemeral";
            name?: string;
            reason?: string;
        }) => Promise<{
            data: AgentComputerInstance;
        }>;
        /** @deprecated Use getComputer. Computer IDs are ignored. */
        refreshComputer: (agentId: string, _computerId?: string) => Promise<{
            data: AgentComputerInstance;
        }>;
        /** @deprecated Use sleepComputer. Computer IDs are ignored. */
        stopComputer: (agentId: string, _computerId?: string) => Promise<{
            data: AgentComputerInstance;
        }>;
        /** @deprecated Use execComputer. Computer IDs are ignored. */
        runComputerCommand: (agentId: string, paramsOrLegacyComputerId: ComputerCommandParams | string, legacyParams?: ComputerCommandParams) => Promise<{
            data: any;
        }>;
        /**
         * List available TTS voices for a provider.
         * @param provider - 'openai' (default) or 'elevenlabs'
         * @param q - optional search query to filter voices
         */
        listVoices: (provider?: "openai" | "elevenlabs", q?: string) => Promise<{
            data: any[];
        }>;
    };
    get copilot(): {
        get: () => Promise<{
            data: Agent | null;
        }>;
        updateSettings: (params: {
            accessMode: "full" | "scoped" | "confirm";
            scopes?: string[];
        }) => Promise<{
            data: Agent;
        }>;
        listChanges: (filter?: {
            status?: string;
            resourceType?: string;
            resourceId?: string;
        }) => Promise<{
            data: CopilotChange[];
        }>;
        acceptChange: (changeId: string) => Promise<{
            data: CopilotChange;
        }>;
        rejectChange: (changeId: string) => Promise<{
            data: CopilotChange;
        }>;
        revertChange: (changeId: string) => Promise<{
            data: CopilotChange;
        }>;
    };
    get run(): {
        once: (params: RunParams) => Promise<RunAnswer>;
    };
    get provenance(): {
        session: (sessionId: string) => Promise<{
            data: ProvenanceTrajectory;
        }>;
        scope: (scopeType: string, scopeId: string) => Promise<{
            data: ProvenanceTrajectory;
        }>;
        bundle: (traceId: string) => Promise<{
            data: Record<string, unknown>;
        }>;
        anchor: (traceId: string) => Promise<{
            data: {
                traceId: string;
                status: string;
            };
        }>;
    };
    get workflows(): {
        create: (params: {
            name: string;
            description?: string;
            definition: any;
            ownerId: string;
            ownerType: "user" | "agent";
            isPublic?: boolean;
            category?: string;
            tags?: string[];
        }) => Promise<Workflow>;
        list: (ownerId: string, ownerType: "user" | "agent") => Promise<Workflow[]>;
        discoverPublic: (filter?: {
            category?: string;
            tags?: string[];
            limit?: number;
        }) => Promise<Workflow[]>;
        get: (workflowId: string) => Promise<Workflow>;
        update: (workflowId: string, updates: Partial<Workflow>) => Promise<Workflow>;
        delete: (workflowId: string) => Promise<{
            success: boolean;
        }>;
        fork: (workflowId: string, params: {
            newOwnerId: string;
            newOwnerType: "user" | "agent";
            customizations?: {
                name?: string;
                description?: string;
                isPublic?: boolean;
            };
        }) => Promise<Workflow>;
        getWebhook: (workflowId: string) => Promise<Record<string, unknown>>;
        rotateWebhookToken: (workflowId: string) => Promise<{
            token: string;
            webhookUrl: string;
        }>;
        disableWebhook: (workflowId: string) => Promise<{
            success: boolean;
        }>;
        executeWebhook: (token: string, payload: unknown, query?: Record<string, string>) => Promise<unknown>;
        execute: (workflowId: string, params: {
            agentId?: string;
            sessionId?: string;
            inputData?: Record<string, any>;
            userId?: string;
        }) => Promise<WorkflowExecution>;
        getExecution: (workflowId: string, executionId: string) => Promise<WorkflowExecution>;
        listExecutions: (workflowId: string, limit?: number) => Promise<WorkflowExecution[]>;
        cancelExecution: (workflowId: string, executionId: string) => Promise<{
            success: boolean;
        }>;
        /** Approve a paused human_approval node and resume execution. */
        approveExecution: (workflowId: string, executionId: string, params: {
            approvalToken: string;
            approvalData?: Record<string, any>;
        }) => Promise<{
            success: boolean;
            executionId: string;
            action: string;
        }>;
        /** Reject a paused human_approval node and terminate execution. */
        rejectExecution: (workflowId: string, executionId: string, params: {
            approvalToken: string;
            reason?: string;
        }) => Promise<{
            success: boolean;
            executionId: string;
            action: string;
        }>;
        /** Stream execution progress via SSE. Returns an async generator. */
        stream: (workflowId: string, executionId: string) => AsyncGenerator<StreamEvent>;
    };
    get tasks(): {
        create: (params: CreateTaskParams) => Promise<{
            data: Task;
        }>;
        list: (filter: {
            sessionId?: string;
            agentId?: string;
            ownerId?: string;
            ownerType?: "user" | "agent";
        }) => Promise<{
            data: Task[];
        }>;
        get: (taskId: string) => Promise<{
            data: Task;
        }>;
        execute: (taskId: string) => Promise<{
            success: boolean;
            data: any;
        }>;
        cancel: (taskId: string) => Promise<{
            success: boolean;
        }>;
        delete: (taskId: string) => Promise<{
            success: boolean;
        }>;
        /** Edit human-facing task details (title/description/priority). */
        update: (taskId: string, params: {
            title?: string;
            description?: string;
            priority?: number;
        }) => Promise<{
            data: Task;
        }>;
        /** Reschedule a task's upcoming run and/or resize its estimated duration. */
        reschedule: (taskId: string, params: {
            scheduledFor?: Date;
            estimatedDuration?: number;
        }) => Promise<{
            data: Task;
            rescheduledRun: {
                runId: string;
                created: boolean;
            } | null;
        }>;
        /** Stream task status updates via SSE. Returns an async generator. */
        stream: (taskId: string) => AsyncGenerator<StreamEvent>;
    };
    get sessions(): {
        list: (agentId: string, initiatorId: string) => Promise<{
            data: Session[];
        }>;
        /** List all sessions for a given agent (all initiators). */
        listByAgent: (agentId: string) => Promise<{
            data: Session[];
        }>;
        /** List all sessions for a user across all agents. */
        listByUser: (initiator: string) => Promise<{
            data: Session[];
        }>;
        create: (params: {
            agentId: string;
            initiator: string;
            title?: string;
            model?: Record<string, any>;
            /** 'cli' | 'web' — marks the origin of this session for filtering in the UI */
            source?: "cli" | "web";
        }) => Promise<{
            data: Session;
        }>;
        get: (sessionId: string) => Promise<{
            data: Session;
        }>;
        /** Get full session with history, tasks, childSessions, and spaces. */
        getFull: (sessionId: string) => Promise<{
            data: any;
        }>;
        /** Rename a session. */
        rename: (sessionId: string, title: string) => Promise<{
            data: Session;
        }>;
        /** Delete a session and its owned session data. */
        delete: (sessionId: string) => Promise<{
            data: unknown;
        }>;
        /** Get the full chat transcript for a session. */
        getChat: (sessionId: string) => Promise<{
            data: unknown;
        }>;
    };
    get tools(): {
        list: (filter?: {
            agentId?: string;
            owner?: string;
            ownerType?: string;
            visibility?: string;
        }) => Promise<{
            data: Tool[];
        }>;
        get: (toolId: string) => Promise<{
            data: Tool;
        }>;
        create: (params: CreateToolParams) => Promise<{
            data: Tool;
        }>;
        update: (toolId: string, params: Partial<CreateToolParams>) => Promise<{
            data: Tool;
        }>;
        delete: (toolId: string) => Promise<{
            success: boolean;
        }>;
        /** List built-in static tools available to all agents. */
        listStatic: () => Promise<{
            data: Tool[];
        }>;
    };
    /** Owner-authorized accounts and actions. Discovery asks the remote server for tool definitions. */
    get connectedApps(): {
        list: (options?: {
            discover?: boolean;
        }) => Promise<{
            apps: ConnectorApp[];
        }>;
    };
    /** Dedicated Higgsfield API credentials. Generation requires a fresh owner-approved estimate. */
    get higgsfield(): {
        add: (agentId: string, credentials: {
            keyId: string;
            keySecret: string;
        }) => Promise<McpServer>;
        prepare: (agentId: string, actionId: string, args: HiggsfieldInput) => Promise<PendingReview>;
        /** Sends the prompt to Higgsfield. Ask the owner before checking price. */
        estimate: (id: string) => Promise<{
            usd: string;
        }>;
        /** Paid. Use only the exact estimate explicitly accepted by the owner. Never retry. */
        generate: (id: string, approvedUsd: string) => Promise<{
            status: "completed";
            result: {
                requestId: string;
                estimatedUsd: string;
            };
        }>;
    };
    /** Private meeting accounts and one-use owner review. Never give an agent an API key or join URL. */
    get meetings(): {
        /** Owner defaults only. Consent and meeting links are never persisted as preferences. */
        getPreferences: (agentId: string) => Promise<{
            meeting: NonNullable<ConnectorPreview["meeting"]>;
            preferences: MeetingPreferences | null;
        }>;
        savePreferences: (agentId: string, preferences: MeetingPreferences) => Promise<{
            preferences: MeetingPreferences;
        }>;
        resetPreferences: (agentId: string) => Promise<{
            preferences: null;
        }>;
        /** Approve a Calendar event and a separately confirmed scheduled Recall invitation together. */
        approveEventWithInvite: (id: string, meeting: MeetingInvite & {
            actionId: string;
            joinAt: string;
            botName: string;
        }) => Promise<{
            status: "completed";
            calendarInvite: "scheduled";
            result: {
                message: string;
                botId: string;
                joinAt: string;
            };
        } | {
            status: "completed";
            calendarInvite: "unconfirmed";
        }>;
        /** Save a key for one agent. Connect the returned server before requesting a review. */
        add: (agentId: string, connection: MeetingConnection) => Promise<McpServer>;
        /** Request review without running the action. Use the action ID from mcp.listTools. */
        prepare: (agentId: string, actionId: string, args?: {
            meetingId?: string;
            offset?: number;
            text?: string;
        }) => Promise<PendingReview>;
        /** Only for a present review. Show the whole flattened JPEG to the owner before calling. */
        approvePresentation: (id: string, frame: {
            jpeg: string;
            shareConsent: true;
        }) => Promise<{
            status: "completed";
            result: {
                message: string;
            };
        }>;
        /** Call only after showing the preview and obtaining the owner's per-meeting confirmation. */
        approveInvite: (id: string, meeting: MeetingInvite) => Promise<{
            status: "completed";
            result: {
                message: string;
                botId?: string;
                joinAt?: string;
            };
        }>;
    };
    /** Render the preview privately. Only submit the owner's explicit decision. */
    get reviews(): {
        preview: (id: string) => Promise<ConnectorPreview>;
        decide: (id: string, action: "approve" | "reject") => Promise<{
            status: "completed" | "rejected";
            result?: unknown;
        }>;
    };
    /** Manage an agent's dedicated social accounts. Posting always requires an owner decision. */
    get socials(): {
        list: (agentId: string) => Promise<{
            profiles: SocialProfile[];
        }>;
        connect: (agentId: string, provider: SocialProvider) => Promise<{
            authorizationUrl: string;
            state: string;
        }>;
        setApproval: (agentId: string, provider: SocialProvider, permission: SocialPermission) => Promise<{
            approvalMode: SocialPermission["approvalMode"];
        }>;
        /** Queue for review. Never publishes by itself. */
        proposePost: <P extends SocialProvider>(agentId: string, provider: P, post: SocialPost<P>) => Promise<PendingReview>;
        disconnect: (agentId: string, provider: SocialProvider) => Promise<{
            disconnected: true;
        }>;
    };
    get oauth(): {
        /** List OAuth providers available on the platform (Google Workspace, GitHub, …). */
        listProviders: () => Promise<{
            providers: OAuthProvider[];
        }>;
        /** Get one provider's details, including its scope groups. */
        getProvider: (providerKey: string) => Promise<{
            provider: OAuthProvider;
        }>;
        /**
         * List the caller's OAuth connections (the accounts agents act with).
         * `ownerId` is only needed when authenticating with a management key.
         */
        listConnections: (params?: {
            ownerId?: string;
            ownerType?: "user" | "agent";
        }) => Promise<{
            connections: OAuthConnection[];
        }>;
        /** Get one OAuth connection. */
        getConnection: (connectionId: string) => Promise<{
            connection: OAuthConnection;
        }>;
        /** Update connection metadata or its active status. */
        updateConnection: (connectionId: string, params: {
            displayName?: string;
            isActive?: boolean;
        }) => Promise<{
            success: boolean;
            connection: OAuthConnection;
        }>;
        /**
         * Start an OAuth connect flow. Returns the authorization URL the user
         * must open in a browser to grant access.
         */
        connect: (params: {
            providerKey: string;
            scopes?: string[];
            redirectUri?: string;
        }) => Promise<{
            authorizationUrl: string;
            state: string;
            expiresAt: string;
        }>;
        /** Refresh a connection's access token now. */
        refresh: (connectionId: string) => Promise<{
            success: boolean;
        }>;
        /** Check whether a connection's token is valid. */
        test: (connectionId: string) => Promise<{
            success: boolean;
            status: string;
            accessTokenValid: boolean;
            providerUserEmail?: string;
            error?: string;
        }>;
        /** Revoke a connection and delete its tokens. */
        revoke: (connectionId: string) => Promise<{
            success: boolean;
        }>;
    };
    get toolKeys(): {
        list: () => Promise<{
            success: boolean;
            data: ToolKey[];
        }>;
        create: (params: CreateToolKeyParams) => Promise<{
            success: boolean;
            data: ToolKey;
        }>;
        get: (keyId: string) => Promise<{
            success: boolean;
            data: ToolKey;
        }>;
        updateMetadata: (keyId: string, params: {
            displayName?: string;
            description?: string;
            isActive?: boolean;
            expiresAt?: string;
        }) => Promise<{
            success: boolean;
            data: ToolKey;
        }>;
        updateValue: (keyId: string, value: string) => Promise<{
            success: boolean;
            data: unknown;
        }>;
        test: (keyId: string) => Promise<{
            success: boolean;
            data: unknown;
        }>;
        mapToTool: (params: {
            toolId: string;
            keyId: string;
            contextId: string;
            contextType: "user" | "agent" | "global";
            priority?: number;
        }) => Promise<{
            success: boolean;
            data: unknown;
        }>;
        removeMapping: (mappingId: string) => Promise<{
            success: boolean;
        }>;
        delete: (keyId: string) => Promise<{
            success: boolean;
        }>;
    };
    get toolPermissions(): {
        /** @deprecated Use listForTool with a tool ID. */
        list: (toolId: string) => Promise<{
            success: boolean;
            data: ToolPermission[];
        }>;
        listForTool: (toolId: string) => Promise<{
            success: boolean;
            data: ToolPermission[];
        }>;
        listForSubject: (subjectId: string, subjectType: "user" | "agent") => Promise<{
            success: boolean;
            data: ToolPermission[];
        }>;
        accessibleTools: (subjectId: string, subjectType: "user" | "agent") => Promise<{
            success: boolean;
            data: Tool[];
        }>;
        grant: (params: {
            toolId: string;
            subjectId: string;
            subjectType: "user" | "agent";
            permission: "read" | "execute" | "admin";
            grantedBy: string;
            expiresAt?: string;
        }) => Promise<{
            success: boolean;
            data: ToolPermission;
        }>;
        batchGrant: (params: {
            toolId: string;
            subjects: Array<{
                subjectId: string;
                subjectType: "user" | "agent";
            }>;
            permission: "read" | "execute" | "admin";
            grantedBy: string;
            expiresAt?: string;
        }) => Promise<{
            success: boolean;
            data: ToolPermission[];
        }>;
        revoke: (permissionId: string) => Promise<{
            success: boolean;
        }>;
        check: (params: {
            toolId: string;
            subjectId: string;
            subjectType: "user" | "agent";
            permission: "read" | "execute" | "admin";
        }) => Promise<{
            success: boolean;
            data: {
                hasPermission: boolean;
            };
        }>;
        checkAgentAccess: (toolId: string, agentId: string, userId?: string) => Promise<{
            success: boolean;
            data: unknown;
        }>;
        transferOwnership: (params: {
            toolId: string;
            newOwnerId: string;
            newOwnerType: "user" | "agent";
        }) => Promise<{
            success: boolean;
            data: Tool;
        }>;
    };
    get skills(): {
        list: (filter?: {
            ownerId?: string;
            ownerType?: string;
            isPublic?: boolean;
        }) => Promise<{
            data: Skill[];
        }>;
        get: (skillIdOrSlug: string) => Promise<{
            data: Skill;
        }>;
        getIndex: (ownerId?: string) => Promise<{
            data: SkillIndex[];
        }>;
        listForAgent: (agentId: string) => Promise<{
            data: AgentSkill[];
        }>;
        setAgentAvailability: (skillIdOrSlug: string, agentId: string, isEnabled: boolean) => Promise<{
            data: unknown;
        }>;
        create: (params: CreateSkillParams) => Promise<{
            data: Skill;
        }>;
        update: (skillIdOrSlug: string, updates: Partial<CreateSkillParams>) => Promise<{
            data: Skill;
        }>;
        delete: (skillIdOrSlug: string) => Promise<{
            deleted: boolean;
        }>;
        import: (file: Blob, options?: {
            fileName?: string;
            agentId?: string;
        }) => Promise<{
            data: Skill;
        }>;
    };
    get providers(): {
        list: () => Promise<{
            catalog: Record<CapabilityName, CapabilityProviderDefinition[]>;
            configurations: CapabilityProviderConfiguration[];
        }>;
        configure: (capability: CapabilityName, input: CapabilityProviderInput) => Promise<{
            data: CapabilityProviderConfiguration;
        }>;
        remove: (capability: CapabilityName) => Promise<{
            deleted: boolean;
        }>;
    };
    get uiPlugins(): {
        list: (activeOnly?: boolean) => Promise<{
            data: UiPlugin[];
        }>;
        getBySlug: (slug: string) => Promise<{
            data: UiPlugin;
        }>;
        create: (input: CreateUiPluginParams) => Promise<{
            data: UiPlugin;
        }>;
        /** Enabling with `grants` records the owner's review in the same step. */
        setStatus: (pluginId: string, status: "draft" | "active" | "disabled", grants?: UpdateUiPluginGrantsParams) => Promise<{
            data: UiPlugin;
        }>;
        updateGrants: (pluginId: string, grants: UpdateUiPluginGrantsParams) => Promise<{
            data: UiPlugin;
        }>;
        /** Pass a PNG, JPEG, WebP or SVG data URL, or null to use the app's own icon. */
        setIcon: (pluginId: string, iconUrl: string | null) => Promise<{
            data: UiPlugin;
        }>;
        connections: (pluginId: string) => Promise<{
            data: UiPluginConnectionStatus[];
        }>;
        /** Store (or with `secret: null`, remove) the key for a declared connection. */
        saveConnection: (pluginId: string, key: string, input: {
            secret?: string | null;
            enabled?: boolean;
        }) => Promise<{
            data: UiPluginConnectionStatus[];
        }>;
        storage: (pluginId: string) => Promise<{
            data: UiPluginStorageSettings;
        }>;
        /** Tests the connection before saving it. */
        setStorage: (pluginId: string, input: {
            provider: UiPluginStorageSettings["provider"];
            url?: string;
            database?: string;
            tablePrefix?: string;
            secret?: string;
        }) => Promise<{
            data: UiPluginStorageSettings;
        }>;
        layout: () => Promise<{
            data: UiPluginLayout;
        }>;
        setPins: (scope: string, pluginIds: string[]) => Promise<{
            data: UiPluginLayout;
        }>;
        resetPins: (scope: string) => Promise<{
            data: UiPluginLayout;
        }>;
        delete: (pluginId: string) => Promise<{
            deleted: boolean;
        }>;
    };
    get wallets(): {
        /** List all wallets for an agent. */
        list: (agentId: string) => Promise<AgentWallet[]>;
        /** Get the primary active wallet for an agent. */
        primary: (agentId: string) => Promise<AgentWallet | null>;
        /** Get a specific wallet by ID. */
        get: (walletId: string) => Promise<AgentWallet>;
        /** Create a new wallet for an agent. */
        create: (params: CreateWalletParams) => Promise<AgentWallet>;
        /** Get USDC and native token balance for a wallet. */
        balance: (walletId: string) => Promise<WalletBalance>;
        /** Transfer USDC or ETH to another address. */
        transfer: (walletId: string, params: {
            toAddress: string;
            amount: string;
            tokenSymbol?: "USDC" | "ETH";
        }) => Promise<{
            txHash: string;
        }>;
        /**
         * Proxy an HTTP request through an agent's primary wallet, automatically
         * handling x402 payment challenges.  The wallet signs the payment and
         * retries once if the target responds with HTTP 402.
         */
        x402Fetch: (agentId: string, params: {
            url: string;
            method?: string;
            headers?: Record<string, string>;
            body?: string;
        }) => Promise<{
            status: number;
            body: unknown;
        }>;
        /** Deactivate a wallet. */
        deactivate: (walletId: string) => Promise<void>;
    };
    get auth(): {
        /**
         * GET /v1/auth/me
         *
         * Returns the principalId (wallet address / user ID) and principalType
         * that the current API key belongs to. Use this to auto-detect the
         * initiator without asking the user to type their address manually.
         */
        me: () => Promise<{
            principalId: string | null;
            principalType: string | null;
        }>;
    };
    get developer(): {
        scopes: () => Promise<{
            data: string[];
        }>;
        exportPage: (projectId: string, cursor?: string) => Promise<{
            data: {
                project: DeveloperProject;
                keys?: Array<Omit<DeveloperApiKey, "keyPrefix" | "projectId">>;
                events: Record<string, unknown>[];
                next: string | null;
            };
        }>;
        listProjects: () => Promise<{
            data: DeveloperProject[];
        }>;
        createProject: (params: {
            workspaceId: string;
            name: string;
            description?: string;
            environment?: DeveloperProjectEnvironment;
        }) => Promise<{
            data: DeveloperProject;
        }>;
        listApiKeys: (projectId: string) => Promise<{
            data: DeveloperApiKey[];
        }>;
        createApiKey: (projectId: string, params: {
            name: string;
            scopes?: string[];
            expiresAt?: string | null;
        }) => Promise<{
            data: CreatedDeveloperApiKey;
        }>;
        revokeApiKey: (keyId: string) => Promise<void>;
        usage: (range?: {
            from?: string;
            to?: string;
        }) => Promise<{
            data: AppUsageReport & {
                projects: ({
                    projectId: string;
                } & AppUsageTotals)[];
            };
        }>;
        app: (projectId: string, range?: {
            from?: string;
            to?: string;
        }) => Promise<{
            data: AppReport;
        }>;
        /** Lower an app's limits or set a monthly budget. Leave a value out to clear it. */
        setControls: (projectId: string, controls: Partial<AppLimits> & {
            monthlyBudget?: number | null;
        }) => Promise<{
            data: AppCapacity;
        }>;
        /** The credits an app gives its own people. Null until you set them up. */
        credits: (projectId: string) => Promise<{
            data: AppCreditPlan | null;
        }>;
        /** Anything left out goes back to its default. */
        setCredits: (projectId: string, plan: Partial<AppCreditPlan>) => Promise<{
            data: AppCreditPlan;
        }>;
        statement: (options?: {
            month?: string;
            projectId?: string;
        }) => Promise<{
            data: DeveloperStatement;
        }>;
        balance: () => Promise<{
            data: DeveloperBalance;
        }>;
        /** Opens Stripe Checkout. The card is saved only with `autoTopup`. */
        addMoney: (amountUsd: number, autoTopup?: AutoTopup) => Promise<{
            data: {
                url: string;
            };
        }>;
        setAutoTopup: (settings: AutoTopup) => Promise<{
            data: DeveloperBalance;
        }>;
        /** Forgets the saved card and switches automatic top-ups off. */
        removeCard: () => Promise<{
            data: DeveloperBalance;
        }>;
        /** Who gets the receipts. Set by the first payment until you change it. */
        setReceiptsEmail: (email: string) => Promise<{
            data: DeveloperBalance;
        }>;
        roles: () => Promise<{
            data: {
                roles: WorkspaceRole[];
                permissions: Record<string, WorkspaceRole[]>;
            };
        }>;
        listWorkspaces: () => Promise<{
            data: Workspace[];
        }>;
        createWorkspace: (params: {
            name: string;
        }) => Promise<{
            data: Workspace;
        }>;
        renameWorkspace: (workspaceId: string, name: string) => Promise<{
            data: Workspace;
        }>;
        closeWorkspace: (workspaceId: string) => Promise<void>;
        activity: (workspaceId: string, before?: string) => Promise<{
            data: {
                events: WorkspaceActivity[];
                next: string | null;
            };
        }>;
        listMembers: (workspaceId: string) => Promise<{
            data: {
                members: WorkspaceMember[];
                invites: WorkspaceInvite[];
            };
        }>;
        setRole: (workspaceId: string, userId: string, role: WorkspaceRole) => Promise<{
            data: {
                members: WorkspaceMember[];
                invites: WorkspaceInvite[];
            };
        }>;
        removeMember: (workspaceId: string, userId: string, options?: {
            keepKeys?: boolean;
        }) => Promise<void>;
        handOver: (workspaceId: string, params: {
            userId: string;
            role?: Exclude<WorkspaceRole, "owner">;
        }) => Promise<{
            data: Workspace;
        }>;
        invite: (workspaceId: string, params: {
            email: string;
            role?: WorkspaceRole;
        }) => Promise<{
            data: SentInvite;
        }>;
        resendInvite: (workspaceId: string, inviteId: string) => Promise<{
            data: SentInvite;
        }>;
        cancelInvite: (workspaceId: string, inviteId: string) => Promise<void>;
        receivedInvites: () => Promise<{
            data: ReceivedInvite[];
        }>;
        acceptInvite: (invite: {
            inviteId: string;
        } | {
            token: string;
        }) => Promise<{
            data: Workspace;
        }>;
        getProject: (projectId: string) => Promise<{
            data: ProjectAccess;
        }>;
        updateProject: (projectId: string, changes: {
            name?: string;
            description?: string | null;
            environment?: DeveloperProject["environment"];
            status?: "active" | "archived";
        }) => Promise<{
            data: DeveloperProject;
        }>;
        previewMove: (projectId: string, workspaceId: string) => Promise<{
            data: ProjectMove;
        }>;
        moveProject: (projectId: string, params: {
            workspaceId: string;
            agentIds?: string[];
        }) => Promise<{
            data: ProjectAccess & {
                agents: string[];
            };
        }>;
        renameApiKey: (keyId: string, name: string) => Promise<{
            data: DeveloperApiKey;
        }>;
        rotateApiKey: (keyId: string, graceHours?: number) => Promise<{
            data: DeveloperApiKey & {
                key: string;
            };
        }>;
        stats: (projectId: string, range?: StatsRange) => Promise<{
            data: ProjectStats;
        }>;
        logs: (projectId: string, filters?: RequestLogFilters) => Promise<{
            data: {
                requests: RequestLog[];
                next: string | null;
            };
        }>;
        log: (projectId: string, requestId: string) => Promise<{
            data: RequestLog;
        }>;
    };
    /**
     * Legacy per-principal keys (`sk-ac-*`).
     *
     * New developer integrations should use `client.developer`, which creates
     * project-scoped `csk_*` keys with explicit environments and scopes.
     */
    get apiKeys(): {
        /**
         * Generate a new API key for a principal (user or agent).
         * The plaintext key is returned only in this response — never again.
         */
        create: (params: CreateApiKeyParams) => Promise<CreatedApiKey>;
        /** List all active API keys for a principal (key values not included). */
        list: (principalId: string, principalType: ApiKeyPrincipalType) => Promise<ApiKey[]>;
        /** Revoke (soft-delete) an API key by its UUID. */
        revoke: (id: string) => Promise<{
            revoked: boolean;
        }>;
    };
    private _streamAgentRun;
    private _streamSse;
    private _parseEventStream;
    get a2a(): {
        /** Fetch the A2A Agent Card for an agent. */
        getAgentCard: (agentId: string) => Promise<AgentCard>;
        /** Send a task to an agent (synchronous, waits for completion). */
        sendTask: (agentId: string, params: A2ASendTaskParams) => Promise<A2ATask>;
        /** Get A2A task status. */
        getTask: (agentId: string, taskId: string) => Promise<A2ATask>;
        /** Cancel a running A2A task. */
        cancelTask: (agentId: string, taskId: string) => Promise<A2ATask>;
        /** List recent A2A tasks for an agent. */
        listTasks: (agentId: string, limit?: number) => Promise<{
            tasks: A2ATask[];
            total: number;
        }>;
        /** Stream A2A task updates (SSE). */
        stream: (agentId: string, taskId: string) => AsyncGenerator<StreamEvent>;
    };
    get mcp(): {
        /** Save a private Discord or Slack incoming webhook. Call connect and sync next. */
        addChannel: (agentId: string, { channelLabel, url }: {
            channelLabel: string;
            url: string;
        }) => Promise<McpServer>;
        /** Save a private server using a fixed provider address. No tools are invoked. */
        addPreset: (agentId: string, preset: McpPreset) => Promise<McpServer>;
        setApproval: (toolId: string, approvalMode: ApprovalMode) => Promise<McpToolDefinition>;
        /** List MCP servers for an owner. */
        listServers: (ownerId: string, ownerType: "user" | "agent") => Promise<{
            servers: McpServer[];
            total: number;
        }>;
        /** Create a new MCP server. */
        createServer: (params: {
            name: string;
            description?: string;
            connectionType: McpConnectionType;
            connectionConfig: Record<string, any>;
            isPublic?: boolean;
            tags?: string[];
            ownerId: string;
            ownerType: "user" | "agent";
        }) => Promise<McpServer>;
        /** Get MCP server by ID. */
        getServer: (serverId: string) => Promise<McpServer>;
        /** Update an MCP server's configuration. */
        updateServer: (serverId: string, params: Partial<{
            name: string;
            description: string;
            connectionConfig: Record<string, any>;
            isPublic: boolean;
            tags: string[];
        }>) => Promise<McpServer>;
        /** Delete an MCP server. */
        deleteServer: (serverId: string) => Promise<void>;
        /** List public MCP servers (marketplace). */
        getMarketplace: () => Promise<{
            servers: McpServer[];
            total: number;
        }>;
        /** Get connection status for an MCP server. */
        getServerStatus: (serverId: string) => Promise<{
            connected: boolean;
            capabilities: string[];
            toolsDiscovered: number;
            lastConnectedAt: Date | null;
            lastError: string | null;
        }>;
        /** Connect to an MCP server. */
        connect: (serverId: string) => Promise<{
            connected: boolean;
            toolsDiscovered: number;
        }>;
        /** Disconnect from an MCP server. */
        disconnect: (serverId: string) => Promise<void>;
        /** Sync tools + resources + prompts from the MCP server. */
        sync: (serverId: string) => Promise<{
            success: boolean;
            toolsDiscovered: number;
            resourcesDiscovered: number;
            promptsDiscovered: number;
        }>;
        /** List tools discovered from an MCP server. */
        listTools: (serverId: string) => Promise<{
            tools: McpToolDefinition[];
            total: number;
        }>;
        /** List all MCP tools across all servers for a given owner. */
        listToolsByOwner: (ownerId: string, ownerType: "user" | "agent") => Promise<{
            tools: McpToolDefinition[];
            total: number;
        }>;
        /** List resources from an MCP server. */
        listResources: (serverId: string) => Promise<{
            resources: McpResource[];
            total: number;
        }>;
        /** Read a resource by URI. */
        readResource: (serverId: string, uri: string) => Promise<{
            uri: string;
            contents: any;
        }>;
        /** List prompts from an MCP server. */
        listPrompts: (serverId: string) => Promise<{
            prompts: McpPrompt[];
            total: number;
        }>;
        /** Render a prompt with arguments. */
        getPrompt: (serverId: string, promptName: string, args?: Record<string, string>) => Promise<{
            description?: string;
            messages: any[];
        }>;
    };
    get memory(): {
        /** List all memories for an agent. */
        list: (agentId: string, opts?: {
            type?: MemoryType;
            limit?: number;
        }) => Promise<{
            data: AgentMemory[];
        }>;
        /** Get memory stats for an agent. */
        stats: (agentId: string) => Promise<{
            data: MemoryStats;
        }>;
        /** Retrieve memories most relevant to a query. */
        retrieve: (agentId: string, query: string, limit?: number) => Promise<{
            data: AgentMemory[];
        }>;
        /** Get a single memory by ID. */
        get: (memoryId: string) => Promise<{
            data: AgentMemory;
        }>;
        /** Manually create a memory. */
        create: (params: CreateMemoryParams) => Promise<{
            data: AgentMemory;
        }>;
        /** Update a memory. */
        update: (memoryId: string, params: UpdateMemoryParams) => Promise<{
            data: AgentMemory;
        }>;
        /** Soft-delete (deactivate) a memory. */
        delete: (memoryId: string) => Promise<void>;
        /** Create an append-only memory scope shared by a set of owned agents. */
        createSharedScope: (params: CreateSharedMemoryScopeParams) => Promise<{
            data: SharedMemoryScope;
        }>;
        /** List shared-memory scopes available to an agent. */
        listSharedScopes: (agentId: string) => Promise<{
            data: SharedMemoryScope[];
        }>;
    };
    get usage(): {
        /** Get aggregated token + cost usage for an agent. */
        getAgentUsage: (agentId: string, opts?: {
            from?: string;
            to?: string;
        }) => Promise<{
            data: UsageAggregation;
        }>;
        /** Get aggregated token + cost usage for a session. */
        getSessionUsage: (sessionId: string) => Promise<{
            data: UsageAggregation;
        }>;
    };
    get activity(): {
        list: (filter?: {
            actorId?: string;
            eventType?: string;
            since?: string;
            limit?: number;
        }) => Promise<{
            data: ActivityEvent[];
        }>;
    };
    get logs(): {
        list: (agentId: string, filter?: {
            sessionId?: string;
            limit?: number;
        }) => Promise<{
            data: AgentLog[];
        }>;
        observability: (agentId: string, filter?: {
            from?: string;
            to?: string;
            limit?: number;
        }) => Promise<Record<string, unknown>>;
    };
    get files(): {
        upload: (files: UploadFileInput[], params?: {
            agentId?: string;
            sessionId?: string;
            workspaceId?: string;
            storageProvider?: "s3" | "ipfs";
        }) => Promise<{
            data: FileArtifact[];
        }>;
        get: (fileId: string, context?: {
            agentId?: string;
            sessionId?: string;
        }) => Promise<{
            data: FileArtifact;
        }>;
        content: (fileId: string, options?: {
            agentId?: string;
            sessionId?: string;
            offset?: number;
            maxChars?: number;
            includeImageUrls?: boolean;
            includeDownloadUrl?: boolean;
        }) => Promise<{
            data: FileContent;
        }>;
    };
    get library(): {
        list: (filter?: {
            query?: string;
            view?: string;
            source?: string;
            favorite?: boolean;
            sessionId?: string;
            agentId?: string;
            limit?: number;
            offset?: number;
        }) => Promise<{
            data: LibraryItem[];
            total?: number;
        }>;
        get: (itemId: string) => Promise<{
            data: LibraryItem;
        }>;
        download: (itemId: string) => Promise<Record<string, unknown>>;
        preview: (itemId: string) => Promise<Record<string, unknown>>;
        update: (itemId: string, params: {
            name?: string;
            description?: string;
            isFavorite?: boolean;
        }) => Promise<{
            data: LibraryItem;
        }>;
        delete: (itemId: string) => Promise<{
            success?: boolean;
        }>;
        storagePreference: () => Promise<{
            data?: {
                defaultStorageProvider: "s3" | "ipfs";
            };
            defaultStorageProvider?: "s3" | "ipfs";
        }>;
        setStoragePreference: (defaultStorageProvider: "s3" | "ipfs") => Promise<{
            data?: {
                defaultStorageProvider: "s3" | "ipfs";
            };
            defaultStorageProvider?: "s3" | "ipfs";
        }>;
        grant: (itemId: string, params: {
            subjectType: "user" | "agent" | "workspace";
            subjectId: string;
            permission?: "read" | "edit" | "manage";
            expiresAt?: string | null;
        }) => Promise<{
            data: LibraryGrant;
        }>;
        revokeGrant: (itemId: string, grantId: string) => Promise<{
            success?: boolean;
        }>;
        createShareLink: (itemId: string, expiresAt?: string | null) => Promise<{
            data: LibraryShareLink;
        }>;
        revokeShareLink: (itemId: string, shareId: string) => Promise<{
            success?: boolean;
        }>;
        resolveShare: (token: string) => Promise<SharedLibraryItem>;
    };
    get knowledge(): {
        providers: () => Promise<{
            data: KnowledgeProviderDefinition[];
        }>;
        listSpaces: () => Promise<{
            data: KnowledgeSpace[];
        }>;
        createSpace: (params: {
            name: string;
            description?: string;
            provider?: KnowledgeProviderId;
            providerConfig?: Record<string, unknown>;
            color?: string;
            allAgents?: boolean;
            agentIds?: string[];
        }) => Promise<{
            data: KnowledgeSpace;
        }>;
        getSpace: (spaceId: string) => Promise<{
            data: KnowledgeSpace;
        }>;
        updateSpace: (spaceId: string, params: {
            name?: string;
            description?: string;
            color?: string;
            autoGrantNewAgents?: boolean;
            status?: "active" | "disconnected";
            providerConfig?: Record<string, unknown>;
        }) => Promise<{
            data: KnowledgeSpace;
        }>;
        deleteSpace: (spaceId: string) => Promise<{
            deleted: boolean;
        }>;
        grant: (spaceId: string, params: {
            subjectType: "user" | "agent" | "workspace";
            subjectId: string;
            permission?: KnowledgePermission;
            autoRetrieve?: boolean;
        }) => Promise<{
            data: KnowledgeGrant;
        }>;
        revokeGrant: (spaceId: string, grantId: string) => Promise<{
            revoked: boolean;
        }>;
        listFolders: (spaceId: string) => Promise<{
            data: KnowledgeFolder[];
        }>;
        createFolder: (spaceId: string, path: string) => Promise<{
            data: KnowledgeFolder;
        }>;
        moveFolder: (spaceId: string, folderId: string, path: string) => Promise<{
            data: {
                folder?: KnowledgeFolder;
                movedDocuments: Array<{
                    documentId: string;
                    fromPath: string;
                    path: string;
                }>;
            };
        }>;
        deleteFolder: (spaceId: string, folderId: string) => Promise<{
            deleted: boolean;
            deletedDocuments: number;
        }>;
        listDocuments: (spaceId: string, options?: {
            query?: string;
            includeContent?: boolean;
            limit?: number;
        }) => Promise<{
            data: KnowledgeDocument[];
        }>;
        getDocument: (spaceId: string, documentId: string) => Promise<{
            data: KnowledgeDocument;
        }>;
        createDocument: (spaceId: string, params: {
            path: string;
            title?: string;
            content: string;
        }) => Promise<{
            data: KnowledgeDocument;
        }>;
        updateDocument: (spaceId: string, documentId: string, params: {
            path: string;
            title?: string;
            content: string;
            expectedRevision?: number;
        }) => Promise<{
            data: KnowledgeDocument;
        }>;
        deleteDocument: (spaceId: string, documentId: string) => Promise<{
            deleted: boolean;
        }>;
        importMarkdown: (spaceId: string, documents: Array<{
            path: string;
            title?: string;
            content: string;
            modifiedAt?: string;
        }>, folders?: string[]) => Promise<{
            data: {
                created: number;
                updated: number;
                unchanged: number;
                remoteKept: number;
                folders: number;
                failed: Array<{
                    path: string;
                    error: string;
                }>;
            };
        }>;
        graph: (spaceId: string) => Promise<{
            data: KnowledgeGraph;
        }>;
        search: (params: {
            query: string;
            spaceIds?: string[];
            limit?: number;
        }) => Promise<{
            data: {
                query: string;
                algorithm: "hybrid_graph";
                results: KnowledgeSearchResult[];
            };
        }>;
    };
    get spaces(): {
        list: (filter?: {
            memberId?: string;
            memberType?: "agent" | "human";
            agentIds?: string[];
            publicOnly?: boolean;
            search?: string;
            includeMembers?: boolean;
            limit?: number;
            offset?: number;
        }) => Promise<{
            data: Space[];
            total?: number;
            limit?: number;
            offset?: number;
        }>;
        create: (params: {
            name: string;
            description?: string;
            sessionId?: string;
            isPublic?: boolean;
            maxMembers?: number;
            image?: string;
            settings?: Record<string, unknown>;
        }, creator: {
            id: string;
            type: "agent" | "human";
        }) => Promise<{
            data: Space;
        }>;
        get: (spaceId: string) => Promise<{
            data: Space;
        }>;
        getFull: (spaceId: string) => Promise<{
            data: Space;
        }>;
        update: (spaceId: string, params: Partial<{
            name: string;
            description: string;
            sessionId: string;
            isPublic: boolean;
            maxMembers: number;
            image: string;
            settings: Record<string, unknown>;
        }>) => Promise<{
            data: Space;
        }>;
        delete: (spaceId: string) => Promise<{
            success?: boolean;
        }>;
        issueRtcTicket: (spaceId: string) => Promise<{
            data: {
                ticket: string;
            };
        }>;
        listMembers: (spaceId: string) => Promise<{
            data: SpaceMember[];
        }>;
        addMember: (spaceId: string, params: {
            memberId: string;
            memberType: "agent" | "human";
            role?: string;
            permissions?: Record<string, unknown>;
        }) => Promise<{
            data: SpaceMember;
        }>;
        updateMember: (spaceId: string, memberId: string, memberType: "agent" | "human", params: {
            role?: string;
            permissions?: Record<string, unknown>;
            status?: string;
        }) => Promise<{
            data: SpaceMember;
        }>;
        removeMember: (spaceId: string, memberId: string, memberType: "agent" | "human") => Promise<{
            success?: boolean;
        }>;
        listMessages: (spaceId: string, filter?: {
            limit?: number;
            offset?: number;
            memberId?: string;
        }) => Promise<{
            data: SpaceMessage[];
        }>;
        sendMessage: (spaceId: string, params: {
            content: string;
            targetType?: "broadcast" | "direct" | "group";
            targetIds?: string[];
            messageType?: string;
            metadata?: Record<string, unknown>;
            sessionId?: string;
        }, sender: {
            id: string;
            type: "agent" | "human";
        }) => Promise<{
            data: SpaceMessage;
        }>;
        updateMessage: (spaceId: string, messageId: string, params: {
            content?: string;
            metadata?: Record<string, unknown>;
        }) => Promise<{
            data: SpaceMessage;
        }>;
        deleteMessage: (spaceId: string, messageId: string) => Promise<{
            success?: boolean;
        }>;
    };
    get projects(): {
        list: (agentId: string) => Promise<{
            data: CodeProject[];
        }>;
        create: (agentId: string, params: {
            name: string;
            description?: string;
            sessionId?: string;
            files?: CodeProjectFile[];
        }) => Promise<{
            data: CodeProject;
        }>;
        get: (agentId: string, projectId: string) => Promise<{
            data: CodeProject;
        }>;
        writeFiles: (agentId: string, projectId: string, files: CodeProjectFile[], replace?: boolean) => Promise<{
            data: CodeProject;
        }>;
        publish: (agentId: string, projectId: string) => Promise<{
            data: Record<string, unknown>;
        }>;
        verify: (agentId: string, projectId: string, actions?: Array<Record<string, unknown>>) => Promise<{
            data: Record<string, unknown>;
        }>;
        exportToComputer: (agentId: string, projectId: string, params?: {
            directory?: string;
            sessionId?: string;
        }) => Promise<{
            data: Record<string, unknown>;
        }>;
        exportToGitHub: (agentId: string, projectId: string, params?: {
            repositoryName?: string;
            private?: boolean;
        }) => Promise<{
            data: Record<string, unknown>;
        }>;
    };
    /**
     * Common Arcade games built through an agent. Arcade attributes every project
     * to the agent's owner, so results open in the owner's own Arcade Studio.
     */
    get arcade(): {
        status: (agentId: string) => Promise<{
            data: {
                connected: boolean;
            };
        }>;
        list: (agentId: string) => Promise<{
            data: ArcadeProjectSummary[];
        }>;
        create: (agentId: string, params: {
            title: string;
            description?: string;
        }) => Promise<{
            data: ArcadeProjectSummary & {
                files: string[];
            };
        }>;
        get: (agentId: string, projectId: string) => Promise<{
            data: ArcadeProject;
        }>;
        write: (agentId: string, projectId: string, params: ArcadeGameWrite) => Promise<{
            data: ArcadeProjectSummary & {
                files: string[];
            };
        }>;
        test: (agentId: string, projectId: string, params?: {
            seed?: string;
            steps?: number;
        }) => Promise<{
            data: Record<string, unknown>;
        }>;
        publish: (agentId: string, projectId: string) => Promise<{
            data: ArcadePublication;
        }>;
    };
    get goals(): {
        create: (params: Record<string, unknown>) => Promise<{
            data: Goal;
        }>;
        get: (goalId: string) => Promise<{
            data: Goal;
        }>;
        updateProgress: (goalId: string, progress: number, status: Goal["status"]) => Promise<{
            data: Goal;
        }>;
    };
    get audio(): {
        /** Separate participants in a short mono 24 kHz WAV. References are base64 WAVs from this session. */
        speakers: (file: UploadFileInput, options?: {
            references?: {
                speaker: string;
                audio: string;
            }[];
            signal?: AbortSignal;
        }) => Promise<{
            data: {
                turns: SpeakerTurn[];
                durationMs: number;
            };
        }>;
        transcribe: (file: UploadFileInput, options?: {
            durationMs?: number;
            /** Leave it out for the current model. The earlier names still work and use it too. */
            model?: "gpt-transcribe" | "gpt-4o-mini-transcribe" | "gpt-4o-transcribe" | "whisper-1";
            idempotencyKey?: string;
        }) => Promise<{
            data: {
                text: string;
            };
        }>;
    };
    get liaisons(): {
        create: (params: {
            name: string;
            owner: string;
            externalOwner: string;
            persona?: string;
            instructions?: string;
            externalUrl?: string;
            externalEndpoint?: string;
        }) => Promise<{
            data: Agent;
            liaisonKey: string;
            note: string;
        }>;
        interact: (liaisonAgentId: string, liaisonKey: string, message?: string) => Promise<{
            data: unknown;
        }>;
    };
    get credits(): {
        balance: (filter?: {
            principalId?: string;
            workspaceId?: string;
        }) => Promise<{
            data: CreditBalance;
        }>;
        ledger: (filter?: {
            principalId?: string;
            workspaceId?: string;
            limit?: number;
        }) => Promise<{
            data: CreditLedgerEntry[];
        }>;
        summary: () => Promise<{
            data: CreditSummary;
        }>;
        campaigns: () => Promise<{
            data: CreditCampaign[];
        }>;
        claimCampaign: (params: {
            campaignKey: string;
            eventId?: string;
        }) => Promise<{
            data: {
                alreadyClaimed: boolean;
            };
        }>;
        transfers: () => Promise<{
            data: CreditTransfer[];
        }>;
        gift: (params: {
            recipientPrincipalId: string;
            amount: number;
            message?: string;
            idempotencyKey: string;
        }) => Promise<{
            data: CreditTransfer;
        }>;
        grant: (params: CreditWriteParams) => Promise<{
            data: CreditLedgerEntry;
        }>;
        debit: (params: CreditWriteParams) => Promise<{
            data: CreditLedgerEntry;
        }>;
    };
    /**
     * The people who use your app and the credits you give them. For a project
     * key with people:credits, on your server.
     */
    get people(): {
        list: (options?: {
            search?: string;
            after?: string;
        }) => Promise<{
            data: AppPeople;
        }>;
        get: (id: string) => Promise<{
            data: AppPersonDetail;
        }>;
        /** Give credits, or take them back with a minus. */
        give: (id: string, change: AppCreditChange) => Promise<{
            data: AppCreditResult;
        }>;
        /** Forget someone who closed their account. */
        remove: (id: string) => Promise<void>;
    };
    get billing(): {
        project: (month?: string) => Promise<{
            data: {
                projectId: string;
                month: string;
                currency: "credits";
                debited: number;
                debitedUsd?: number;
                rows: Array<{
                    day: string;
                    service: string;
                    model: string | null;
                    agentId: string | null;
                    entries: number;
                    credits: number;
                    priceUsd?: number;
                    inputTokens: number;
                    outputTokens: number;
                    durationMs: number;
                    units: number;
                }>;
            };
        }>;
        /**
         * Your app's calls, spending, people, refusals and limits. For a project
         * key with billing:read, on your server.
         */
        usage: (range?: {
            from?: string;
            to?: string;
        }) => Promise<{
            data: AppReport;
        }>;
        /** Public product catalog served from the backend source of truth. */
        catalog: () => Promise<{
            data: BillingCatalog;
        }>;
        /** Current plan, status, and entitlements for the caller. */
        subscription: () => Promise<{
            data: SubscriptionInfo;
        }>;
        /** Entitlements only (what paid features the caller may use). */
        entitlements: () => Promise<{
            data: PlanEntitlements;
        }>;
        /** Stripe invoice history for the caller. */
        invoices: () => Promise<{
            data: BillingInvoice[];
        }>;
        /** Saved Stripe payment methods for the caller. */
        paymentMethods: () => Promise<{
            data: BillingPaymentMethod[];
        }>;
        /** Create a Stripe Checkout session for a subscription plan. */
        subscribe: (planKey: "plus" | "pro" | "max") => Promise<{
            data: {
                url: string;
            };
        }>;
        /** Create a Stripe Checkout session for a one-time credit top-up. */
        topup: (packKey: string) => Promise<{
            data: {
                url: string;
            };
        }>;
        /** Open the Stripe billing portal. */
        portal: () => Promise<{
            data: {
                url: string;
            };
        }>;
    };
    get flags(): {
        /** Evaluate all active flags for the caller (call once at boot). */
        all: () => Promise<{
            data: Record<string, FlagEvaluation>;
        }>;
        /** Evaluate a single flag for the caller. */
        evaluate: (key: string) => Promise<{
            data: FlagEvaluation;
        }>;
    };
}
declare class CommonsError extends Error {
    readonly status: number;
    readonly data?: unknown | undefined;
    /** Why, in a form code can act on: app_busy, insufficient_balance and so on. */
    readonly code?: string;
    /** Seconds to wait before trying again. */
    readonly retryAfter?: number;
    constructor(message: string, status: number, data?: unknown | undefined, retryAfter?: number);
    /** Turned away before any work began, so the same call can be sent again. */
    get busy(): boolean;
}

/** An expression your character can show, with a hint on when it fits. */
type ExpressionChoice = string | {
    name: string;
    when?: string;
};
/** `at` is the position in the answer where it starts. */
type AnswerExpression = {
    name: string;
    at: number;
};
type ChatExchange = {
    question?: string;
    answer?: string;
};
type ChatPrompt = {
    question: string;
    /** Previously approved context from this one conversation, oldest first. */
    context?: readonly ChatExchange[];
    /** App guidance, sent as user content. Put durable policy on the agent. */
    task?: string;
};
type ChatStage = "input" | "tool" | "agent" | "output";
type ChatUsage = {
    model: string;
    inputTokens: number;
    outputTokens: number;
    traceId?: string;
};
type CheckedChat = ChatPrompt & {
    agentId: string;
    expectedModel?: string;
    /** Only the literal value true releases a message. Throw on infrastructure errors. */
    check: (text: string, direction: "input" | "output", signal?: AbortSignal) => boolean | Promise<boolean>;
    /** Server-owned, read-only shortcut. Return undefined to continue to the model. */
    resolve?: (question: string, signal?: AbortSignal) => Promise<string | undefined> | string | undefined;
    onStage?: (stage: ChatStage) => void;
    /** Two to sixteen. The model picks and places them. The answer stays plain text. */
    expressions?: readonly ExpressionChoice[];
    signal?: AbortSignal;
};
type ChatResult = {
    status: "blocked";
    stage: "input" | "output";
    usage?: ChatUsage;
} | {
    status: "ok";
    source: "agent";
    answer: string;
    expressions?: AnswerExpression[];
    usage: ChatUsage;
} | {
    status: "ok";
    source: "tool";
    answer: string;
};
declare function packChatPrompt({ question, task, context }: ChatPrompt): string;
type ChatReceipt<T> = {
    state: "pending";
} | {
    state: "missing";
} | {
    state: "complete";
    turn: T;
};
/**
 * Restore a single turn from an application's authenticated GET endpoint.
 * Pass a signal with a deadline to bound the transport as well as polling.
 * A missing receipt never triggers a second generation.
 */
declare function recoverChatTurn<T>(requestId: string, read: (requestId: string, signal?: AbortSignal) => Promise<ChatReceipt<T>>, signal?: AbortSignal): Promise<ChatReceipt<T>>;
type StreamedChat = {
    agentId: string;
    /** One complete prompt, up to 120,000 characters. */
    content: string;
    /** Up to four PNG, JPEG or WebP data URLs for a model that reads images. */
    images?: string[];
    maxOutputTokens?: number;
    reasoningEffort?: "none" | "low" | "medium" | "high";
    /** Two to sixteen. Each one arrives just before the words it belongs to. */
    expressions?: readonly ExpressionChoice[];
    signal?: AbortSignal;
};
type StreamedChatEvent = {
    type: "delta";
    text: string;
} | {
    type: "expression";
    name: string;
    at: number;
} | {
    type: "done";
    answer: string;
    expressions?: AnswerExpression[];
    complete: boolean;
    usage: ChatUsage;
};

type WorkflowTemplateName = 'country-weather-brief' | 'agent-research-summary' | 'multi-agent-field-report' | 'workflow-invocation-smoke';
interface WorkflowTemplateContext {
    ownerId: string;
    prefix: string;
    agentId?: string;
    reviewerAgentId?: string;
    childWorkflowId?: string;
}
interface WorkflowTemplateTool {
    key: string;
    payload: CreateToolParams;
}
interface WorkflowTemplateBuild {
    name: string;
    description: string;
    tags: string[];
    category: string;
    tools: WorkflowTemplateTool[];
    buildDefinition: (toolIds: Record<string, string>, ctx: WorkflowTemplateContext) => WorkflowDefinition;
    sampleInput: Record<string, any>;
}
declare function listWorkflowTemplates(): readonly [{
    readonly name: "country-weather-brief";
    readonly description: "Tool-only workflow using countries.dev and Open-Meteo.";
}, {
    readonly name: "agent-research-summary";
    readonly description: "Multi-tool workflow with an agent_processor summarization step.";
}, {
    readonly name: "multi-agent-field-report";
    readonly description: "Multi-tool workflow with two agent_processor nodes.";
}, {
    readonly name: "workflow-invocation-smoke";
    readonly description: "Parent workflow that invokes another workflow as a workflow node.";
}];
declare function buildWorkflowTemplate(templateName: WorkflowTemplateName, ctx: WorkflowTemplateContext): WorkflowTemplateBuild;

export { type A2AArtifact, type A2ADataPart, type A2AFilePart, type A2AMessage, type A2AMessagePart, type A2ASendTaskParams, type A2ASkill, type A2ATask, type A2ATaskState, type A2ATextPart, type ActivityEvent, type Agent, type AgentCard, type AgentCardSkill, type AgentComputer, type AgentComputerBrowser, type AgentComputerConfig, type AgentComputerDesiredState, type AgentComputerEvent, type AgentComputerGpu, type AgentComputerGpuType, type AgentComputerInstance, type AgentComputerLifecycle, type AgentComputerResourceMode, type AgentComputerResourceProfile, type AgentComputerResources, type AgentComputerStatus, type AgentComputerTerminal, type AgentLog, type AgentMemory, type AgentSkill, type AgentWallet, type AnswerExpression, type ApiKey, type ApiKeyPrincipalType, type AppAllowance, type AppCapacity, type AppCreditChange, type AppCreditKind, type AppCreditPlan, type AppCreditResult, type AppLimits, type AppPeople, type AppPerson, type AppPersonDetail, type AppReport, type AppUsageReport, type AppUsageTotals, type ApprovalMode, type ArcadeGameWrite, type ArcadeProject, type ArcadeProjectSummary, type ArcadePublication, type AutoTopup, type BillingCatalog, type BillingInvoice, type BillingPaymentMethod, type BusyCode, type CapabilityName, type CapabilityProviderConfiguration, type CapabilityProviderDefinition, type CapabilityProviderInput, type CatalogModel, type ChatCompletion, type ChatCompletionChunk, type ChatContentPart, type ChatExchange, type ChatFinish, type ChatFunction, type ChatMessage, type ChatPrompt, type ChatReceipt, type ChatRequest, type ChatResult, type ChatStage, type ChatTokens, type ChatToolCall, type ChatUsage, type CheckedChat, type CodeProject, type CodeProjectFile, CommonsClient, type CommonsClientConfig, CommonsError, type CommonsRequestOptions, type CompletionMessage, type ComputeProfile, type ComputerActionParams, type ComputerBrowserOpenParams, type ComputerCommandParams, type ComputerConfigUpdate, type ComputerFile, type ComputerGpu, type ComputerGpuType, type ComputerLifecycle, type ComputerNetworkAccess, type ComputerPersistence, type ComputerResizeParams, type ComputerResourceMode, type ComputerResourceProfile, type ComputerResourceUpdate, type ComputerResources, type ConnectorApp, type ConnectorPreview, type CreateAgentParams, type CreateApiKeyParams, type CreateMemoryParams, type CreateSkillParams, type CreateTaskParams, type CreateToolKeyParams, type CreateToolParams, type CreateUiPluginParams, type CreateWalletParams, type CreatedApiKey, type CreatedDeveloperApiKey, type CreditBalance, type CreditCampaign, type CreditDirection, type CreditLedgerEntry, type CreditPlatform, type CreditSummary, type CreditTransfer, type CreditWriteParams, type DeveloperApiKey, type DeveloperBalance, type DeveloperProject, type DeveloperProjectEnvironment, type DeveloperRates, type DeveloperStatement, type ExpressionChoice, type FileArtifact, type FileContent, type FileContentArtifact, type FileContentDownload, type FlagEvaluation, type GenerateImageParams, type GeneratedImageAsset, type Goal, type HiggsfieldInput, type KnowledgeDocument, type KnowledgeFolder, type KnowledgeGrant, type KnowledgeGraph, type KnowledgeLink, type KnowledgePermission, type KnowledgeProviderDefinition, type KnowledgeProviderId, type KnowledgeSearchResult, type KnowledgeSpace, type LibraryGrant, type LibraryItem, type LibraryShareLink, type LiveCallRecord, type LiveCallRequest, LiveCallTicket, type LiveQuestion, type McpConnectionType, type McpPreset, type McpPrompt, type McpResource, type McpServer, type McpToolDefinition, type MeetingConnection, type MeetingInvite, type MeetingPreferences, type MeetingPresentation, type MemorySourceType, type MemoryStats, type MemoryType, type ModelCatalog, type ModelConfig, type ModelKind, type ModelProvider, type ModelSetting, type ModelTier, type OAuthConnection, type OAuthProvider, type OutputPresentation, type PendingReview, type PlanEntitlements, type PlanKey, type ProjectAccess, type ProjectImageSettings, type ProjectMediaJob, type ProjectMediaRequest, type ProjectMove, type ProjectSpeechRequest, type ProjectStats, type ProjectVideoSettings, type ReceivedInvite, type RequestLog, type RequestLogFilters, type RunAnswer, type RunParams, type SentInvite, type Session, type SharedLibraryItem, type Skill, type SkillAgentAssignment, type SkillIndex, type SocialPermission, type SocialPost, type SocialProfile, type SocialProvider, type Space, type SpaceMember, type SpaceMessage, type SpeakerTurn, type StatsRange, type StreamEvent, type StreamEventType, type StreamedChat, type StreamedChatEvent, type SubscriptionInfo, type Task, type Tool, type ToolKey, type ToolPermission, type UiPlugin, type UiPluginApproval, type UiPluginCapabilityGrant, type UiPluginCapabilityName, type UiPluginCollection, type UiPluginConnection, type UiPluginConnectionStatus, type UiPluginGrants, type UiPluginLayout, type UiPluginManifest, type UiPluginPermission, type UiPluginStorageSettings, type UiPluginSurface, type UpdateMemoryParams, type UpdateUiPluginGrantsParams, type UploadFileInput, type UsageAggregation, type UsageEvent, type WalletBalance, type WalletType, type Workflow, type WorkflowDefinition, type WorkflowEdge, type WorkflowExecution, type WorkflowNode, type WorkflowNodeType, type WorkflowTemplateBuild, type WorkflowTemplateContext, type WorkflowTemplateName, type WorkflowTemplateTool, type WorkflowValue, type WorkflowValueKind, type Workspace, type WorkspaceActivity, type WorkspaceInvite, type WorkspaceMember, type WorkspaceRole, buildWorkflowTemplate, listWorkflowTemplates, packChatPrompt, recoverChatTurn };
