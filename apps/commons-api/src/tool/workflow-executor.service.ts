import { agentApproval, isPlatformConnector } from '~/oauth/connector-policy';
import {
  Injectable,
  Logger,
  Optional,
  forwardRef,
  Inject,
} from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import * as vm from 'vm';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { lastValueFrom } from 'rxjs';
import { DatabaseService } from '../modules/database';
import { ToolLoaderService } from './tool-loader.service';
import { ToolService } from './tool.service';
import { CommonToolService } from './tools/common-tool.service';
import { EthereumToolService } from './tools/ethereum-tool.service';
import { AgentService } from '../agent/agent.service';
import { ExternalRuntimeService } from '../agent/runtime/external-runtime.service';
import { normalizeRuntimeType } from '../agent/runtime/runtime.types';
import {
  ToolExecutionError,
  WorkflowNodeError,
  AgentProcessorError,
} from './workflow-errors';
import { normalizeToolOutput, WorkflowValue } from './workflow-value';
import { isAppIntegrationToolId, isUuid } from './app-tool.util';
import { ToolInvocationService } from './tool-invocation.service';
import * as schema from '../../models/schema';
import { ProvenanceService } from '../provenance';
import type { ProvenanceLineageMetadata } from '../provenance/provenance.types';

interface NodeExecutionContext {
  nodeId: string;
  nodeType: string;
  toolId?: string;
  /** Execution contract for app-integration nodes resolved by name. */
  toolName?: string;
  workflowId?: string;
  inputs: Record<string, any>;
  config?: Record<string, any>;
  executionId?: string;
}

interface NodeExecutionResult {
  nodeId: string;
  status: 'success' | 'error' | 'skipped';
  output?: any;
  /**
   * Presentation envelopes derived from `output`. Additive: `output` still
   * holds the raw value used for wiring; `value` powers the context-aware
   * results interpreter in the studio.
   */
  value?: WorkflowValue[];
  error?: string;
  duration: number;
}

const APPROVAL_SENSITIVE_KEY =
  /(authorization|cookie|secret|password|passwd|token|api[-_]?key|private[-_]?key|credential)/i;

/** Stable, bounded approval evidence with credentials excluded before hashing. */
function approvalEvidence(
  value: unknown,
  depth = 0,
): unknown {
  if (value == null || typeof value === 'boolean' || typeof value === 'number')
    return value;
  if (typeof value === 'string') return value.slice(0, 2000);
  if (depth >= 4) return '[max-depth]';
  if (Array.isArray(value))
    return value.slice(0, 50).map((item) => approvalEvidence(item, depth + 1));
  if (typeof value !== 'object') return String(value);
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !APPROVAL_SENSITIVE_KEY.test(key))
      .sort(([left], [right]) => left.localeCompare(right))
      .slice(0, 50)
      .map(([key, child]) => [key, approvalEvidence(child, depth + 1)]),
  );
}

/** Thrown by human_approval nodes to pause execution mid-graph. */
class HumanApprovalPauseError extends Error {
  constructor(
    public readonly nodeId: string,
    public readonly approvalToken: string,
    public readonly prompt?: string,
  ) {
    super(`Execution paused at node ${nodeId} awaiting human approval`);
    this.name = 'HumanApprovalPauseError';
  }
}

/**
 * Executes workflows with a dynamic graph walker supporting:
 * - Parallel execution of independent nodes
 * - Conditional branching via 'condition' nodes with dead-edge tracking
 * - Field mapping via 'transform' nodes
 * - Array iteration via 'loop' nodes
 * - LLM inference via 'agent_processor' nodes
 * - Human-in-the-loop via 'human_approval' nodes (pause/resume)
 * - Legacy 'tool', 'input', 'output' nodes (backwards compatible)
 */
@Injectable()
export class WorkflowExecutorService {
  private readonly logger = new Logger(WorkflowExecutorService.name);
  private readonly workflowTraces = new Map<string, string>();

  constructor(
    private readonly db: DatabaseService,
    private readonly toolLoader: ToolLoaderService,
    private readonly toolService: ToolService,
    @Inject(forwardRef(() => CommonToolService))
    private readonly commonToolService: CommonToolService,
    @Inject(forwardRef(() => EthereumToolService))
    private readonly ethereumToolService: EthereumToolService,
    @Inject(forwardRef(() => AgentService))
    private readonly agentService: AgentService,
    @Inject(forwardRef(() => ExternalRuntimeService))
    private readonly externalRuntime: ExternalRuntimeService,
    private readonly toolInvocation: ToolInvocationService,
    @Optional() private readonly provenance?: ProvenanceService,
  ) {}

  // ── Public: start a new execution ─────────────────────────────────────────

  async executeWorkflow(params: {
    workflowId: string;
    agentId?: string;
    sessionId?: string;
    taskId?: string;
    inputData?: Record<string, any>;
    userId?: string;
    workflowDepth?: number;
  }): Promise<string> {
    const { workflowId, agentId, sessionId, taskId, inputData, userId } =
      params;
    const workflowDepth = params.workflowDepth ?? 0;
    if (workflowDepth > 2) {
      throw new Error('Nested workflow depth limit exceeded');
    }

    const workflow = await this.db.query.workflow.findFirst({
      where: (w) => eq(w.workflowId, workflowId),
    });
    if (!workflow) throw new Error(`Workflow ${workflowId} not found`);

    const [execution] = await this.db
      .insert(schema.workflowExecution)
      .values({
        workflowId,
        ...(agentId && { agentId }),
        ...(sessionId && { sessionId }),
        ...(taskId && { taskId }),
        status: 'running',
        startedAt: new Date(),
        inputData,
        nodeResults: {},
      })
      .returning();

    this.startWorkflowProvenance({
      executionId: execution.executionId,
      workflowId,
      workflowName: workflow.name,
      workflowVersion: workflow.version ?? undefined,
      definition: workflow.definition,
      agentId,
      sessionId,
      userId,
      inputData,
      parentExecutionId:
        typeof inputData?.__parentExecutionId === 'string'
          ? inputData.__parentExecutionId
          : undefined,
    });

    this.logger.log(
      `Started workflow execution ${execution.executionId} for workflow ${workflowId}`,
    );

    const timeoutMs = workflow.timeoutMs || 300_000;
    const definition = { ...(workflow.definition as any), workflowId };
    const executionPromise = this.executeGraphWalker(
      execution.executionId,
      definition,
      agentId,
      userId,
      inputData || {},
      undefined,
      undefined,
      workflowDepth,
    );
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(
        () =>
          reject(new Error(`Workflow execution timeout after ${timeoutMs}ms`)),
        timeoutMs,
      ),
    );

    Promise.race([executionPromise, timeoutPromise]).catch(async (error) => {
      this.logger.error(
        `Workflow execution ${execution.executionId} failed: ${error.message}`,
      );
      // Don't overwrite awaiting_approval status
      const current = await this.db.query.workflowExecution.findFirst({
        where: (e) => eq(e.executionId, execution.executionId),
      });
      if (
        current &&
        current.status !== 'awaiting_approval' &&
        current.status !== 'cancelled'
      ) {
        try {
          await this.db
            .update(schema.workflowExecution)
            .set({
              status: 'failed',
              errorMessage: error.message,
              completedAt: new Date(),
            })
            .where(
              eq(schema.workflowExecution.executionId, execution.executionId),
            );
        } catch (updateError) {
          this.logger.error('Failed to update timeout status:', updateError);
        }
      }
    });

