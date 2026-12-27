import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { DeveloperBillingService } from '~/billing/developer-billing.service';
import { CreditService } from '~/credit/credit.service';
import { DatabaseService } from '~/modules/database/database.service';
import { AppCapacityService } from './app-capacity.service';
import { limitNames, type AppLimits } from './app-limits';

export type Holder = { principalId: string; workspaceId: string };
export type Move = { projectId: string; from: Holder; to: Holder };

/**
 * Everyone whose rows belong to this app: whoever owns it now, and the owners
 * before them. Someone who does not own it now only ever sees their own.
 */
export const ownerList = (app: { projectId: string; principalId: string }) => sql`
  array_append(coalesce((select earlier from app_owner
    where project_id = ${app.projectId} and principal_id = ${app.principalId}), '{}'), ${app.principalId}::text)`;
export const ownersOf = (app: { projectId: string; principalId: string }) =>
  sql`any(${ownerList(app)})`;

/** Hands an app from one workspace to another without stopping it. */
@Injectable()
export class AppOwnerService {
  constructor(
    private readonly db: DatabaseService,
    private readonly capacity: AppCapacityService,
    private readonly credits: CreditService,
    private readonly billing: DeveloperBillingService,
  ) {}

  /** What would come along, what stays, and whether the new owner can pay. */
  async preview({ projectId, from, to }: Move) {
    const app = { projectId, principalId: from.principalId };
    const next = { projectId, principalId: to.principalId };
    const [agents, files, now, after, balance, account, credits] = await Promise.all([
      this.agents(app),
      this.rows(sql`select coalesce(sum(bytes), 0)::float8 as bytes, coalesce(sum(objects), 0)::int as objects
        from app_storage where project_id = ${projectId}`),
      this.capacity.read(app),
      this.capacity.read(next),
      this.credits.developerBalance(to.principalId),
      this.billing.read(to.principalId),
      this.credits.getBalance({ principalId: to.principalId }),
    ]);
    // The app keeps its limits as long as its new owner pays from a balance.
    const limits = Object.fromEntries(
      limitNames.map((name) => [
        name,
        account.active
          ? Math.max(after.allowed[name], now.allowed[name])
          : after.allowed[name],
      ]),
    ) as AppLimits;
    return {
      agents,
      files: { bytes: Number(files[0]?.bytes ?? 0), count: Number(files[0]?.objects ?? 0) },
      limits: { now: now.allowed, after: limits },
      pays: {
        active: account.active,
        balanceUsd: balance.balanceUsd,
        credits: account.active ? 0 : credits.available,
      },
    };
  }

  /** The agents this app has run in the last 90 days, busiest first. */
  private agents(app: { projectId: string; principalId: string }) {
    return this.rows(sql`
      with used as (
        select agent_id, sum(calls) filter (where project_id = ${app.projectId})::float8 as calls,
          count(distinct project_id) filter (where project_id <> ${app.projectId})::int as others
        from app_usage_hourly
        where principal_id = ${app.principalId} and agent_id <> '' and hour > now() - interval '90 days'
        group by 1 having sum(calls) filter (where project_id = ${app.projectId}) > 0
      )
      select a.agent_id as "agentId", a.name, a.avatar, used.calls, used.others,
        exists (select 1 from agent_wallet w where w.agent_id = a.agent_id) as wallet,
        (select count(*)::int from agent_skill s join skill k on k.skill_id = s.skill_id
          where s.agent_id = a.agent_id and s.is_enabled and k.owner_id = ${app.principalId}) as skills,
        (select count(*)::int from agent_tool t join tool o on o.tool_id = t.tool_id
          where t.agent_id = a.agent_id and t.is_enabled and o.owner = ${app.principalId}) as tools
      from used join agent a on a.agent_id = used.agent_id
      where a.owner_user_id = ${app.principalId} and not a.is_default and not a.is_system_managed
      order by used.calls desc limit 50`);
  }

