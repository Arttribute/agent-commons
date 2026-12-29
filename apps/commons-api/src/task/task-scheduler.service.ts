import { Injectable, Logger, OnModuleDestroy, OnModuleInit, forwardRef, Inject, ConflictException, BadRequestException, NotFoundException } from '@nestjs/common';
import { and, eq, lte, lt, inArray, asc, ne, sql } from 'drizzle-orm';
import { DatabaseService } from '../modules/database';
import { TaskExecutionService } from './task-execution.service';
import * as schema from '../../models/schema';
import { parseCronExpression } from '../utils/cron.util';

const POLL_INTERVAL_MS = 15_000;
const MAX_CONCURRENT_RUNS = 5;

@Injectable()
export class TaskSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TaskSchedulerService.name);
  private pollTimer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    @Inject(forwardRef(() => TaskExecutionService))
    private readonly taskExecution: TaskExecutionService,
  ) {}

  async onModuleInit() {
    await this.catchupMissedRuns();
    this.startPolling();
    this.logger.log(`Task scheduler started — polling every ${POLL_INTERVAL_MS / 1000}s`);
  }

  onModuleDestroy() {
    this.stopPolling();
  }

  /**
   * Pause the schedule independently of the last run's outcome. The task row
   * serializes this with both re-queuing after a run and startup recovery.
   */
  async setSchedulePaused(taskId: string, paused: boolean, runIfOverdue = false) {
    return this.db.transaction(async (tx) => {
      const [task] = await tx.select().from(schema.task).where(eq(schema.task.taskId, taskId)).for('update');
      if (!task) throw new NotFoundException('Task not found');
      const metadata = { ...task.metadata };
      const saved = metadata.schedulePause;
      if (task.status === 'cancelled') throw new ConflictException('This task was cancelled.');
      if (!!saved === paused) return task; // Retried requests must not create another run.

      const now = new Date();
      let nextRunAt: Date | null = null;
      if (paused) {
        if (!task.isRecurring && (task.status !== 'pending' || !(task.scheduledFor || task.nextRunAt))) {
          throw new ConflictException('Only upcoming or recurring tasks can be paused.');
        }
        metadata.schedulePause = { at: now.toISOString(), nextRunAt: task.nextRunAt?.toISOString() };
      } else {
        const active = await tx.query.scheduledTaskRun.findFirst({
          where: (r) => and(eq(r.taskId, taskId), eq(r.status, 'running')),
        });
        if (active || task.status === 'running' || task.status === 'started') {
          throw new ConflictException('Wait for the current run to finish before resuming.');
        }
        const previous = saved.nextRunAt ? new Date(saved.nextRunAt) : task.scheduledFor;
        if (previous && previous > now) nextRunAt = previous;
        else if (task.isRecurring) {
          nextRunAt = task.cronExpression ? this.getNextRunTime(task.cronExpression) : null;
          if (!nextRunAt) throw new BadRequestException('This recurring task needs a valid schedule.');
        } else {
          if (!runIfOverdue) throw new ConflictException('The scheduled time has passed. Confirm to run now.');
          nextRunAt = now;
        }
        delete metadata.schedulePause;
      }

      // Keep every historical run. A poller that already read a pending row
      // can no longer claim it once this transaction commits.
      await tx.update(schema.scheduledTaskRun).set({ status: 'skipped', completedAt: now })
        .where(and(eq(schema.scheduledTaskRun.taskId, taskId), eq(schema.scheduledTaskRun.status, 'pending')));
      if (nextRunAt) await tx.insert(schema.scheduledTaskRun).values({
        taskId, scheduledFor: nextRunAt, sessionId: task.sessionId,
        triggeredBy: task.isRecurring ? 'cron' : 'manual', status: 'pending',
      });
      const [updated] = await tx.update(schema.task).set({
        metadata, nextRunAt, updatedAt: now,
        ...(!task.isRecurring && nextRunAt && { scheduledFor: nextRunAt }),
      }).where(eq(schema.task.taskId, taskId)).returning();
      return updated;
    });
  }

  /** Schedule at most one upcoming run, including across concurrent workers. */
  async scheduleRun(params: {
    taskId: string;
    scheduledFor: Date | string;
    triggeredBy?: 'cron' | 'manual' | 'dependency';
    sessionId?: string;
    reason?: 'catchup' | 'next';
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [task] = await tx.select().from(schema.task).where(eq(schema.task.taskId, params.taskId)).for('update');
      if (!task || task.metadata?.schedulePause || task.status === 'cancelled') return;
      const scheduledFor = new Date(params.scheduledFor);
      if (params.reason === 'catchup' && (!task.nextRunAt || task.nextRunAt > scheduledFor)) return;
      const active = await tx.query.scheduledTaskRun.findFirst({
        where: (r) => and(eq(r.taskId, task.taskId), inArray(r.status, ['pending', 'running'])),
      });
      if (active) return;
      await tx.insert(schema.scheduledTaskRun).values({
        taskId: params.taskId, scheduledFor,
        triggeredBy: params.triggeredBy ?? 'cron', status: 'pending',
        ...(params.sessionId && { sessionId: params.sessionId }),
      });
      if (params.reason === 'next') {
        await tx.update(schema.task).set({ nextRunAt: scheduledFor, lastRunAt: new Date() })
          .where(eq(schema.task.taskId, task.taskId));
      }
    });
  }

  /**
   * On startup, find recurring tasks whose nextRunAt has already passed but have
   * no pending/running scheduledTaskRun record. These were missed while the service
   * was down. Create a catchup run for each so they execute on the next poll.
   */
  private async catchupMissedRuns(): Promise<void> {
    try {
      const now = new Date();

      // All recurring tasks that are overdue
      const overdueTasks = await this.db.query.task.findMany({
        where: (t) =>
          and(
            eq(t.isRecurring, true),
            lt(t.nextRunAt, now),
            ne(t.status, 'cancelled'),
            sql`${t.metadata}->'schedulePause' is null`,
          ),
      });

      if (overdueTasks.length === 0) return;

      for (const task of overdueTasks) {
        await this.scheduleRun({
          taskId: task.taskId, scheduledFor: now, triggeredBy: 'cron', reason: 'catchup',
        });
      }
      this.logger.log(`Catchup complete: checked ${overdueTasks.length} overdue recurring task(s)`);
    } catch (error: any) {
      this.logger.error(`Catchup failed: ${error.message}`);
    }
  }

  /**
   * Reschedule the upcoming run for a task (used when a user drags a task's
   * calendar event to a new day/time). Updates the active `scheduled_task_run`
   * row in place so the poller picks it up at the new time; self-heals by
   * creating one if none exists (e.g. an orphaned task with no active run).
   */
  async rescheduleUpcomingRun(
    taskId: string,
    scheduledFor: Date,
    db: DatabaseService = this.db,
  ): Promise<{ runId: string; created: boolean }> {
    const activeRun = await db.query.scheduledTaskRun.findFirst({
      where: (r: any) => and(eq(r.taskId, taskId), inArray(r.status, ['pending', 'running'])),
      orderBy: (r: any) => [asc(r.scheduledFor)],
    });

    if (activeRun?.status === 'running') {
      throw new ConflictException('Task run is currently executing and cannot be rescheduled');
    }

    if (activeRun) {
      await db
        .update(schema.scheduledTaskRun)
        .set({ scheduledFor })
        .where(eq(schema.scheduledTaskRun.runId, activeRun.runId));
      return { runId: activeRun.runId, created: false };
    }

    this.logger.warn(`No pending scheduled_task_run for task ${taskId}; creating one at reschedule time`);
    const [created] = await db
      .insert(schema.scheduledTaskRun)
      .values({ taskId, scheduledFor, triggeredBy: 'manual', status: 'pending' })
      .returning();
    return { runId: created.runId, created: true };
  }

  /** Compute the next run time from a cron expression */
  getNextRunTime(cronExpression: string): Date | null {
    try {
      return parseCronExpression(cronExpression);
    } catch {
      return null;
    }
  }

  private startPolling() {
    this.pollTimer = setInterval(() => this.poll(), POLL_INTERVAL_MS);
    // Run immediately on start to pick up any missed runs
    setImmediate(() => this.poll());
  }

  private stopPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async poll() {
    if (this.running) return; // Don't overlap polls
    this.running = true;

    try {
      const now = new Date();

      // Find pending runs that are due
      const dueRuns = await this.db.query.scheduledTaskRun.findMany({
        where: (r) =>
          and(eq(r.status, 'pending'), lte(r.scheduledFor, now)),
        limit: MAX_CONCURRENT_RUNS,
      });

      if (dueRuns.length === 0) {
        this.running = false;
        return;
      }

      this.logger.log(`Found ${dueRuns.length} due task runs`);

      // Execute all due runs concurrently (up to MAX_CONCURRENT_RUNS)
      await Promise.allSettled(dueRuns.map((run) => this.executeRun(run)));
    } catch (error: any) {
      this.logger.error(`Poll error: ${error.message}`);
    } finally {
      this.running = false;
    }
  }

  private async executeRun(run: typeof schema.scheduledTaskRun.$inferSelect) {
    // Mark as running (optimistic lock — skip if already claimed)
    const [claimed] = await this.db
      .update(schema.scheduledTaskRun)
      .set({ status: 'running', startedAt: new Date() })
      .where(
        and(
          eq(schema.scheduledTaskRun.runId, run.runId),
          eq(schema.scheduledTaskRun.status, 'pending'),
          lte(schema.scheduledTaskRun.scheduledFor, new Date()),
        ),
      )
      .returning();

    if (!claimed) {
      // Another instance claimed it first
      return;
    }

    try {
      const result = await this.taskExecution.executeTask(run.taskId);

      // A pause can win the task claim after the queue row was claimed.
      await this.db
        .update(schema.scheduledTaskRun)
        .set({
          status: result?.skipped ? 'skipped' : result?.status ?? 'completed',
          completedAt: new Date(), errorMessage: result?.errorMessage,
        })
        .where(eq(schema.scheduledTaskRun.runId, run.runId));

      // Schedule next run if task is recurring
      const task = await this.db.query.task.findFirst({
        where: (t) => eq(t.taskId, run.taskId),
      });

      if (task?.isRecurring && task.cronExpression && !task.metadata?.schedulePause && task.status !== 'cancelled') {
        const nextRun = this.getNextRunTime(task.cronExpression);
        if (nextRun) {
          await this.scheduleRun({
            taskId: task.taskId,
            scheduledFor: nextRun, reason: 'next',
            triggeredBy: 'cron',
            sessionId: run.sessionId ?? undefined,
          });
        }
      }
    } catch (error: any) {
      this.logger.error(`Task run ${run.runId} failed: ${error.message}`);
      await this.db
        .update(schema.scheduledTaskRun)
        .set({
          status: 'failed',
          completedAt: new Date(),
          errorMessage: error.message,
        })
        .where(eq(schema.scheduledTaskRun.runId, run.runId));
    }
  }
}
