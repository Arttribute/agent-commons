import {
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  eq,
  InferInsertModel,
  InferSelectModel,
  sql,
  desc,
} from 'drizzle-orm';
import { DatabaseService } from '~/modules/database/database.service';
import * as schema from '#/models/schema';
import { first } from 'lodash';
import { inArray } from 'drizzle-orm';
import { v4 as uuidv4 } from 'uuid';
import { EncryptionService } from '~/modules/encryption';
import { recordSetupReply } from './agent-setup';
import { commonsSessionPredicate } from './session-visibility';

const sessionSummaryColumns = {
  sessionId: true,
  title: true,
  initiator: true,
  initiatorType: true,
  agentId: true,
  projectId: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class SessionService {
  constructor(
    private db: DatabaseService,
    private encryption: EncryptionService,
  ) {}

  private encryptModelApiKey(
    model: Record<string, any> | null | undefined,
  ): Record<string, any> | null | undefined {
    if (!model?.apiKey) return model;
    const { encryptedValue, iv, tag } = this.encryption.encrypt(model.apiKey);
    return { ...model, apiKey: `enc:${iv}:${tag}:${encryptedValue}` };
  }

  static decryptModelApiKey(
    model: Record<string, any> | null | undefined,
    encryption: EncryptionService,
  ): Record<string, any> | null | undefined {
    if (!model?.apiKey) return model;
    const stored: string = model.apiKey;
    if (!stored.startsWith('enc:')) return model; // plaintext (legacy)
    const [, iv, tag, encryptedValue] = stored.split(':');
    return { ...model, apiKey: encryption.decrypt(encryptedValue, iv, tag) };
  }

  private publicModel(model: Record<string, any> | null | undefined) {
    if (!model?.apiKey) return model ?? {};
    const safeModel = { ...model };
    delete safeModel.apiKey;
    return safeModel;
  }

  public async createSession(props: {
    value: InferInsertModel<typeof schema.session>;
    parentSessionId?: string;
  }) {
    const { value, parentSessionId } = props;

    const [session] = await this.db
      .insert(schema.session)
      .values({
        ...value,
        model: this.encryptModelApiKey(value.model as any) as any,
        parentSessionId,
        initiator: value.initiator?.toLowerCase(),
      })
      .returning();

    return session;
  }

  /**
   * Fetch an existing session for this agent and space, or create one.
   * We key by (agentId, spaceId) only — initiator may vary across messages in a space.
   */
  public async getOrCreateAgentSpaceSession(props: {
    agentId: string;
    spaceId: string;
    // Optional initial values for new session
    model?: InferInsertModel<typeof schema.session>['model'];
    initiator?: string | null;
    parentSessionId?: string | null;
    title?: string | null;
  }): Promise<{
    session: InferSelectModel<typeof schema.session>;
    created: boolean;
  }> {
    const { agentId, spaceId, model, initiator, parentSessionId, title } =
      props;

    // Find first session for this agent that already contains the spaceId in spaces.spaceIds
    // Use Postgres JSONB containment (spaces @> { spaceIds: [spaceId] })
    const existing = await this.db.query.session.findFirst({
      where: (t) =>
        and(
          eq(t.agentId, agentId),
          sql`coalesce(${t.spaces}::jsonb, '{}'::jsonb) @> ${JSON.stringify({ spaceIds: [spaceId] })}::jsonb`,
        ),
      orderBy: (t) => t.createdAt,
    });
    if (existing) return { session: existing, created: false };

    const [created] = await this.db
      .insert(schema.session)
      .values({
        sessionId: uuidv4(),
        agentId,
        initiator: initiator ?? `space:${spaceId}`,
        model:
          this.encryptModelApiKey(model as any) ??
          ({ source: 'agent' } as any),
        spaces: { spaceIds: [spaceId] },
        parentSessionId: parentSessionId ?? undefined,
        title: title ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning();

    return { session: created, created: true };
  }

  /** The chat itself, without its child sessions. */
  public async getSessionRow(id: string) {
    return (
      (await this.db.query.session.findFirst({
        where: (t) => eq(t.sessionId, id),
      })) ?? null
    );
  }

  public async getSession(props: { id: string }) {
    const session = await this.db.query.session.findFirst({
      where: (t) => eq(t.sessionId, props.id),
    });

    if (!session) return null;
    //search for sessions where parentSessionId matches the sessionId and return them as child sessions
    const childSessions = await this.db.query.session.findMany({
      where: (t) => eq(t.parentSessionId, props.id),
      columns: sessionSummaryColumns,
      orderBy: (t) => [desc(t.updatedAt), desc(t.createdAt)],
    });
    //return session with child sessions as an array
    const sessionData = {
      ...session,
      childSessions: childSessions || [' No child sessions found'],
    };

    return sessionData;
  }

  public async getSessionsByAgentId(agentId: string) {
    const sessions = await this.db.query.session.findMany({
      where: (t) => eq(t.agentId, agentId),
      columns: sessionSummaryColumns,
      orderBy: (t) => [desc(t.updatedAt), desc(t.createdAt)],
    });
    return sessions;
  }

  public async getSessionWithContent(props: { id: string }) {
    const { id } = props;

    const sessionEntry = await this.db.query.session.findFirst({
      where: (t) => eq(t.sessionId, id),
    });

    if (!sessionEntry) {
      throw new NotFoundException(`Session with ID ${id} not found`);
    }

    // Return history as is, without modifying the roles
    return {
      ...sessionEntry,
      history: sessionEntry.history || [],
      metrics: sessionEntry.metrics || {},
      model: this.publicModel(sessionEntry.model),
      query: sessionEntry.query || {},
    };
  }

  public async getSessionWithGoalsAndTasks(props: { id: string }) {
    const { id } = props;

    const sessionEntry = await this.db.query.session.findFirst({
      where: (t) => eq(t.sessionId, id),
    });

    if (!sessionEntry) {
      throw new NotFoundException(`Session with ID ${id} not found`);
    }

    const spaceIds = Array.isArray(sessionEntry.spaces?.spaceIds)
      ? sessionEntry.spaces.spaceIds
      : [];
    const [tasks, childSessions, spaceDetails] = await Promise.all([
      // Goals are deprecated; tasks remain a flat session-level list.
      this.db.query.task.findMany({
        where: (t) => eq(t.sessionId, id),
        orderBy: (t) => t.createdAt,
      }),
      this.db.query.session.findMany({
        where: (t) => eq(t.parentSessionId, props.id),
        columns: sessionSummaryColumns,
        orderBy: (t) => [desc(t.updatedAt), desc(t.createdAt)],
      }),
      spaceIds.length
        ? this.db.query.space.findMany({
            where: (s) => inArray(s.spaceId, spaceIds),
          })
        : Promise.resolve([]),
    ]);

    // Return history as is, without modifying the roles
    return {
      ...sessionEntry,
      history: sessionEntry.history || [],
      metrics: sessionEntry.metrics || {},
      model: this.publicModel(sessionEntry.model),
      query: sessionEntry.query || {},
      tasks: tasks || [], // Return tasks as flat array (goals are deprecated)
      childSessions: childSessions || [],
      spaces: spaceDetails || [],
    };
  }

  /** Preserve the setup transcript across refreshes, OAuth redirects and devices. */
  public async answerSetup(id: string, owner: string, input: unknown) {
    const sessions = schema.session;
    const owned = and(eq(sessions.sessionId, id), eq(sessions.initiator, owner.toLowerCase()));
    const row = await this.db.query.session.findFirst({ where: owned, columns: { query: true } });
    if (!row?.query) throw new NotFoundException('Setup chat not found');
    const { metadata } = row.query;
    const replies = recordSetupReply(metadata?.agentSetup, input);
    const [updated] = await this.db.update(sessions)
      .set({ query: { ...row.query, metadata: { ...metadata, agentSetup: replies } }, updatedAt: new Date() })
      .where(and(owned, eq(sessions.query, row.query)))
      .returning({ sessionId: sessions.sessionId });
    if (!updated) throw new ConflictException('Setup changed in another tab. Reload this chat.');
    return replies;
  }

  public async updateSession(props: {
    id: string;
    delta: Partial<InferInsertModel<typeof schema.session>>;
  }) {
    const { id, delta } = props;
    const encrypted =
      delta.model !== undefined
        ? {
            ...delta,
            model: this.encryptModelApiKey(delta.model as any) as any,
          }
        : delta;
    const sessionEntry = await this.db
      .update(schema.session)
      .set(encrypted)
      .where(eq(schema.session.sessionId, id))
      .returning();
    return sessionEntry;
  }

  /**
   * Rename a session's title. Returns the updated session (minimal columns).
   */
  public async renameSession(props: { id: string; title: string }) {
    const { id, title } = props;
    const [updated] = await this.db
      .update(schema.session)
      .set({ title, updatedAt: new Date() })
      .where(eq(schema.session.sessionId, id))
      .returning({
        sessionId: schema.session.sessionId,
        title: schema.session.title,
        initiator: schema.session.initiator,
        initiatorType: schema.session.initiatorType,
        agentId: schema.session.agentId,
        createdAt: schema.session.createdAt,
        updatedAt: schema.session.updatedAt,
      });
    if (!updated)
      throw new NotFoundException(`Session with ID ${id} not found`);
    return updated;
  }

  /**
   * Delete a session (and detach any child sessions that referenced it as
   * their parent so we don't leave dangling parentSessionId pointers).
   */
  public async deleteSession(props: { id: string }) {
    const { id } = props;
    await this.db
      .update(schema.session)
      .set({ parentSessionId: null })
      .where(eq(schema.session.parentSessionId, id));
    const [deleted] = await this.db
      .delete(schema.session)
      .where(eq(schema.session.sessionId, id))
      .returning({ sessionId: schema.session.sessionId });
    if (!deleted)
      throw new NotFoundException(`Session with ID ${id} not found`);
    return deleted;
  }

  public async getFullSession(props: { id: string }) {
    const session = await this.getSession(props);
    if (!session) return null;

    // If this is a child session, fetch the parent session
    if (session.parentSessionId) {
      const parentSession = await this.getSession({
        id: session.parentSessionId,
      });
      return {
        ...session,
        parentSession,
      };
    }

    return session;
  }

  /**
   * Get a list of sessions for a specific agent and initiator,
   * returning only sessionId, title, createdAt, and updatedAt for each session.
   * @param props.agentId - The agent's ID.
   * @param props.initiator - The initiator's (user's) address or ID.
   * @returns Array of session objects with selected fields.
   */
  public async getSessionsByInitiator(props: { initiator: string; commonsSurface?: boolean }) {
    const initiator = props.initiator.toLowerCase();
    const sessions = await this.db.query.session.findMany({
      where: (s) => and(eq(s.initiator, initiator), props.commonsSurface ? commonsSessionPredicate(s) : undefined),
      columns: {
        ...sessionSummaryColumns,
      },
      orderBy: (s) => [sql`${s.updatedAt} desc nulls last`, desc(s.createdAt), desc(s.sessionId)],
    });
    return sessions;
  }

  /**
   * For each agent, the last thing said in that person's latest chat with it:
   * the newest human or agent message with text. Only the tail of each chosen
   * history is read, never whole transcripts.
   */
  public async getLatestMessagePerAgent(props: { initiator: string }) {
    const initiator = props.initiator.toLowerCase();
    const rows = (await this.db.execute(sql`
      WITH latest AS (
        SELECT DISTINCT ON (agent_id) session_id
        FROM session
        WHERE initiator = ${initiator}
        ORDER BY agent_id, updated_at DESC NULLS LAST, created_at DESC NULLS LAST
      )
      SELECT s.agent_id AS "agentId", s.session_id AS "sessionId",
             s.updated_at AS "updatedAt", m.role, m.content, m.ts AS "timestamp"
      FROM session s
      JOIN latest l ON l.session_id = s.session_id
      LEFT JOIN LATERAL (
        SELECT e->>'role' AS role, left(e->>'content', 400) AS content, e->>'timestamp' AS ts
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(s.history) = 'array' THEN s.history ELSE '[]'::jsonb END
        ) WITH ORDINALITY AS t(e, i)
        WHERE e->>'role' IN ('human', 'user', 'ai', 'assistant')
          AND jsonb_typeof(e->'content') = 'string'
          AND btrim(e->>'content') <> ''
        ORDER BY i DESC
        LIMIT 1
      ) m ON true
    `)) as unknown as Array<{
      agentId: string;
      sessionId: string;
      updatedAt: string | Date | null;
      role: string | null;
      content: string | null;
      timestamp: string | null;
    }>;
    return rows.map((row) => ({
      agentId: row.agentId,
      sessionId: row.sessionId,
      updatedAt: row.updatedAt,
      role: row.role === 'human' || row.role === 'user' ? 'human' : row.role ? 'ai' : null,
      text: row.content ?? null,
      timestamp: row.timestamp,
    }));
  }

  public async getSessionsByAgentAndInitiator(props: {
    agentId: string;
    initiator: string;
    commonsSurface?: boolean;
    messageActivity?: boolean;
  }) {
    const { agentId } = props;
    const initiator = props.initiator.toLowerCase();
    const byMessage = props.commonsSurface && props.messageActivity;
    const sessions = await this.db.query.session.findMany({
      where: (s) => and(eq(s.agentId, agentId), eq(s.initiator, initiator), props.commonsSurface ? commonsSessionPredicate(s) : undefined),
      columns: sessionSummaryColumns,
      // Only the Recent chats panel needs to inspect history. Never return
      // transcript content or treat a title change as a conversation turn.
      extras: byMessage ? (s) => ({
        lastMessageAt: sql<string | null>`(
          select case when m->>'timestamp' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ]'
                        and pg_input_is_valid(m->>'timestamp', 'timestamptz')
                      then to_char((m->>'timestamp')::timestamptz at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end
          from jsonb_array_elements(
            case when jsonb_typeof(${s.history}) = 'array' then ${s.history} else '[]'::jsonb end
          ) with ordinality as entries(m, i)
          where m->>'role' in ('human', 'user', 'ai', 'assistant')
            and (jsonb_typeof(m->'content') = 'string' and btrim(m->>'content') <> ''
              or jsonb_typeof(m->'content') = 'array' and m->'content' <> '[]'::jsonb
              or jsonb_typeof(m#>'{metadata,attachments}') = 'array' and m#>'{metadata,attachments}' <> '[]'::jsonb)
          order by i desc limit 1
        )`.as('last_message_at'),
      }) : undefined,
      orderBy: (s) => [
        ...(byMessage ? [sql`last_message_at desc nulls last`] : []),
        sql`${s.updatedAt} desc nulls last`,
        desc(s.createdAt),
        desc(s.sessionId),
      ],
    });
    return sessions;
  }
}