  /**
   * One transaction, and safe to send again. Nothing that was paid is changed:
   * past usage stays on the bill of whoever paid it.
   */
  async move({ projectId, from, to, agentIds }: Move & { agentIds: string[] }) {
    if (from.principalId === to.principalId)
      throw new BadRequestException('This app already belongs there');
    const { allowed } = await this.capacity.read({ projectId, principalId: from.principalId });
    const moved = await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'app_owner:' + projectId}))`);
      const [known] = Array.from(
        await tx.execute(sql`select principal_id from app_owner where project_id = ${projectId}`),
      );
      const holder = known?.principal_id ?? from.principalId;
      if (holder !== from.principalId && holder !== to.principalId)
        throw new ConflictException('This app belongs to someone else now');
      if (holder !== to.principalId) {
        await tx.execute(sql`
          insert into app_owner (project_id, principal_id, workspace_id, files_workspace_id, earlier, kept)
          values (${projectId}, ${to.principalId}, ${to.workspaceId}, ${from.workspaceId},
            array[${from.principalId}::text], ${JSON.stringify(allowed)}::jsonb)
          on conflict (project_id) do update set principal_id = excluded.principal_id, workspace_id = excluded.workspace_id,
            earlier = array(select distinct item from unnest(app_owner.earlier || excluded.earlier) item
              where item <> excluded.principal_id),
            kept = excluded.kept, moved_at = now()`);
        await tx.execute(sql`delete from app_control where project_id = ${projectId} and principal_id = ${to.principalId}`);
        await tx.execute(sql`update app_control set principal_id = ${to.principalId}
          where project_id = ${projectId} and principal_id = ${from.principalId}`);
        // Everyone keeps the credits they have in the app.
        for (const table of ['app_credit_plan', 'app_credit_entry', 'app_person'].map((name) => sql.raw(name))) {
          await tx.execute(sql`delete from ${table} where project_id = ${projectId} and principal_id = ${to.principalId}`);
          await tx.execute(sql`update ${table} set principal_id = ${to.principalId}
            where project_id = ${projectId} and principal_id = ${from.principalId}`);
        }
        await tx.execute(sql`update app_storage set principal_id = ${to.principalId} where project_id = ${projectId}`);
      }
      if (!agentIds.length) return [];
      const ids = sql.join(agentIds.map((id) => sql`${id}`), sql`, `);
      const agents = Array.from(
        await tx.execute(sql`
          update agent set owner_user_id = ${to.principalId}, workspace_id = ${to.workspaceId},
            owner = case when owner = ${from.principalId} then ${to.principalId} else owner end
          where agent_id in (${ids}) and owner_user_id = ${from.principalId}
            and not is_default and not is_system_managed
          returning agent_id`),
        (row) => String(row.agent_id),
      );
      if (!agents.length) return agents;
      // What the agents made and are in the middle of goes with them.
      const theirs = sql.join(agents.map((id) => sql`${id}`), sql`, `);
      const owner = sql`owner_user_id = ${to.principalId}, workspace_id = ${to.workspaceId}`;
      const mine = sql`owner_user_id = ${from.principalId}`;
      await tx.execute(sql`update agent_computer_instance set ${owner} where agent_id in (${theirs}) and ${mine}`);
      await tx.execute(sql`update code_project set ${owner} where agent_id in (${theirs}) and ${mine}`);
      await tx.execute(sql`update library_item set ${owner} where source_agent_id in (${theirs}) and ${mine}`);
      await tx.execute(sql`update session set initiator = ${to.principalId}
        where agent_id in (${theirs}) and initiator = ${from.principalId}`);
      await tx.execute(sql`update task set created_by = ${to.principalId}
        where agent_id in (${theirs}) and created_by = ${from.principalId}`);
      return agents;
    });
    this.capacity.forget({ projectId, principalId: from.principalId });
    this.capacity.forget({ projectId, principalId: to.principalId });
    return { projectId, agents: moved };
  }

  private async rows(query: SQL): Promise<Record<string, any>[]> {
    return Array.from(await this.db.execute(query)) as Record<string, any>[];
  }
}