    return execution.executionId;
  }

  // ── Public: resume a paused (awaiting_approval) execution ─────────────────

  async approveExecution(
    executionId: string,
    approvalToken: string,
    approvalData?: Record<string, any>,
    workflowId?: string,
    reviewer?: {
      id?: string;
      type?: 'user' | 'agent' | 'service';
    },
  ): Promise<void> {
    const execution = await this.db.query.workflowExecution.findFirst({
      where: (e) => eq(e.executionId, executionId),
      with: { workflow: true },
    });
    if (!execution) throw new Error(`Execution ${executionId} not found`);
    if (workflowId && execution.workflowId !== workflowId) {
      throw new Error(
        `Execution ${executionId} does not belong to workflow ${workflowId}`,
      );
    }
    if (execution.status !== 'awaiting_approval') {
      throw new Error(
        `Execution ${executionId} is not awaiting approval (status: ${execution.status})`,
      );
    }
    if ((execution as any).approvalToken !== approvalToken) {
      throw new Error('Invalid approval token');
    }

    const pausedAtNode: string = (execution as any).pausedAtNode;
    const pausedNodeOutputs: Record<string, any> =
      (execution as any).pausedNodeOutputs || {};

    // Mark execution as resumed
    await this.db
      .update(schema.workflowExecution)
      .set({
        status: 'running',
        approvalData: approvalData ?? {},
        approvalToken: null as any,
        pausedAtNode: null as any,
      })
      .where(eq(schema.workflowExecution.executionId, executionId));

    // Resume graph from paused node — inject approval result into outputs
    const approvalOutput = { approved: true, approvalData: approvalData ?? {} };
    const resumeOutputs = {
      ...pausedNodeOutputs,
      [pausedAtNode]: approvalOutput,
    };

    const workflow = (execution as any).workflow;
    const approvalPrompt = this.humanApprovalPrompt(
      workflow?.definition,
      pausedAtNode,
    );
    const safeApprovalData = approvalEvidence(approvalData ?? {}) as Record<
      string,
      unknown
    >;
    const responseFieldNames = Object.keys(safeApprovalData).slice(0, 50);
    const approvalNote =
      typeof approvalData?.note === 'string'
        ? approvalData.note.trim().slice(0, 2000)
        : undefined;
    const responseHash = approvalData
      ? `sha256:${createHash('sha256')
          .update(JSON.stringify(safeApprovalData))
          .digest('hex')}`
      : undefined;
    this.ensureResumedWorkflowProvenance(
      execution,
      (execution as any).workflow?.ownerId,
    );
    this.recordWorkflowEvent(executionId, {
      category: 'system',
      eventType: 'workflow.decision.human_approval',
      name: 'Human approval',
      summary: 'A reviewer approved the workflow continuation',
      result: { approved: true, responseFieldNames, responseHash },
      performedBy: {
        type:
          reviewer?.type === 'user' || !reviewer?.type
            ? 'human'
            : reviewer.type,
        id: reviewer?.id,
        role: 'workflow reviewer',
      },
      lineage: {
        schemaVersion: 1,
        kind: 'decision',
        workflow: {
          workflowId: execution.workflowId,
          executionId,
          nodeId: pausedAtNode,
        },
        decision: {
          type: 'human_approval',
          outcome: true,
          alternatives: ['approve', 'reject'],
          approval: {
            requesterId: execution.agentId ?? undefined,
            reviewerId: reviewer?.id,
            reviewerType:
              reviewer?.type === 'user' || !reviewer?.type
                ? 'human'
                : reviewer.type,
            prompt: approvalPrompt,
            responseFieldNames,
            responseHash,
            note: approvalNote,
          },
        },
      },
    });
    const resumedDefinition = {
      ...(workflow.definition as Record<string, unknown>),
      workflowId: execution.workflowId,
    };
    this.executeGraphWalker(
      executionId,
      resumedDefinition,
      execution.agentId ?? undefined,
      undefined,
      (execution.inputData as Record<string, any>) || {},
      resumeOutputs,
      pausedAtNode,
      0,
    ).catch(async (error) => {
      this.logger.error(
        `Resumed execution ${executionId} failed: ${error.message}`,
      );
      await this.db
        .update(schema.workflowExecution)
        .set({
          status: 'failed',
          errorMessage: error.message,
          completedAt: new Date(),
        })
        .where(eq(schema.workflowExecution.executionId, executionId));
    });
  }

  async rejectExecution(
    executionId: string,
    approvalToken: string,
    reason?: string,
    workflowId?: string,
    reviewer?: {
      id?: string;
      type?: 'user' | 'agent' | 'service';
    },
  ): Promise<void> {
    const execution = await this.db.query.workflowExecution.findFirst({
      where: (e) => eq(e.executionId, executionId),
      with: { workflow: true },
    });
    if (!execution) throw new Error(`Execution ${executionId} not found`);
    if (workflowId && execution.workflowId !== workflowId) {
      throw new Error(
        `Execution ${executionId} does not belong to workflow ${workflowId}`,
      );
    }
    if (execution.status !== 'awaiting_approval') {
      throw new Error(
        `Execution ${executionId} is not awaiting approval (status: ${execution.status})`,
      );
    }
    if ((execution as any).approvalToken !== approvalToken) {
      throw new Error('Invalid approval token');
    }

    const pausedAtNode: string | undefined = (execution as any).pausedAtNode;

    await this.db
      .update(schema.workflowExecution)
      .set({
        status: 'failed',
        errorMessage: reason ?? 'Rejected by human reviewer',
        completedAt: new Date(),
        approvalToken: null as any,
      })
      .where(eq(schema.workflowExecution.executionId, executionId));
    this.ensureResumedWorkflowProvenance(
      execution,
      (execution as any).workflow?.ownerId,
    );
    this.recordWorkflowEvent(executionId, {
      category: 'system',
      eventType: 'workflow.decision.human_approval',
      name: 'Human rejection',
      status: 'failed',
      summary: reason ?? 'A reviewer rejected the workflow continuation',
      result: { approved: false, reason },
      performedBy: {
        type:
          reviewer?.type === 'user' || !reviewer?.type
            ? 'human'
            : reviewer.type,
        id: reviewer?.id,
        role: 'workflow reviewer',
      },
      lineage: {
        schemaVersion: 1,
        kind: 'decision',
        workflow: {
          workflowId: execution.workflowId,
          executionId,
          nodeId: pausedAtNode,
          nodeType: 'human_approval',
        },
        decision: {
          type: 'human_approval',
          outcome: false,
          alternatives: ['approve', 'reject'],
          approval: {
            requesterId: execution.agentId ?? undefined,
            reviewerId: reviewer?.id,
            reviewerType:
              reviewer?.type === 'user' || !reviewer?.type
                ? 'human'
                : reviewer.type,
            prompt: this.humanApprovalPrompt(
              (execution as any).workflow?.definition,
              pausedAtNode,
            ),
            reason,
          },
        },
      },
    });
    this.finishWorkflowProvenance(executionId, 'failed', undefined, reason);
  }

  // ── Core: dynamic graph walker ─────────────────────────────────────────────

  /**
   * Executes the workflow graph using a dynamic walker that supports:
   * - Concurrent execution of independent nodes (same in-degree frontier)
   * - Dead-edge tracking for conditional branching
   * - Resume from a paused state (resumeOutputs + resumeFromNode)
   *
   * When resumeFromNode is provided, nodes that completed before the pause are
   * considered already done and their outputs are taken from resumeOutputs.
   */
  private async executeGraphWalker(
    executionId: string,
    definition: any,
    agentId: string | undefined,
    userId: string | undefined,
    inputData: Record<string, any>,
    resumeOutputs?: Record<string, any>,
    resumeFromNode?: string,
    workflowDepth: number = 0,
  ): Promise<void> {
    const startTime = Date.now();
    const { nodes, edges } = definition;

    // ── Build graph structures ────────────────────────────────────────────
    // adjacency: source → [{ edgeId, target, sourceHandle }]
    const outgoing = new Map<
      string,
      Array<{ edgeId: string; target: string; sourceHandle?: string }>
    >();
    // incomingCount[node] = { live: number, dead: number, total: number }
    const incomingCount = new Map<
      string,
      { live: number; dead: number; total: number }
    >();

    for (const node of nodes) {
      outgoing.set(node.id, []);
      incomingCount.set(node.id, { live: 0, dead: 0, total: 0 });
    }
    for (const edge of edges) {
      outgoing.get(edge.source)?.push({
        edgeId: edge.id,
        target: edge.target,
        sourceHandle: edge.sourceHandle,
      });
      const cnt = incomingCount.get(edge.target)!;
      cnt.live++;
      cnt.total++;
    }

    const deadEdges = new Set<string>();
    const completedNodes = new Set<string>();
    const skippedNodes = new Set<string>();
    const nodeOutputs: Record<string, any> = { __input__: inputData };
    const nodeResults: Record<string, NodeExecutionResult> = {};

    // Restore state from a previous pause
    if (resumeOutputs) {
      Object.assign(nodeOutputs, resumeOutputs);
      // Mark nodes that already have outputs as completed
      for (const nodeId of Object.keys(resumeOutputs)) {
        if (nodeId !== '__input__') {
          completedNodes.add(nodeId);
          // Reduce live in-degree for their downstream nodes
          for (const { edgeId, target } of outgoing.get(nodeId) || []) {
            if (!deadEdges.has(edgeId)) {
              const cnt = incomingCount.get(target)!;
              cnt.live = Math.max(0, cnt.live - 1);
            }
          }
        }
      }
    }

    // Load persisted nodeResults if resuming
    if (resumeFromNode) {
      const existing = await this.db.query.workflowExecution.findFirst({
        where: (e) => eq(e.executionId, executionId),
      });
      if (existing?.nodeResults) {
        Object.assign(nodeResults, existing.nodeResults);
      }
    }

    try {
      let hasMore = true;
      while (hasMore) {
        // Find the current "frontier" — nodes ready to execute
        const frontier: string[] = [];
        const fullyDead: string[] = [];

        for (const node of nodes) {
          const nodeId: string = node.id;
          if (completedNodes.has(nodeId) || skippedNodes.has(nodeId)) continue;
          const cnt = incomingCount.get(nodeId)!;
          if (cnt.total > 0 && cnt.live === 0 && cnt.dead === cnt.total) {
            // All incoming edges are dead → skip this node
            fullyDead.push(nodeId);
          } else if (cnt.live === 0) {
            // No remaining live dependencies → ready
            frontier.push(nodeId);
          }
        }

        // Propagate skips for fully-dead nodes
        for (const nodeId of fullyDead) {
          if (!skippedNodes.has(nodeId)) {
            this.propagateSkip(
              nodeId,
              nodes,
              outgoing,
              incomingCount,
              deadEdges,
              skippedNodes,
            );
          }
        }

        if (frontier.length === 0) {
          hasMore = false;
          break;
        }

        // Update current node tracker in DB
        await this.db
          .update(schema.workflowExecution)
          .set({ currentNode: frontier.join(',') })
          .where(eq(schema.workflowExecution.executionId, executionId));

        // Execute all frontier nodes concurrently
        const results = await Promise.all(
          frontier.map((nodeId) => {
            const node = nodes.find((n: any) => n.id === nodeId);
            if (!node) {
              return Promise.resolve<NodeExecutionResult>({
                nodeId,
                status: 'skipped',
                error: 'Node definition not found',
                duration: 0,
              });
            }
            const isFirstNodeWithNoIncoming =
              !resumeFromNode && !edges.some((e: any) => e.target === nodeId);

            let nodeInputs = this.mapNodeInputs(
              nodeId,
              edges,
              nodeOutputs,
              node.config,
            );
            if (
              isFirstNodeWithNoIncoming &&
              Object.keys(nodeInputs).length === 0
            ) {
              nodeInputs = inputData;
            }

            return this.dispatchNode(
              {
                nodeId,
                nodeType: node.type || 'tool',
                toolId: node.toolId,
                toolName: node.toolName ?? node.config?.toolName,
                workflowId: definition.workflowId,
                inputs: nodeInputs,
                config: node.config,
                executionId,
              },
              agentId,
              userId,
              workflowDepth,
            );
          }),
        );

        // Process results
        let fatalError: Error | null = null;
        for (const result of results) {
          const resultNode = nodes.find((n: any) => n.id === result.nodeId);
          const lineage = this.workflowNodeLineage({
            executionId,
            workflowId: definition.workflowId,
            node: resultNode,
            result,
            agentId,
          });
          this.recordWorkflowEvent(executionId, {
            category:
              resultNode?.type === 'condition' ||
              resultNode?.type === 'human_approval'
                ? 'system'
                : 'tool',
            eventType: `workflow.node.${resultNode?.type ?? 'tool'}`,
            name:
              resultNode?.label ??
              resultNode?.toolName ??
              resultNode?.config?.toolName ??
              resultNode?.type ??
              result.nodeId,
            status:
              result.status === 'success'
                ? 'completed'
                : result.status === 'error'
                  ? 'failed'
                  : 'cancelled',
            spanId: `${executionId}:${result.nodeId}`,
            summary:
              result.status === 'success'
                ? `Workflow node ${result.nodeId} completed`
                : (result.error ??
                  `Workflow node ${result.nodeId} ${result.status}`),
            result: result.output ?? result.error,
            durationMs: result.duration,
            startedAt: new Date(Date.now() - result.duration),
            endedAt: new Date(),
            lineage,
            metadata: {
              workflow: lineage.workflow,
              nodeStatus: result.status,
            },
          });
          nodeResults[result.nodeId] = { ...result };
          // Additive: derive presentation envelopes for the results interpreter.
          if (result.status === 'success' && result.output !== undefined) {
            try {
              nodeResults[result.nodeId].value = normalizeToolOutput(
                result.output,
                resultNode?.config?.outputPresentation,
                resultNode?.label ?? resultNode?.config?.label,
              );
            } catch {
              // Never let presentation normalization break execution.
            }
          }
          completedNodes.add(result.nodeId);

          if (result.status === 'error') {
            const node = nodes.find((n: any) => n.id === result.nodeId);
            if (!node?.config?.continueOnError && !fatalError) {
              fatalError = new Error(
                `Node ${result.nodeId} failed: ${result.error}`,
              );
            }
            // Mark outgoing edges as dead on error (unless continueOnError)
            if (!node?.config?.continueOnError) {
              this.markOutgoingDead(
                result.nodeId,
                outgoing,
                incomingCount,
                deadEdges,
              );
            } else if (result.output !== undefined) {
              nodeOutputs[result.nodeId] = result.output;
              this.updateDownstreamLiveDegree(
                result.nodeId,
                outgoing,
                incomingCount,
                deadEdges,
              );
            }
          } else if (result.status === 'skipped') {
            skippedNodes.add(result.nodeId);
            this.markOutgoingDead(
              result.nodeId,
              outgoing,
              incomingCount,
              deadEdges,
            );
          } else {
            // success
            if (result.output !== undefined) {
              nodeOutputs[result.nodeId] = result.output;
            }

            // Handle condition nodes — mark non-taken branch dead
            const node = nodes.find((n: any) => n.id === result.nodeId);
            if (
              node?.type === 'condition' &&
              result.output?.result !== undefined
            ) {
              const taken = result.output.result ? 'true' : 'false';
              const notTaken = result.output.result ? 'false' : 'true';
              for (const { edgeId, target, sourceHandle } of outgoing.get(
                result.nodeId,
              ) || []) {
                if (sourceHandle === notTaken) {
                  deadEdges.add(edgeId);
                  const cnt = incomingCount.get(target)!;
                  cnt.live = Math.max(0, cnt.live - 1);
                  cnt.dead++;
                } else {
                  // live edge — update downstream
                  const cnt = incomingCount.get(target)!;
                  cnt.live = Math.max(0, cnt.live - 1);
                }
              }
            } else {
              this.updateDownstreamLiveDegree(
                result.nodeId,
                outgoing,
                incomingCount,
                deadEdges,
              );
            }
          }
        }

        // Persist progress
        await this.db
          .update(schema.workflowExecution)
          .set({ nodeResults: JSON.parse(JSON.stringify(nodeResults)) })
          .where(eq(schema.workflowExecution.executionId, executionId));

        if (fatalError) throw fatalError;
      }

      // All nodes processed — determine final output
      const finalOutput = this.getFinalOutput(
        [...completedNodes],
        nodeOutputs,
        definition,
      );
      const updateData: any = {
        status: 'completed',
        completedAt: new Date(),
        nodeResults: JSON.parse(JSON.stringify(nodeResults)),
        currentNode: null,
      };
      if (finalOutput !== undefined)
        updateData.outputData = JSON.parse(JSON.stringify(finalOutput));

      await this.db
        .update(schema.workflowExecution)
        .set(updateData)
        .where(eq(schema.workflowExecution.executionId, executionId));

      // Update workflow execution stats
      const completedWorkflowId =
        typeof definition.workflowId === 'string' && definition.workflowId
          ? definition.workflowId
          : undefined;
      const wf = completedWorkflowId
        ? await this.db.query.workflow.findFirst({
            where: (w) => eq(w.workflowId, completedWorkflowId),
          })
        : undefined;
      if (wf) {
        await this.db
          .update(schema.workflow)
          .set({
            executionCount: (wf.executionCount || 0) + 1,
            lastExecutedAt: new Date(),
          })
          .where(eq(schema.workflow.workflowId, wf.workflowId));
      }

      this.logger.log(
        `Workflow execution ${executionId} completed in ${Date.now() - startTime}ms ` +
          `(${completedNodes.size} node(s), ${skippedNodes.size} skipped)`,
      );
      this.finishWorkflowProvenance(executionId, 'completed', finalOutput);
    } catch (error: any) {
      if (error instanceof HumanApprovalPauseError) {
        // Persist pause state then stop — execution will resume via approveExecution()
        await this.persistApprovalPause(
          executionId,
          error.nodeId,
          error.approvalToken,
          nodeOutputs,
          nodeResults,
        );
        this.logger.log(
          `Workflow execution ${executionId} paused at node ${error.nodeId} awaiting approval`,
        );
        this.recordWorkflowEvent(executionId, {
          category: 'system',
          eventType: 'workflow.decision.awaiting_approval',
          name: 'Awaiting human approval',
          status: 'queued',
          summary: error.prompt ?? `Paused at node ${error.nodeId}`,
          lineage: {
            schemaVersion: 1,
            kind: 'decision',
            workflow: {
              workflowId: definition.workflowId,
              executionId,
              nodeId: error.nodeId,
              nodeType: 'human_approval',
            },
            decision: {
              type: 'human_approval',
              outcome: 'pending',
              alternatives: ['approve', 'reject'],
              approval: {
                requesterId: agentId,
                prompt: error.prompt,
              },
            },
          },
        });
        return;
      }
      await this.db
        .update(schema.workflowExecution)
        .set({
          status: 'failed',
          completedAt: new Date(),
          errorMessage: error.message,
          currentNode: null,
        })
        .where(eq(schema.workflowExecution.executionId, executionId));
      this.logger.error(
        `Workflow execution ${executionId} failed: ${error.message}`,
      );
      this.finishWorkflowProvenance(
        executionId,
        'failed',
        undefined,
        error.message,
      );
    }
  }

  private startWorkflowProvenance(input: {
    executionId: string;
    workflowId: string;
    workflowName?: string;
    workflowVersion?: string;
    definition: unknown;
    agentId?: string;
    sessionId?: string;
    userId?: string;
    inputData?: Record<string, any>;
    parentExecutionId?: string;
  }) {
    const traceId = randomUUID();
    const definitionHash = `sha256:${createHash('sha256')
      .update(JSON.stringify(input.definition ?? null))
      .digest('hex')}`;
    const started = this.provenance?.startRun({
      traceId,
      sessionId: input.sessionId,
      agentId: input.agentId,
      initiator: input.userId,
      provider: 'agent-commons',
      modelId: 'workflow-engine',
      scopeType: 'workflow',
      scopeId: input.executionId,
      input: input.inputData,
      metadata: {
        workflowId: input.workflowId,
        workflowName: input.workflowName,
        workflowVersion: input.workflowVersion,
        definitionHash,
        parentExecutionId: input.parentExecutionId,
      },
    });
    if (!started) return;
    this.workflowTraces.set(input.executionId, traceId);
    this.recordWorkflowEvent(input.executionId, {
      category: 'system',
      eventType: 'workflow.start',
      name: input.workflowName ?? 'Workflow execution',
      status: 'running',
      summary: `Started workflow ${input.workflowId}`,
      lineage: {
        schemaVersion: 1,
        kind: 'workflow',
        workflow: {
          workflowId: input.workflowId,
          executionId: input.executionId,
          version: input.workflowVersion,
          definitionHash,
          parentExecutionId: input.parentExecutionId,
        },
      },
    });
  }

  private ensureResumedWorkflowProvenance(execution: any, userId?: string) {
    if (this.workflowTraces.has(execution.executionId)) return;
    this.startWorkflowProvenance({
      executionId: execution.executionId,
      workflowId: execution.workflowId,
      workflowName: execution.workflow?.name,
      workflowVersion: execution.workflow?.version,
      definition: execution.workflow?.definition ?? {},
      agentId: execution.agentId ?? undefined,
      sessionId: execution.sessionId ?? undefined,
      userId,
      inputData: (execution.inputData as Record<string, any>) ?? {},
    });
  }

  private recordWorkflowEvent(
    executionId: string,
    event: Parameters<ProvenanceService['recordEvent']>[1],
  ) {
    const traceId = this.workflowTraces.get(executionId);
    if (traceId) this.provenance?.recordEvent(traceId, event);
  }

  private humanApprovalPrompt(
    definition: any,
    nodeId?: string,
  ): string | undefined {
    const node = Array.isArray(definition?.nodes)
      ? definition.nodes.find((candidate: any) => candidate?.id === nodeId)
      : undefined;
    const prompt =
      node?.data?.config?.prompt ?? node?.data?.prompt ?? node?.config?.prompt;
    return typeof prompt === 'string' ? prompt.slice(0, 2_000) : undefined;
  }

  private finishWorkflowProvenance(
    executionId: string,
    status: 'completed' | 'failed' | 'cancelled',
    output?: unknown,
    error?: string,
  ) {
    const traceId = this.workflowTraces.get(executionId);
    if (!traceId) return;
    this.provenance?.finishRun(traceId, { status, output, error });
    this.workflowTraces.delete(executionId);
  }

  private workflowNodeLineage(input: {
    executionId: string;
    workflowId: string;
    node: any;
    result: NodeExecutionResult;
    agentId?: string;
  }): ProvenanceLineageMetadata {
    const workflow = {
      workflowId: input.workflowId,
      executionId: input.executionId,
      nodeId: input.result.nodeId,
      nodeType: input.node?.type ?? 'tool',
    };
    if (input.node?.type === 'condition') {
      return {
        schemaVersion: 1,
        kind: 'decision',
        workflow,
        decision: {
          type: 'condition',
          outcome: Boolean(input.result.output?.result),
          rule: input.result.output?.expression,
          alternatives: ['true', 'false'],
        },
      };
    }
    if (input.node?.type === 'agent_processor') {
      const config = input.node.config ?? {};
      return {
        schemaVersion: 1,
        kind: 'delegation',
        workflow,
        delegation: {
          fromAgentId: input.agentId,
          toAgentId: config.agentId ?? input.agentId ?? 'unknown',
          role: config.role ?? 'specialist',
          architecture: config.architecture ?? 'sequential',
          handoffPolicy: config.handoffPolicy ?? 'on_success',
          contextPolicy: config.contextPolicy ?? 'shared',
        },
      };
    }
    return {
      schemaVersion: 1,
      kind: 'workflow',
      tool:
        input.node?.toolName || input.node?.config?.toolName
          ? { name: input.node.toolName ?? input.node.config.toolName }
          : undefined,
      workflow,
    };
  }

  // ── Node dispatch ──────────────────────────────────────────────────────────

  private async dispatchNode(
    context: NodeExecutionContext,
    agentId: string | undefined,
    userId?: string,
    workflowDepth: number = 0,
  ): Promise<NodeExecutionResult> {
    const startTime = Date.now();
    const duration = () => Date.now() - startTime;

    try {
      const { nodeId, nodeType, inputs, config } = context;
      this.logger.debug(`Dispatching node ${nodeId} (type=${nodeType})`);

      switch (nodeType) {
        case 'input':
          return {
            nodeId,
            status: 'success',
            output: inputs,
            duration: duration(),
          };

        case 'output':
          return {
            nodeId,
            status: 'success',
            output: inputs,
            duration: duration(),
          };

        case 'condition':
          return await this.executeConditionNode(
            nodeId,
            inputs,
            config,
            duration,
          );

        case 'transform':
          return await this.executeTransformNode(
            nodeId,
            inputs,
            config,
            duration,
          );

        case 'loop':
          return await this.executeLoopNode(
            nodeId,
            inputs,
            config,
            agentId,
            userId,
            duration,
          );

        case 'agent_processor':
          return await this.executeAgentProcessorNode(
            nodeId,
            inputs,
            config,
            agentId,
            userId,
            context.executionId,
            duration,
          );

        case 'workflow':
          return await this.executeWorkflowNode(
            context,
            agentId,
            userId,
            workflowDepth,
            duration,
          );

        case 'human_approval':
          return await this.executeHumanApprovalNode(
            nodeId,
            inputs,
            config,
            duration,
          );

        case 'tool':
        default:
          return await this.executeToolNode(context, agentId, userId, duration);
      }
    } catch (error: any) {
      if (error instanceof HumanApprovalPauseError) throw error;
      this.logger.error(
        `Node ${context.nodeId} dispatch failed: ${error.message}`,
      );
      return {
        nodeId: context.nodeId,
        status: 'error',
        error: error.message,
        duration: duration(),
      };
    }
  }

  private async executeConditionNode(
    nodeId: string,
    inputs: Record<string, any>,
    config: Record<string, any> | undefined,
    duration: () => number,
  ): Promise<NodeExecutionResult> {
    const expression: string = config?.expression;
    if (!expression) {
      return {
        nodeId,
        status: 'error',
        error: 'condition node requires config.expression',
        duration: duration(),
      };
    }
    try {
      const sandbox = { ...inputs, __result__: undefined };
      vm.runInNewContext(`__result__ = !!(${expression})`, sandbox, {
        timeout: 1000,
      });
      const result = Boolean(sandbox.__result__);
      this.logger.debug(
        `Condition node ${nodeId}: "${expression}" → ${result}`,
      );
      return {
        nodeId,
        status: 'success',
        output: { result, expression, inputs },
        duration: duration(),
      };
    } catch (e: any) {
      const err = new WorkflowNodeError({
        nodeId,
        nodeType: 'condition',
        message: `Condition evaluation failed: ${e.message}`,
        retryable: false,
        cause: e,
      });
      return {
        nodeId,
        status: 'error',
        error: err.message,
        duration: duration(),
      };
    }
  }

  private async executeTransformNode(
    nodeId: string,
    inputs: Record<string, any>,
    config: Record<string, any> | undefined,
    duration: () => number,
  ): Promise<NodeExecutionResult> {
    const mapping: Record<string, string> = config?.mapping;
    if (!mapping) {
      // No mapping — pass through
      return {
        nodeId,
        status: 'success',
        output: inputs,
        duration: duration(),
      };
    }
    const output: Record<string, any> = {};
    for (const [targetField, sourcePath] of Object.entries(mapping)) {
      output[targetField] = this.getNestedValue(inputs, sourcePath);
    }
    // Merge with static values from config if present
    if (config?.static) {
      Object.assign(output, config.static);
    }
    return { nodeId, status: 'success', output, duration: duration() };
  }

  private async executeLoopNode(
    nodeId: string,
    inputs: Record<string, any>,
    config: Record<string, any> | undefined,
    agentId: string | undefined,
    userId: string | undefined,
    duration: () => number,
  ): Promise<NodeExecutionResult> {
    const iterations: number = config?.iterations ?? 1;
    const toolId: string | undefined = config?.toolId;
    const itemsPath: string | undefined = config?.itemsPath;

    // If itemsPath is set, iterate over an array; otherwise repeat `iterations` times
    const items: any[] = itemsPath
      ? (this.getNestedValue(inputs, itemsPath) ?? [])
      : Array.from({ length: iterations }, (_, i) => ({
          ...inputs,
          __loopIndex__: i,
        }));

    const results: any[] = [];
    for (const item of items) {
      if (toolId) {
        let tool: any = isUuid(toolId)
          ? await this.db.query.tool.findFirst({
              where: (t: any) => eq(t.toolId, toolId),
            })
          : null;
        if (!tool) {
          const staticTool = this.toolService
            .getStaticTools()
            .find((t) => t.toolId === toolId);
          if (staticTool)
            tool = {
              ...staticTool,
              owner: null,
              version: '1.0.0',
              createdAt: new Date(),
              updatedAt: new Date(),
              tags: ['platform', 'static'],
            };
        }
        if (tool) {
          const result = await this.invokeTool(tool, item, agentId, userId);
          results.push(result);
        }
      } else {
        results.push(item);
      }
    }

    return {
      nodeId,
      status: 'success',
      output: { results, count: results.length },
      duration: duration(),
    };
  }

  private async executeAgentProcessorNode(
    nodeId: string,
    inputs: Record<string, any>,
    config: Record<string, any> | undefined,
    agentId: string | undefined,
    userId: string | undefined,
    executionId: string | undefined,
    duration: () => number,
  ): Promise<NodeExecutionResult> {
    const targetAgentId: string | undefined = config?.agentId ?? agentId;
    if (!targetAgentId) {
      return {
        nodeId,
        status: 'error',
        error:
          'agent_processor node requires agentId in config or workflow context',
        duration: duration(),
      };
    }

    const baseInstruction: string = config?.prompt
      ? this.interpolateTemplate(config.prompt, inputs)
      : 'Analyze and process the provided data, then return a clear, structured result.';
    const coordination = {
      architecture: config?.architecture ?? 'sequential',
      role: config?.role ?? 'specialist',
      reportsTo: config?.reportsTo,
      peerNodeIds: config?.peerNodeIds ?? [],
      handoffPolicy: config?.handoffPolicy ?? 'on_success',
      contextPolicy: config?.contextPolicy ?? 'shared',
      sessionPolicy: config?.sessionPolicy ?? 'workflow',
      checkIn: config?.checkIn ?? 'after_step',
    };
    const instruction = `${baseInstruction}\n\nWorkflow coordination contract:\n${JSON.stringify(
      coordination,
      null,
      2,
    )}\nComplete only your assigned role. Return a structured result suitable for the next handoff; do not expose private chain-of-thought.`;

    try {
      const agent = await this.agentService.getAgent({
        agentId: targetAgentId,
      });
      if (!agent) {
        return {
          nodeId,
          status: 'error',
          error: `Agent ${targetAgentId} not found`,
          duration: duration(),
        };
      }

      const runtimeType = normalizeRuntimeType(agent.runtimeType);
      const rawOutput =
        runtimeType === 'native'
          ? await this.commonToolService.processWithinWorkflow({
              instruction,
              data: inputs,
              sessionId:
                coordination.sessionPolicy === 'new_each_run'
                  ? ''
                  : coordination.sessionPolicy === 'agent'
                    ? `workflow:${executionId ?? nodeId}:agent:${targetAgentId}`
                    : `workflow:${executionId ?? nodeId}`,
              agentId: targetAgentId,
              maxTokens: config?.maxTokens,
              workflowDepth: 1,
            })
          : await this.executeExternalRuntimeNode({
              agentId: targetAgentId,
              initiator:
                userId || agent.ownerUserId || agent.owner || targetAgentId,
              instruction,
              inputs,
            });
      const output =
        rawOutput && typeof rawOutput === 'object' && !Array.isArray(rawOutput)
          ? { ...rawOutput, _coordination: coordination }
          : { result: rawOutput, _coordination: coordination };
      return { nodeId, status: 'success', output, duration: duration() };
    } catch (e: any) {
      const err = new AgentProcessorError({
        nodeId,
        agentId: targetAgentId,
        message: `Agent processor failed: ${e.message}`,
        cause: e,
      });
      this.logger.error(
        `Agent processor node ${nodeId} (agent=${targetAgentId}) failed [retryable=${err.retryable}]: ${err.message}`,
      );
      return {
        nodeId,
        status: 'error',
        error: err.message,
        duration: duration(),
      };
    }
  }

  private async executeExternalRuntimeNode(args: {
    agentId: string;
    initiator: string;
    instruction: string;
    inputs: Record<string, any>;
  }) {
    const event = await lastValueFrom(
      this.externalRuntime.runAgent({
        agentId: args.agentId,
        initiator: args.initiator,
        stream: false,
        messages: [
          {
            role: 'user',
            content: `${args.instruction}\n\nData to process:\n${JSON.stringify(args.inputs, null, 2)}\n\nProvide a clear, structured result.`,
          },
        ],
      }),
    );
    if (event?.type === 'error')
      throw new Error(event.message || 'External runtime failed');
    const result = event?.payload?.content;
    if (typeof result !== 'string' || !result.trim()) {
      throw new Error('External runtime returned no workflow output');
    }
    return {
      result,
      processed: true,
      runtimeType: event.payload?.metadata?.runtimeType,
    };
  }

  private async executeWorkflowNode(
    context: NodeExecutionContext,
    agentId: string | undefined,
    userId: string | undefined,
    workflowDepth: number,
    duration: () => number,
  ): Promise<NodeExecutionResult> {
    const targetWorkflowId: string | undefined =
      context.config?.workflowId ?? context.toolId;

    if (!targetWorkflowId) {
      return {
        nodeId: context.nodeId,
        status: 'error',
        error: 'workflow node requires config.workflowId',
        duration: duration(),
      };
    }

    if (targetWorkflowId === context.workflowId) {
      return {
        nodeId: context.nodeId,
        status: 'error',
        error: 'workflow node cannot call its own workflow',
        duration: duration(),
      };
    }

    if (workflowDepth >= 2) {
      return {
        nodeId: context.nodeId,
        status: 'error',
        error: 'nested workflow depth limit exceeded',
        duration: duration(),
      };
    }

    try {
      const executionId = await this.executeWorkflow({
        workflowId: targetWorkflowId,
        agentId,
        inputData: context.inputs,
        userId,
        workflowDepth: workflowDepth + 1,
      });

      const timeoutMs = context.config?.timeoutMs ?? 60_000;
      const startedAt = Date.now();

      while (Date.now() - startedAt < timeoutMs) {
        const execution = await this.getExecutionStatus(executionId);
        if (execution.status === 'completed') {
          return {
            nodeId: context.nodeId,
            status: 'success',
            output: {
              executionId,
              workflowId: targetWorkflowId,
              status: execution.status,
              result: execution.outputData,
            },
            duration: duration(),
          };
        }

        if (execution.status === 'failed' || execution.status === 'cancelled') {
          return {
            nodeId: context.nodeId,
            status: 'error',
            error:
              execution.errorMessage ?? `Workflow ${targetWorkflowId} failed`,
            duration: duration(),
          };
        }

        if (execution.status === 'awaiting_approval') {
          return {
            nodeId: context.nodeId,
            status: 'success',
            output: {
              executionId,
              workflowId: targetWorkflowId,
              status: execution.status,
              pausedAtNode: execution.pausedAtNode,
              approvalToken: execution.approvalToken,
            },
            duration: duration(),
          };
        }

        await new Promise((resolve) => setTimeout(resolve, 500));
      }

      return {
        nodeId: context.nodeId,
        status: 'success',
        output: {
          executionId,
          workflowId: targetWorkflowId,
          status: 'running',
          message: 'Nested workflow is still running',
        },
        duration: duration(),
      };
    } catch (e: any) {
      return {
        nodeId: context.nodeId,
        status: 'error',
        error: `Workflow node failed: ${e.message}`,
        duration: duration(),
      };
    }
  }

  private async executeHumanApprovalNode(
    nodeId: string,
    inputs: Record<string, any>,
    config: Record<string, any> | undefined,
    duration: () => number,
  ): Promise<NodeExecutionResult> {
    // Generate a cryptographically random approval token
    const approvalToken = randomBytes(32).toString('hex');
    const prompt: string = config?.prompt
      ? this.interpolateTemplate(config.prompt, inputs)
      : 'Please review and approve';

    // The caller (executeGraphWalker) catches HumanApprovalPauseError and persists state
    throw new HumanApprovalPauseError(nodeId, approvalToken, prompt);
  }

  private async executeToolNode(
    context: NodeExecutionContext,
    agentId: string | undefined,
    userId?: string,
    duration?: () => number,
  ): Promise<NodeExecutionResult> {
    const startTime = Date.now();
    const dur = duration ?? (() => Date.now() - startTime);

    let tool: any = null;
    try {
      // Only a UUID can match the uuid toolId column. App-integration ids
      // ("service:op") are resolved by toolName further down.
      tool = isUuid(context.toolId)
        ? await this.db.query.tool.findFirst({
            where: (t: any) => eq(t.toolId, context.toolId!),
          })
        : null;

      if (!tool && context.toolId) {
        const staticTool = this.toolService
          .getStaticTools()
          .find((t) => t.toolId === context.toolId);
        if (staticTool) {
          tool = {
            ...staticTool,
            owner: null,
            version: '1.0.0',
            createdAt: new Date(),
            updatedAt: new Date(),
            tags: ['platform', 'static'],
          };
        }
      }
      // App-integration nodes (Gmail, Calendar, GitHub, …) carry a client-side
      // "service:op" toolId that has no row, but their toolName maps to a real
      // DB tool (with an OAuth apiSpec). Resolve those — and any node that only
      // supplied a toolName — by name, exactly like the agent runtime does.
      if (
        !tool &&
        (context.toolName || isAppIntegrationToolId(context.toolId))
      ) {
        const lookupName = context.toolName ?? context.toolId!;
        try {
          tool = await this.toolService.getToolByName(lookupName);
        } catch {
          tool = null;
        }
      }
      if (!tool) {
        return {
          nodeId: context.nodeId,
          status: 'error',
          error: `Tool ${context.toolName ?? context.toolId} not found`,
          duration: dur(),
        };
      }
      const output = await this.invokeTool(
        tool,
        context.inputs,
        agentId,
        userId,
      );
      return {
        nodeId: context.nodeId,
        status: 'success',
        output,
        duration: dur(),
      };
    } catch (error: any) {
      const err = new ToolExecutionError({
        toolName: tool?.name ?? context.toolId ?? 'unknown',
        toolId: context.toolId,
        nodeId: context.nodeId,
        message: error.message,
        statusCode: error.response?.statusCode ?? error.statusCode,
        cause: error,
      });
      this.logger.error(
        `Tool node ${context.nodeId} (${err.toolName}) failed [retryable=${err.retryable}]: ${err.message}`,
      );
      return {
        nodeId: context.nodeId,
        status: 'error',
        error: err.message,
        duration: dur(),
      };
    }
  }

  // ── Graph helpers ──────────────────────────────────────────────────────────

  /** Decrement live in-degree for all live outgoing edges of a completed node. */
  private updateDownstreamLiveDegree(
    nodeId: string,
    outgoing: Map<
      string,
      Array<{ edgeId: string; target: string; sourceHandle?: string }>
    >,
    incomingCount: Map<string, { live: number; dead: number; total: number }>,
    deadEdges: Set<string>,
  ): void {
    for (const { edgeId, target } of outgoing.get(nodeId) || []) {
      if (!deadEdges.has(edgeId)) {
        const cnt = incomingCount.get(target)!;
        cnt.live = Math.max(0, cnt.live - 1);
      }
    }
  }

  /** Mark all outgoing edges of a failed/skipped node as dead. */
  private markOutgoingDead(
    nodeId: string,
    outgoing: Map<
      string,
      Array<{ edgeId: string; target: string; sourceHandle?: string }>
    >,
    incomingCount: Map<string, { live: number; dead: number; total: number }>,
    deadEdges: Set<string>,
  ): void {
    for (const { edgeId, target } of outgoing.get(nodeId) || []) {
      if (!deadEdges.has(edgeId)) {
        deadEdges.add(edgeId);
        const cnt = incomingCount.get(target)!;
        cnt.live = Math.max(0, cnt.live - 1);
        cnt.dead++;
      }
    }
  }

  /** Recursively mark a node as skipped and propagate deadness to its children. */
  private propagateSkip(
    nodeId: string,
    nodes: any[],
    outgoing: Map<
      string,
      Array<{ edgeId: string; target: string; sourceHandle?: string }>
    >,
    incomingCount: Map<string, { live: number; dead: number; total: number }>,
    deadEdges: Set<string>,
    skippedNodes: Set<string>,
  ): void {
    if (skippedNodes.has(nodeId)) return;
    skippedNodes.add(nodeId);
    for (const { edgeId, target } of outgoing.get(nodeId) || []) {
      if (!deadEdges.has(edgeId)) {
        deadEdges.add(edgeId);
        const cnt = incomingCount.get(target)!;
        cnt.live = Math.max(0, cnt.live - 1);
        cnt.dead++;
        if (cnt.live === 0 && cnt.dead === cnt.total) {
          this.propagateSkip(
            target,
            nodes,
            outgoing,
            incomingCount,
            deadEdges,
            skippedNodes,
          );
        }
      }
    }
  }

  // ── Tool invocation ────────────────────────────────────────────────────────

  private async invokeTool(
    tool: any,
    inputs: Record<string, any>,
    agentId: string | undefined,
    userId?: string,
    workflowDepth: number = 1,
  ): Promise<any> {
    const functionName = tool.name;
    const metadata: any = { agentId, sessionId: undefined, spaceId: undefined };
    // Phase 10: wallet key injection removed — tools use WalletService if they need signing
    const {
      agentId: _,
      privateKey: __,
      sessionId: ___,
      spaceId: ____,
      ...cleanInputs
    } = inputs;
    this.logger.log(`Invoking tool: ${functionName}`);

    if (tool.apiSpec) {
      if (tool.apiSpec.authType === 'oauth2') {
        if (!userId || !isPlatformConnector(tool)) throw new Error('A platform connector and a signed-in user are required.');
        if (agentId) {
          const assignment = await this.db.query.agentTool.findFirst({
            where: (t) => and(eq(t.agentId, agentId), eq(t.toolId, tool.toolId), eq(t.isEnabled, true)),
          });
          if (!assignment || agentApproval(assignment, tool.apiSpec) !== 'automatic') {
            throw new Error('This action requires approval in a private chat or is disabled.');
          }
          const agent = await this.db.query.agent.findFirst({ where: (a) => eq(a.agentId, agentId) });
          if ((agent?.ownerUserId || agent?.owner)?.toLowerCase() !== userId.toLowerCase()) {
            throw new Error('Only the agent owner can use connected accounts.');
          }
          return this.toolInvocation.invokeDynamicTool(tool.apiSpec, cleanInputs, { sessionInitiator: userId, approved: true });
        }
      }
      return this.toolInvocation.invokeDynamicTool(tool.apiSpec, cleanInputs, { sessionInitiator: userId });
    }

    const staticService = [
      this.commonToolService,
      this.ethereumToolService,
    ].find((service) => typeof (service as any)[functionName] === 'function');
    if (staticService) {
      if (functionName === 'processWithinWorkflow') {
        return await (staticService as any)[functionName](
          { ...cleanInputs, workflowDepth },
          metadata,
        );
      }
      // @ts-expect-error runtime dispatch
      return await staticService[functionName](cleanInputs, metadata);
    }

    throw new Error(
      `No static, dynamic, or resource-based implementation found for tool "${functionName}"`,
    );
  }

  // ── Input mapping ──────────────────────────────────────────────────────────

  private mapNodeInputs(
    nodeId: string,
    edges: any[],
    nodeOutputs: Record<string, any>,
    config?: Record<string, any>,
  ): Record<string, any> {
    const inputs: Record<string, any> = {};
    for (const edge of edges.filter((e) => e.target === nodeId)) {
      const src = nodeOutputs[edge.source];
      if (src === undefined) continue;
      if (edge.mapping) {
        for (const [sf, tf] of Object.entries(edge.mapping) as [
          string,
          string,
        ][]) {
          const v = this.getMappedSourceValue(src, sf);
          if (v !== undefined) {
            const targetType = edge.targetTypes?.[tf];
            this.setNestedValue(
              inputs,
              tf,
              this.coerceWorkflowValue(v, targetType, sf, tf),
            );
          }
        }
      } else if (edge.sourceHandle && edge.targetHandle) {
        const v = this.getMappedSourceValue(src, edge.sourceHandle);
        if (v !== undefined) {
          const targetType = edge.targetTypes?.[edge.targetHandle];
          this.setNestedValue(
            inputs,
            edge.targetHandle,
            this.coerceWorkflowValue(
              v,
              targetType,
              edge.sourceHandle,
              edge.targetHandle,
            ),
          );
        }
      } else {
        Object.assign(inputs, src);
      }
    }
    if (config) {
      const {
        expression,
        mapping,
        iterations,
        itemsPath,
        prompt,
        agentId,
        toolId,
        inputPorts,
        outputPorts,
        architecture,
        role,
        reportsTo,
        peerNodeIds,
        handoffPolicy,
        contextPolicy,
        sessionPolicy,
        checkIn,
        continueOnError,
        agentAvatar,
        ...rest
      } = config;
      Object.assign(inputs, rest);
    }
    return inputs;
  }

  private getNestedValue(obj: any, path: string): any {
    if (!path) return obj;
    return path.split('.').reduce((acc, part) => acc?.[part], obj);
  }

  private getMappedSourceValue(source: any, path: string): any {
    if (!path || path === 'result') return source?.result ?? source;
    const direct = this.getNestedValue(source, path);
    if (direct !== undefined) return direct;
    // Tool return schemas conventionally name their root `result`, while tool
    // implementations return the root object directly. Support both shapes.
    return path.startsWith('result.')
      ? this.getNestedValue(source, path.slice('result.'.length))
      : undefined;
  }

  private setNestedValue(
    target: Record<string, any>,
    path: string,
    value: any,
  ) {
    const parts = path.split('.').filter(Boolean);
    if (!parts.length) return;
    let cursor: Record<string, any> = target;
    for (const part of parts.slice(0, -1)) {
      if (
        !cursor[part] ||
        typeof cursor[part] !== 'object' ||
        Array.isArray(cursor[part])
      ) {
        cursor[part] = {};
      }
      cursor = cursor[part];
    }
    cursor[parts[parts.length - 1]] = value;
  }

  private coerceWorkflowValue(
    value: any,
    targetType: string | undefined,
    sourcePath: string,
    targetPath: string,
  ): any {
    if (!targetType || targetType === 'any' || value == null) return value;
    try {
      switch (targetType) {
        case 'string':
        case 'text':
        case 'url':
        case 'base64':
          return typeof value === 'object'
            ? JSON.stringify(value)
            : String(value);
        case 'number':
        case 'integer': {
          const number = Number(value);
          if (!Number.isFinite(number)) throw new Error('value is not numeric');
          return targetType === 'integer' ? Math.trunc(number) : number;
        }
        case 'boolean':
          if (typeof value === 'string') {
            if (value.toLowerCase() === 'true') return true;
            if (value.toLowerCase() === 'false') return false;
          }
          return Boolean(value);
        case 'object': {
          const parsed = typeof value === 'string' ? JSON.parse(value) : value;
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('value is not an object');
          }
          return parsed;
        }
        case 'array': {
          const parsed = typeof value === 'string' ? JSON.parse(value) : value;
          if (!Array.isArray(parsed)) throw new Error('value is not an array');
          return parsed;
        }
        default:
          return value;
      }
    } catch (error: any) {
      throw new Error(
        `Could not map ${sourcePath} to ${targetPath} as ${targetType}: ${error.message}`,
      );
    }
  }

  private getFinalOutput(
    completedNodes: string[],
    nodeOutputs: Record<string, any>,
    definition: any,
  ): any {
    if (definition.outputMapping) {
      const output: Record<string, any> = {};
      for (const [key, nodePath] of Object.entries(definition.outputMapping)) {
        const [nodeId, ...fp] = (nodePath as string).split('.');
        const nodeOutput = nodeOutputs[nodeId];
        if (nodeOutput)
          output[key] = fp.length
            ? this.getNestedValue(nodeOutput, fp.join('.'))
            : nodeOutput;
      }
      return output;
    }
    // Return output of last completed node (excluding __input__)
    const last = completedNodes[completedNodes.length - 1];
    return last ? nodeOutputs[last] : undefined;
  }

  private interpolateTemplate(
    template: string,
    context: Record<string, any>,
  ): string {
    return template.replace(/\{\{(.+?)\}\}/g, (_, path) => {
      const val = this.getNestedValue(context, path.trim());
      return val !== undefined ? String(val) : `{{${path}}}`;
    });
  }

  // ── Public query methods ───────────────────────────────────────────────────

  async getExecutionStatus(executionId: string, workflowId?: string) {
    const execution = await this.db.query.workflowExecution.findFirst({
      where: (e: any) => eq(e.executionId, executionId),
      with: { workflow: true, agent: true },
    });
    if (!execution) throw new Error(`Execution ${executionId} not found`);
    if (workflowId && execution.workflowId !== workflowId) {
      throw new Error(
        `Execution ${executionId} does not belong to workflow ${workflowId}`,
      );
    }
    return execution;
  }

  async cancelExecution(executionId: string, workflowId?: string) {
    if (workflowId) await this.getExecutionStatus(executionId, workflowId);
    const [updated] = await this.db
      .update(schema.workflowExecution)
      .set({ status: 'cancelled', completedAt: new Date() })
      .where(eq(schema.workflowExecution.executionId, executionId))
      .returning();
    if (!updated) throw new Error(`Execution ${executionId} not found`);
    this.logger.log(`Cancelled workflow execution ${executionId}`);
    return { success: true };
  }

  async listExecutions(workflowId: string, limit = 50) {
    return this.db.query.workflowExecution.findMany({
      where: (e: any) => eq(e.workflowId, workflowId),
      limit,
      orderBy: (e: any, { desc }: any) => [desc(e.createdAt)],
    });
  }

  /**
   * Persist the paused execution state before throwing HumanApprovalPauseError.
   * Called by executeGraphWalker just before re-throwing the pause signal.
   */
  async persistApprovalPause(
    executionId: string,
    nodeId: string,
    approvalToken: string,
    nodeOutputs: Record<string, any>,
    nodeResults: Record<string, NodeExecutionResult>,
  ): Promise<void> {
    await this.db
      .update(schema.workflowExecution)
      .set({
        status: 'awaiting_approval',
        approvalToken,
        pausedAtNode: nodeId,
        pausedNodeOutputs: JSON.parse(JSON.stringify(nodeOutputs)),
        nodeResults: JSON.parse(JSON.stringify(nodeResults)),
        currentNode: nodeId,
      })
      .where(eq(schema.workflowExecution.executionId, executionId));
  }
}
