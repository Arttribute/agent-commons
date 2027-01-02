import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { and, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { v4 as uuidv4 } from 'uuid';
import * as schema from '#/models/schema';
import { agentRunProgress } from '~/agent/run-progress';
import { ComputerService } from '~/computer';
import { DatabaseService } from '~/modules/database/database.service';
import { CodeProjectBuilder } from './code-project.builder';
import { CodeProjectStorage } from './code-project.storage';
import type {
  BrowserCheckAction,
  BrowserCheckCapability,
  BrowserCheckSurface,
  CodeProjectFileInput,
} from './code-project.types';
import { CodeProjectVerifier, type BrowserStep } from './code-project.verifier';
import { OAuthTokenInjectionService } from '~/oauth/oauth-token-injection.service';
import { isBinarySiteFile, decodeSiteFile } from './site-files';
import { verificationCoversManifest } from '~/ui-plugin/ui-plugin.policy';

const MAX_FILES = 80;
const MAX_FILE_BYTES = 250_000;
const MAX_PROJECT_BYTES = 6_000_000;

// Passed separately from model-authored arguments. A canvas grant covers
// source reads and draft changes only, never deployments or exports.
type ViewedCode = { ownerId: string; itemId: string };

@Injectable()
export class CodeProjectService {
  constructor(
    private readonly db: DatabaseService,
    private readonly builder: CodeProjectBuilder,
    private readonly storage: CodeProjectStorage,
    private readonly verifier: CodeProjectVerifier,
    private readonly computers: ComputerService,
    private readonly oauthTokens: OAuthTokenInjectionService,
  ) {}

  async create(args: {
    agentId: string;
    sessionId?: string;
    name: string;
    description?: string;
    files?: CodeProjectFileInput[];
    runId?: string;
    toolCallId?: string;
  }) {
    const agent = await this.assertAgent(args.agentId);
    const name = args.name.trim().slice(0, 100);
    if (!name) throw new BadRequestException('name is required');
    const projectId = uuidv4();
    const slug = `${slugify(name)}-${projectId.slice(0, 8)}`;
    const ownerUserId = agent.ownerUserId ?? agent.owner;
    if (!ownerUserId)
      throw new BadRequestException('A verified project owner is required');
    const files = validateFiles(
      args.files?.length ? args.files : starterFiles(name),
    );
    const contents = files.map((file) => file.content).join('\n');

    await this.db.transaction(async (tx) => {
      const [libraryItem] = await tx
        .insert(schema.libraryItem)
        .values({
          ownerUserId,
          workspaceId: agent.workspaceId,
          sourceAgentId: args.agentId,
          sourceSessionId: args.sessionId,
          kind: 'app',
          name,
          description: args.description?.trim().slice(0, 1_000),
          mimeType: 'application/vnd.agent-commons.nextjs-project',
          sizeBytes: Buffer.byteLength(contents),
          sha256: checksum(contents || projectId),
          source: 'code_project',
          textPreview: contents.slice(0, 2_000),
          extractedTextChars: contents.length,
          metadata: {
            projectId,
            framework: 'nextjs',
            provenance: {
              schema: 'https://provenancekit.com/context/v2',
              traceId: args.runId ?? null,
              contentHash: `sha256:${checksum(contents || projectId)}`,
              capture: 'eager',
            },
          },
        })
        .returning();
      await tx.insert(schema.codeProject).values({
        projectId,
        agentId: args.agentId,
        sessionId: args.sessionId,
        ownerUserId,
        workspaceId: agent.workspaceId,
        name,
        slug,
        description: args.description?.trim().slice(0, 1_000),
        framework: 'nextjs',
        entryFile: 'app/page.tsx',
        libraryItemId: libraryItem.itemId,
      });
      await tx.insert(schema.libraryLink).values([
        {
          itemId: libraryItem.itemId,
          scopeType: 'code_project',
          scopeId: projectId,
        },
        {
          itemId: libraryItem.itemId,
          scopeType: 'agent',
          scopeId: args.agentId,
        },
        ...(args.sessionId
          ? [
              {
                itemId: libraryItem.itemId,
                scopeType: 'session',
                scopeId: args.sessionId,
              },
            ]
          : []),
        ...(args.runId
          ? [
              {
                itemId: libraryItem.itemId,
                scopeType: 'provenance_trace',
                scopeId: args.runId,
              },
            ]
          : []),
      ]);
      await tx.insert(schema.codeProjectFile).values(
        files.map((file) => ({
          projectId,
          path: file.path,
          content: file.content,
          mimeType: mimeTypeFor(file.path),
          sizeBytes: Buffer.byteLength(file.content),
          checksum: checksum(file.content),
        })),
      );
      await tx.insert(schema.libraryAuditEvent).values({
        itemId: libraryItem.itemId,
        actorType: 'agent',
        actorId: args.agentId,
        action: 'created',
        metadata: {
          traceId: args.runId ?? null,
          contentHash: `sha256:${checksum(contents || projectId)}`,
        },
      });
    });
    this.emit(
      args.runId,
      'completed',
      'Code project created',
      {
        projectId,
        toolCallId: args.toolCallId,
        paths: files.map((f) => f.path),
      },
      'createCodeProject',
    );
    return this.get(args.agentId, projectId);
  }

  async list(agentId: string) {
    await this.assertAgent(agentId);
    const projects = await this.db.query.codeProject.findMany({
      where: (table) => eq(table.agentId, agentId),
      orderBy: (table) => desc(table.updatedAt),
    });
    return Promise.all(
      projects.map((project) => this.toPublicProject(project)),
    );
  }

  async exportToGitHub(args: {
    agentId: string;
    projectId: string;
    repositoryName?: string;
    private?: boolean;
  }) {
    const project = await this.assertProject(args.agentId, args.projectId);
    const ownerId = project.ownerUserId;
    if (!ownerId) throw new BadRequestException('Project owner is required');
    const connection = await this.oauthTokens.resolveOAuthConnection({
      providerKey: 'github',
      sessionInitiator: ownerId,
    });
    if (!connection?.scopes?.includes('repo')) {
      throw new BadRequestException('Connect GitHub with repository access before exporting this app');
    }
    const token = await this.oauthTokens.getFreshAccessToken(
      connection.connectionId,
    );
    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Agent-Commons',
      'Content-Type': 'application/json',
    };
    let fullName: string;
    let repositoryUrl = project.repositoryUrl;
    if (!repositoryUrl) {
      const repositoryName = slugify(args.repositoryName || project.name).slice(
        0,
        100,
      );
      const created = await fetch('https://api.github.com/user/repos', {
        redirect: 'error',
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: repositoryName,
          private: args.private !== false,
          description:
            project.description || `Next.js app created with Agent Commons`,
          auto_init: false,
        }),
      });
      const payload = (await created.json()) as any;
      if (!created.ok)
        throw new BadRequestException(
          payload?.message || 'GitHub repository creation failed',
        );
      fullName = payload.full_name;
      repositoryUrl = payload.html_url;
    } else {
      const parsed = new URL(repositoryUrl);
      fullName = parsed.pathname
        .replace(/^\/+|\/+$/g, '')
        .replace(/\.git$/, '');
    }
    const files = await this.db.query.codeProjectFile.findMany({
      where: (table) => eq(table.projectId, args.projectId),
    });
    for (const file of files) {
      const endpoint = `https://api.github.com/repos/${fullName}/contents/${file.path.split('/').map(encodeURIComponent).join('/')}`;
      const existing = await fetch(endpoint, { headers, redirect: 'error' }).then(
        async (response) =>
          response.ok ? (response.json() as Promise<any>) : null,
      );
      const response = await fetch(endpoint, {
        redirect: 'error',
        method: 'PUT',
        headers,
        body: JSON.stringify({
          message: `Update ${file.path} from Agent Commons`,
          content: isBinarySiteFile(file.path)
            ? file.content.slice(7)
            : Buffer.from(file.content).toString('base64'),
          sha: existing?.sha,
        }),
      });
      if (!response.ok) {
        const payload = (await response.json()) as any;
        throw new BadRequestException(
          payload?.message || `Could not push ${file.path}`,
        );
      }
    }
    await this.db
      .update(schema.codeProject)
      .set({ repositoryUrl, updatedAt: new Date() })
      .where(eq(schema.codeProject.projectId, args.projectId));
    return { repositoryUrl, repository: fullName, files: files.length };
  }

  async get(agentId: string, projectId: string, viewed?: ViewedCode) {
    const project = await this.assertProject(agentId, projectId, viewed);
    const [files, deployments] = await Promise.all([
      this.db.query.codeProjectFile.findMany({
        where: (table) => eq(table.projectId, projectId),
        orderBy: (table) => table.path,
      }),
      this.db.query.codeProjectDeployment.findMany({
        where: (table) => eq(table.projectId, projectId),
        orderBy: (table) => desc(table.createdAt),
        limit: 10,
      }),
    ]);
    return {
      ...(await this.toPublicProject(project)),
      files,
      deployments,
    };
  }

  async writeFiles(args: {
    agentId: string;
    projectId: string;
    files: CodeProjectFileInput[];
    replace?: boolean;
    framework?: 'nextjs' | 'static';
    runId?: string;
    toolCallId?: string;
  }, viewed?: ViewedCode) {
    const existingProject = await this.assertProject(
      args.agentId,
      args.projectId,
      viewed,
    );
    if (existingProject.agentId !== args.agentId && args.replace) {
      throw new BadRequestException('Only submit the changed files when editing a viewed project.');
    }
    const framework = args.framework ?? existingProject.framework;
    const files = validateFiles(args.files, framework);
    const current = await this.db.query.codeProjectFile.findMany({
      where: (table) => eq(table.projectId, args.projectId),
    });
    const merged = new Map(current.map((file) => [file.path, file.content]));
    if (args.replace) merged.clear();
    for (const file of files) merged.set(file.path, file.content);
    validateFiles(
      [...merged.entries()].map(([path, content]) => ({ path, content })),
      framework,
    );

    this.emit(
      args.runId,
      'running',
      'Writing project files',
      {
        projectId: args.projectId,
        toolCallId: args.toolCallId,
        files: files.map((file) => ({
          path: file.path,
          content: file.content,
        })),
      },
      'writeCodeProjectFiles',
    );

    await this.db.transaction(async (tx) => {
      for (const file of files) {
        const sizeBytes = Buffer.byteLength(file.content);
        await tx
          .insert(schema.codeProjectFile)
          .values({
            projectId: args.projectId,
            path: file.path,
            content: file.content,
            mimeType: mimeTypeFor(file.path),
            sizeBytes,
            checksum: checksum(file.content),
          })
          .onConflictDoUpdate({
            target: [
              schema.codeProjectFile.projectId,
              schema.codeProjectFile.path,
            ],
            set: {
              content: file.content,
              mimeType: mimeTypeFor(file.path),
              sizeBytes,
              checksum: checksum(file.content),
              version: sql`${schema.codeProjectFile.version} + 1`,
              updatedAt: new Date(),
            },
          });
      }
      if (args.replace && files.length > 0) {
        await tx.delete(schema.codeProjectFile).where(
          and(
            eq(schema.codeProjectFile.projectId, args.projectId),
            notInArray(
              schema.codeProjectFile.path,
              files.map((file) => file.path),
            ),
          ),
        );
      }
      await tx
        .update(schema.codeProject)
        .set({
          status: 'draft',
          ...(args.framework
            ? {
                framework: args.framework,
                entryFile:
                  args.framework === 'static' ? 'index.html' : 'app/page.tsx',
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(schema.codeProject.projectId, args.projectId));
      const project = await tx.query.codeProject.findFirst({
        where: (table) => eq(table.projectId, args.projectId),
      });
      if (project?.libraryItemId) {
        const contents = [...merged.values()].join('\n');
        await tx
          .update(schema.libraryItem)
          .set({
            sizeBytes: Buffer.byteLength(contents),
            sha256: checksum(contents),
            textPreview: contents.slice(0, 2_000),
            extractedTextChars: contents.length,
            updatedAt: new Date(),
          })
          .where(eq(schema.libraryItem.itemId, project.libraryItemId));
        if (args.runId) {
          await tx
            .insert(schema.libraryLink)
            .values({
              itemId: project.libraryItemId,
              scopeType: 'provenance_trace',
              scopeId: args.runId,
            })
            .onConflictDoNothing();
        }
        await tx.insert(schema.libraryAuditEvent).values({
          itemId: project.libraryItemId,
          actorType: 'agent',
          actorId: args.agentId,
          action: 'revised',
          metadata: {
            traceId: args.runId ?? null,
            contentHash: `sha256:${checksum(contents)}`,
            paths: files.map((file) => file.path),
          },
        });
      }
    });

    this.emit(
      args.runId,
      'completed',
      'Project files updated',
      {
        projectId: args.projectId,
        toolCallId: args.toolCallId,
        paths: files.map((file) => file.path),
      },
      'writeCodeProjectFiles',
    );
    return this.get(args.agentId, args.projectId, viewed);
  }

  async publish(args: {
    agentId: string;
    projectId: string;
    runId?: string;
    toolCallId?: string;
  }) {
    const project = await this.assertProject(args.agentId, args.projectId);
    const files = await this.db.query.codeProjectFile.findMany({
      where: (table) => eq(table.projectId, args.projectId),
    });
    const [deployment] = await this.db
      .insert(schema.codeProjectDeployment)
      .values({ projectId: args.projectId, status: 'building' })
      .returning();
    await this.db
      .update(schema.codeProject)
      .set({ status: 'building', updatedAt: new Date() })
      .where(eq(schema.codeProject.projectId, args.projectId));
    this.emit(
      args.runId,
      'running',
      'Building public prototype',
      {
        projectId: args.projectId,
        deploymentId: deployment.deploymentId,
        toolCallId: args.toolCallId,
      },
      'publishCodeProject',
    );

    try {
      const built = await this.builder.build({
        name: project.name,
        framework: project.framework,
        publicBaseUrl: this.deploymentUrl(
          project.slug,
          deployment.deploymentId,
        ),
        entryFile: project.entryFile,
        files: files.map((file) => ({
          path: file.path,
          content: file.content,
        })),
      });
      const storagePrefix = this.storage.deploymentPrefix(
        args.projectId,
        deployment.deploymentId,
      );
      await this.storage.publish(storagePrefix, built.assets);
      const publicUrl = this.deploymentUrl(
        project.slug,
        deployment.deploymentId,
      );
      await this.db.transaction(async (tx) => {
        await tx
          .update(schema.codeProjectDeployment)
          .set({
            status: 'ready',
            storagePrefix,
            publicUrl,
            buildErrors: built.warnings,
            publishedAt: new Date(),
          })
          .where(
            eq(
              schema.codeProjectDeployment.deploymentId,
              deployment.deploymentId,
            ),
          );
        await tx
          .update(schema.codeProject)
          .set({
            status: 'ready',
            visibility: 'public',
            latestDeploymentId: deployment.deploymentId,
            updatedAt: new Date(),
          })
          .where(eq(schema.codeProject.projectId, args.projectId));
      });
      this.emit(
        args.runId,
        'completed',
        'Public prototype is live',
        {
          projectId: args.projectId,
          deploymentId: deployment.deploymentId,
          publicUrl,
          bytes: built.bytes,
          toolCallId: args.toolCallId,
        },
        'publishCodeProject',
      );
      return {
        projectId: args.projectId,
        deploymentId: deployment.deploymentId,
        status: 'ready',
        publicUrl,
        bytes: built.bytes,
        warnings: built.warnings,
      };
    } catch (error: any) {
      const errors = buildErrorsFrom(error);
      await this.db.transaction(async (tx) => {
        await tx
          .update(schema.codeProjectDeployment)
          .set({ status: 'failed', buildErrors: errors })
          .where(
            eq(
              schema.codeProjectDeployment.deploymentId,
              deployment.deploymentId,
            ),
          );
        await tx
          .update(schema.codeProject)
          .set({ status: 'failed', updatedAt: new Date() })
          .where(eq(schema.codeProject.projectId, args.projectId));
      });
      this.emit(
        args.runId,
        'failed',
        'Prototype build failed',
        {
          projectId: args.projectId,
          deploymentId: deployment.deploymentId,
          errors,
          toolCallId: args.toolCallId,
        },
        'publishCodeProject',
      );
      throw error;
    }
  }

  async verify(args: {
    agentId: string;
    projectId: string;
    actions?: BrowserCheckAction[];
    surfaces?: BrowserCheckSurface[];
    capabilities?: BrowserCheckCapability[];
    runId?: string;
    toolCallId?: string;
  }, viewed?: ViewedCode) {
    const project = await this.assertProject(args.agentId, args.projectId, viewed);
    const checkId = uuidv4();
    let index = 0;
    const watch = args.runId ? (step: BrowserStep) => {
      agentRunProgress.emit(args.runId, {
        type: 'toolProgress', toolName: 'testCodeProject', stage: 'browser_check',
        status: step.state === 'passed' ? 'completed' : step.state,
        message: step.label,
        payload: { toolCallId: args.toolCallId, browserCheck: {
          ...step, checkId, index: index++, agentId: args.agentId, name: project.name.slice(0, 100),
        } },
      });
    } : undefined;
    const verify = async (target: string | { privateHtml: string }) => {
      watch?.({ label: 'Opening the test browser', state: 'running' });
      try {
        const result = await this.verifier.verify(target, args.actions, args.surfaces, args.capabilities, watch);
        watch?.(result.passed ? { label: 'Browser checks passed', state: 'passed' }
          : { label: 'Browser checks found issues', state: 'failed' });
        return result;
      } catch (error) {
        watch?.({ label: 'Browser check interrupted', state: 'failed' });
        throw error;
      }
    };
    // The creating agent can check a new draft directly from chat. A Library
    // turn checks the exact owned draft, even when a public version exists.
    // Neither kind of private check can qualify a deployment for release.
    const ownDraft = project.agentId === args.agentId && !project.latestDeploymentId;
    if (ownDraft || (viewed && project.libraryItemId === viewed.itemId && project.ownerUserId === viewed.ownerId)) {
      const progress = { projectId: project.projectId, toolCallId: args.toolCallId };
      this.emit(args.runId, 'running', 'Testing the private preview', progress, 'testCodeProject');
      const files = await this.db.query.codeProjectFile.findMany({
        where: (table) => eq(table.projectId, project.projectId),
        columns: { path: true, content: true },
        orderBy: (table) => table.path,
      });
      const preview = await this.builder.buildInlinePreview({
        name: project.name, entryFile: project.entryFile, files,
      });
      const { url: _url, screenshots: _screenshots, ...checks } = await verify({ privateHtml: preview.html });
      this.emit(args.runId, checks.passed ? 'completed' : 'failed',
        checks.passed ? 'Private preview passed' : 'Private preview needs attention', progress, 'testCodeProject');
      return { ...checks, checkId, target: 'private-preview', warnings: preview.warnings };
    }
    if (!project.latestDeploymentId) {
      throw new BadRequestException('Open the private preview to test this draft.');
    }
    const deployment = await this.db.query.codeProjectDeployment.findFirst({
      where: (table) =>
        eq(table.deploymentId, project.latestDeploymentId as string),
    });
    if (!deployment?.publicUrl || !deployment.storagePrefix) {
      throw new BadRequestException('The latest deployment is not ready');
    }
    this.emit(
      args.runId,
      'running',
      'Testing prototype in a real browser',
      {
        projectId: args.projectId,
        publicUrl: deployment.publicUrl,
        toolCallId: args.toolCallId,
      },
      'testCodeProject',
    );
    const result = await verify(deployment.publicUrl);
    const screenshotUrls: Array<{ name: string; url: string }> = [];
    const verificationRunId = uuidv4();
    for (const screenshot of result.screenshots) {
      const path = `verification/${verificationRunId}/${screenshot.name.replace(/[^a-z0-9-]+/gi, '-')}.png`;
      await this.storage.put(deployment.storagePrefix, {
        path,
        content: screenshot.content,
        contentType: 'image/png',
        cacheControl: 'no-cache',
      });
      screenshotUrls.push({
        name: screenshot.name,
        url: `${deployment.publicUrl.replace(/\/$/, '')}/${path}`,
      });
    }
    const verification = {
      ...result,
      screenshots: undefined,
      screenshotUrl: screenshotUrls[0]?.url,
      screenshotUrls,
    };
    await this.persistVerification(deployment, verification);
    this.emit(
      args.runId,
      result.passed ? 'completed' : 'failed',
      result.passed ? 'Browser checks passed' : 'Browser checks found issues',
      {
        projectId: args.projectId,
        publicUrl: deployment.publicUrl,
        verification,
        toolCallId: args.toolCallId,
      },
      'testCodeProject',
    );
    return { ...verification, checkId };
  }

  private async persistVerification(
    deployment: typeof schema.codeProjectDeployment.$inferSelect,
    verification: Record<string, any>,
  ) {
    await this.db.transaction(async (tx) => {
      const [lockedDeployment] = await tx
        .select({
          deploymentId: schema.codeProjectDeployment.deploymentId,
          projectId: schema.codeProjectDeployment.projectId,
        })
        .from(schema.codeProjectDeployment)
        .where(
          and(
            eq(
              schema.codeProjectDeployment.deploymentId,
              deployment.deploymentId,
            ),
            eq(schema.codeProjectDeployment.projectId, deployment.projectId),
          ),
        )
        .limit(1)
        .for('update');
      if (!lockedDeployment) {
        throw new NotFoundException('Code project deployment not found');
      }

      await tx
        .update(schema.codeProjectDeployment)
        .set({ verification })
        .where(
          and(
            eq(
              schema.codeProjectDeployment.deploymentId,
              lockedDeployment.deploymentId,
            ),
            eq(
              schema.codeProjectDeployment.projectId,
              lockedDeployment.projectId,
            ),
          ),
        );

      const activePlugins = await tx
        .select()
        .from(schema.uiPlugin)
        .where(
          and(
            eq(schema.uiPlugin.deploymentId, lockedDeployment.deploymentId),
            eq(schema.uiPlugin.codeProjectId, lockedDeployment.projectId),
            eq(schema.uiPlugin.status, 'active'),
          ),
        )
        .for('update');
      const invalidIds = activePlugins
        .filter(
          (plugin) =>
            verification.passed !== true ||
            verification.schemaVersion !== 2 ||
            !verificationCoversManifest(verification, plugin.manifest),
        )
        .map((plugin) => plugin.pluginId);
      if (!invalidIds.length) return;
      await tx
        .update(schema.uiPlugin)
        .set({ status: 'disabled', updatedAt: new Date() })
        .where(
          and(
            inArray(schema.uiPlugin.pluginId, invalidIds),
            eq(schema.uiPlugin.deploymentId, lockedDeployment.deploymentId),
            eq(schema.uiPlugin.codeProjectId, lockedDeployment.projectId),
            eq(schema.uiPlugin.status, 'active'),
          ),
        );
    });
  }

  async exportToComputer(args: {
    agentId: string;
    projectId: string;
    directory?: string;
    sessionId?: string;
    runId?: string;
    toolCallId?: string;
  }) {
    const project = await this.get(args.agentId, args.projectId);
    const computer = await this.computers.startComputer({
      agentId: args.agentId,
      sessionId: args.sessionId,
      reason: `Continue coding ${project.name}`,
      actorId: args.agentId,
      actorType: 'agent',
      runId: args.runId,
      toolCallId: args.toolCallId,
    });
    const directory = normalizeDirectory(
      args.directory || `projects/${slugify(project.name)}`,
    );
    const filePayload = project.files.map((file: any) => ({
      path: `${directory}/${file.path}`,
      content: file.content,
      encoding: isBinarySiteFile(file.path) ? 'base64-prefixed' : 'utf8',
    }));
    const response = await this.computers.sendInstruction({
      agentId: args.agentId,
      computerId: computer.computerId,
      sessionId: args.sessionId,
      eventType: 'workspace.write',
      summary: `Export ${filePayload.length} project files to ${directory}`,
      instruction: [
        'Write UTF-8 files with cli_write_file exactly as provided. For encoding base64-prefixed, remove the base64: prefix and decode to binary bytes using a computer command; do not write the encoded text as the asset.',
        'Create parent directories as needed. Do not abbreviate or replace content.',
        'After writing, use cli_list_directory to verify the project directory and report all paths.',
        '',
        JSON.stringify(filePayload),
      ].join('\n'),
      waitMs: 300_000,
      actorId: args.agentId,
      actorType: 'agent',
      runId: args.runId,
      toolCallId: args.toolCallId,
    });
    return {
      projectId: args.projectId,
      computerId: computer.computerId,
      directory: `/mnt/shared/${directory}`,
      files: filePayload.map((file: any) => file.path),
      response,
    };
  }

  async publicAsset(
    slug: string,
    requestedPath?: string,
    deploymentId?: string,
  ) {
    const project = await this.db.query.codeProject.findFirst({
      where: (table) =>
        and(eq(table.slug, slug), eq(table.visibility, 'public')),
    });
    if (!project?.latestDeploymentId) throw new NotFoundException();
    const [page] = await this.db
      .select({
        assetsEnabled: schema.projectPage.assetsEnabled,
        deletedAt: schema.projectPage.deletedAt,
        parentDeletedAt: schema.project.deletedAt,
      })
      .from(schema.projectPage)
      .innerJoin(
        schema.project,
        eq(schema.project.projectId, schema.projectPage.projectId),
      )
      .where(eq(schema.projectPage.codeProjectId, project.projectId))
      .limit(1);
    if (page && (!page.assetsEnabled || page.deletedAt || page.parentDeletedAt))
      throw new NotFoundException();
    const selectedDeploymentId = deploymentId ?? project.latestDeploymentId;
    const deployment = await this.db.query.codeProjectDeployment.findFirst({
      where: (table) =>
        and(
          eq(table.deploymentId, selectedDeploymentId),
          eq(table.projectId, project.projectId),
          eq(table.status, 'ready'),
        ),
    });
    if (!deployment?.storagePrefix) throw new NotFoundException();
    const path = normalizePublicPath(requestedPath);
    const asset = await this.storage
      .get(deployment.storagePrefix, path)
      .catch(() => null);
    if (asset)
      return page
        ? {
            ...asset,
            cacheControl: linkedPageCacheControl(
              asset.contentType,
              deploymentId,
            ),
          }
        : asset;
    if (!posixHasExtension(path)) {
      const fallback = await this.storage.get(
        deployment.storagePrefix,
        'index.html',
      );
      if (fallback)
        return page ? { ...fallback, cacheControl: 'no-store' } : fallback;
    }
    throw new NotFoundException();
  }

  private async toPublicProject(
    project: typeof schema.codeProject.$inferSelect,
  ) {
    return {
      ...project,
      publicUrl:
        project.visibility === 'public' ? this.publicUrl(project.slug) : null,
    };
  }

  private publicUrl(slug: string) {
    const explicit = process.env.PROTOTYPE_PUBLIC_BASE_URL?.replace(/\/$/, '');
    if (explicit) return `${explicit}/${slug}/`;
    const port = process.env.PORT || '3001';
    return `http://localhost:${port}/v1/previews/${slug}/`;
  }

  private deploymentUrl(slug: string, deploymentId: string) {
    return `${this.publicUrl(slug)}deployments/${deploymentId}/`;
  }

  private async assertAgent(agentId: string) {
    const agent = await this.db.query.agent.findFirst({
      where: (table) => eq(table.agentId, agentId),
    });
    if (!agent) throw new NotFoundException('Agent not found');
    return agent;
  }

  private async assertProject(agentId: string, projectId: string, viewed?: ViewedCode) {
    const project = await this.db.query.codeProject.findFirst({
      where: (table) => eq(table.projectId, projectId),
    });
    if (!project || (project.agentId !== agentId && !(viewed &&
        project.ownerUserId === viewed.ownerId && project.libraryItemId === viewed.itemId))) {
      throw new NotFoundException('Code project not found');
    }
    return project;
  }

  private emit(
    runId: string | undefined,
    status: 'running' | 'completed' | 'failed',
    message: string,
    payload: Record<string, any>,
    toolName:
      | 'createCodeProject'
      | 'writeCodeProjectFiles'
      | 'publishCodeProject'
      | 'testCodeProject',
  ) {
    agentRunProgress.emit(runId, {
      type: 'toolProgress',
      toolName,
      stage: payload.verification
        ? 'project_test'
        : payload.publicUrl || payload.deploymentId
          ? 'project_build'
          : 'project_files',
      status,
      message,
      detail: payload.publicUrl ?? payload.projectId,
      payload,
    });
  }
}

export function validateFiles(
  files: CodeProjectFileInput[],
  framework = 'nextjs',
) {
  const maxFiles = framework === 'static' ? 400 : MAX_FILES;
  const maxProject = framework === 'static' ? 12_000_000 : MAX_PROJECT_BYTES;
  if (!Array.isArray(files) || files.length === 0) {
    throw new BadRequestException('files must contain at least one file');
  }
  if (files.length > maxFiles) {
    throw new BadRequestException(
      `A project can contain at most ${maxFiles} files`,
    );
  }
  let total = 0;
  const seen = new Set<string>();
  const normalized = files.map((file) => {
    const path = normalizeProjectPath(file.path);
    if (seen.has(path))
      throw new BadRequestException(`Duplicate file path: ${path}`);
    seen.add(path);
    if (typeof file.content !== 'string') {
      throw new BadRequestException(`File content must be text: ${path}`);
    }
    const bytes = Buffer.byteLength(file.content);
    const maxFile =
      framework === 'static' || isBinarySiteFile(path)
        ? 4_000_032
        : MAX_FILE_BYTES;
    if (isBinarySiteFile(path)) decodeSiteFile({ path, content: file.content });
    if (bytes > maxFile) {
      throw new BadRequestException(`File is too large: ${path}`);
    }
    total += bytes;
    return { path, content: file.content };
  });
  if (total > maxProject) {
    throw new BadRequestException(
      `Project files exceed the ${maxProject / 1_000_000} MB limit`,
    );
  }
  return normalized;
}

function normalizeProjectPath(value: string) {
  const path = String(value ?? '')
    .trim()
    .replaceAll('\\', '/')
    .replace(/^\.\//, '');
  if (
    !path ||
    path.startsWith('/') ||
    path.includes('\0') ||
    path.split('/').some((part) => !part || part === '.' || part === '..') ||
    path.length > 240
  ) {
    throw new BadRequestException(`Invalid project path: ${value}`);
  }
  return path;
}

function normalizeDirectory(value: string) {
  return normalizeProjectPath(value).replace(/\/$/, '');
}

function normalizePublicPath(value?: string) {
  if (!value) return 'index.html';
  let decoded: string;
  try {
    decoded = decodeURIComponent(value).replace(/^\//, '');
  } catch {
    throw new BadRequestException('Invalid preview asset path');
  }
  if (
    decoded.split('/').some((part) => part === '..') ||
    decoded.includes('\0')
  ) {
    throw new BadRequestException('Invalid preview path');
  }
  return decoded || 'index.html';
}

function posixHasExtension(path: string) {
  return /\.[a-z0-9]+$/i.test(path);
}

/**
 * Cache policy for a file linked to a project page. A pinned deployment never
 * changes, so the visitor's own browser may keep its scripts, styles, images
 * and fonts. `private` keeps CloudFront and other shared caches from storing
 * them, so unpublishing still revokes them for everyone who has not already
 * downloaded them. HTML and the moving latest-deployment alias are never cached.
 */
export function linkedPageCacheControl(
  contentType: string,
  deploymentId?: string,
) {
  return deploymentId && !contentType.startsWith('text/html')
    ? 'private, max-age=31536000, immutable'
    : 'no-store';
}

function checksum(content: string) {
  return createHash('sha256').update(content).digest('hex');
}

function slugify(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || 'prototype'
  );
}

function mimeTypeFor(path: string) {
  if (/\.tsx?$/.test(path)) return 'text/typescript';
  if (/\.jsx?$/.test(path)) return 'text/javascript';
  if (path.endsWith('.css')) return 'text/css';
  if (path.endsWith('.json')) return 'application/json';
  if (path.endsWith('.svg')) return 'image/svg+xml';
  return 'text/plain';
}

function buildErrorsFrom(error: any) {
  const response = error?.getResponse?.();
  if (Array.isArray(response?.errors)) return response.errors;
  return [{ message: response?.message ?? error?.message ?? String(error) }];
}

function starterFiles(name: string): CodeProjectFileInput[] {
  return [
    {
      path: 'app/page.tsx',
      content: `'use client';
import './globals.css';

export default function Page() {
  return (
    <main className="shell">
      <p className="eyebrow">Agent Commons prototype</p>
      <h1>${name.replaceAll('`', '')}</h1>
      <p className="lede">Start shaping this interface with your agent.</p>
      <button type="button">Get started</button>
    </main>
  );
}
`,
    },
    {
      path: 'app/globals.css',
      content: `:root { font-family: Inter, ui-sans-serif, system-ui, sans-serif; color: #18181b; background: #f4f4f5; }
* { box-sizing: border-box; }
body { margin: 0; min-width: 320px; min-height: 100vh; }
button { border: 0; border-radius: 6px; padding: 12px 18px; background: #18181b; color: white; font: inherit; cursor: pointer; }
.shell { min-height: 100vh; display: grid; place-content: center; gap: 18px; padding: 32px; text-align: center; }
.eyebrow { margin: 0; color: #4f46e5; font-size: 12px; font-weight: 700; text-transform: uppercase; }
h1 { margin: 0; font-size: clamp(42px, 8vw, 88px); line-height: 0.95; }
.lede { margin: 0; color: #52525b; font-size: 18px; }
`,
    },
    {
      path: 'app/layout.tsx',
      content: `import type { ReactNode } from 'react';\nexport default function RootLayout({ children }: { children: ReactNode }) { return <html lang="en"><body>{children}</body></html>; }\n`,
    },
    {
      path: 'next.config.ts',
      content: `import type { NextConfig } from 'next';\nconst config: NextConfig = { output: 'export' };\nexport default config;\n`,
    },
    {
      path: 'package.json',
      content: JSON.stringify(
        {
          scripts: { dev: 'next dev', build: 'next build' },
          dependencies: {
            next: '^15.5.0',
            react: '^19.0.0',
            'react-dom': '^19.0.0',
          },
          devDependencies: {
            typescript: '^5.0.0',
            '@types/react': '^19.0.0',
            '@types/node': '^20.0.0',
          },
        },
        null,
        2,
      ),
    },
  ];
}
