import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { getTableConfig } from 'drizzle-orm/pg-core';
import * as schema from '#/models/schema';
import { TaskSchedulerService } from './task-scheduler.service';
import { TaskExecutionService } from './task-execution.service';

const url = process.env.REFERRAL_TEST_DATABASE_URL;
(url ? describe : describe.skip)('Scheduled task pauses in PostgreSQL', () => {
  const ns = 'task_pause_' + randomUUID().replace(/-/g, '');
  let client: ReturnType<typeof postgres>;
  let scheduler: TaskSchedulerService;
  let execution: TaskExecutionService;
  const executeTask = jest.fn();
  const poll = () => scheduler['poll']();
  const pending = (id: string) => client`select * from scheduled_task_run where task_id = ${id} and status = 'pending'`;

  async function seed(recurring = true, delay = -60000) {
    const id = randomUUID();
    const time = new Date(Date.now() + delay);
    await client`insert into task (task_id, agent_id, session_id, title, status, metadata, result_content,
      next_run_at, scheduled_for, is_recurring, cron_expression)
      values (${id}, 'agent', gen_random_uuid(), 'Example', ${recurring ? 'completed' : 'pending'},
        '{"keep":true}', '{"previous":true}', ${time.toISOString()}, ${time.toISOString()}, ${recurring}, ${recurring ? '0 * * * *' : null})`;
    await scheduler.scheduleRun({ taskId: id, scheduledFor: time });
    return id;
  }

  beforeAll(async () => {
    client = postgres(url!, { max: 4, connection: { search_path: ns }, onnotice: () => {},
      ssl: process.env.REFERRAL_TEST_SSL === 'require' ? { rejectUnauthorized: false } : false });
    await client.unsafe(`create schema ${ns}`);
    for (const table of [schema.task, schema.scheduledTaskRun, schema.workflow]) {
      const { name, columns } = getTableConfig(table);
      const fields = columns.map((c) => `"${c.name}" ${c.getSQLType()}`).join(', ');
      await client.unsafe(`create table "${name}" (${fields})`);
    }
    await client.unsafe('alter table scheduled_task_run alter column run_id set default gen_random_uuid()');
    const db = drizzle(client, { schema });
    scheduler = new TaskSchedulerService(db, { executeTask } as never);
    execution = new TaskExecutionService(db, null!, null!, null!, scheduler, null!);
  }, 30000);

  beforeEach(async () => {
    await client.unsafe('truncate table task, scheduled_task_run');
    executeTask.mockReset().mockResolvedValue({ status: 'completed' });
  });
  afterAll(async () => {
    if (!client) return;
    await client.unsafe(`drop schema ${ns} cascade`);
    await client.end();
  });

  it('survives stale polls, restarts and simultaneous retries without erasing the last result', async () => {
    const id = await seed();
    const [stale] = await pending(id);
    const paused = await scheduler.setSchedulePaused(id, true);
    expect(paused).toMatchObject({ nextRunAt: null, status: 'completed', resultContent: { previous: true },
      metadata: { keep: true, schedulePause: { at: expect.any(String) } } });
    await scheduler['executeRun']({ taskId: id, runId: stale.run_id } as never);
    await scheduler['catchupMissedRuns']();
    await scheduler.scheduleRun({ taskId: id, scheduledFor: new Date(), reason: 'next' });
    await poll();
    expect(executeTask).not.toHaveBeenCalled();
    expect((await execution.executeTask(id)).skipped).toBe(true);
    await expect(execution.rescheduleTask(id, { scheduledFor: new Date() })).rejects.toMatchObject({ status: 409 });
    expect(await pending(id)).toHaveLength(0);
    const [resumed] = await Promise.all([scheduler.setSchedulePaused(id, false), scheduler.setSchedulePaused(id, false)]);
    expect(resumed.metadata).toEqual({ keep: true });
    expect(resumed.nextRunAt!.getTime()).toBeGreaterThan(Date.now());
    expect(await pending(id)).toHaveLength(1);
    await poll();
    expect(executeTask).not.toHaveBeenCalled();
  });

  it('allows a current run to finish without arming another one', async () => {
    const id = await seed();
    executeTask.mockImplementationOnce(async () => {
      await client`update task set status = 'running' where task_id = ${id}`;
      await scheduler.setSchedulePaused(id, true);
      await expect(scheduler.setSchedulePaused(id, false)).rejects.toMatchObject({ status: 409 });
      await client`update task set status = 'completed' where task_id = ${id}`;
      return { status: 'completed' };
    });
    await poll();
    expect(executeTask).toHaveBeenCalledTimes(1);
    expect(await pending(id)).toHaveLength(0);
    const [finished] = await client`select status from scheduled_task_run where task_id = ${id}`;
    expect(finished.status).toBe('completed');
    await scheduler.setSchedulePaused(id, false);
    expect(await pending(id)).toHaveLength(1);
  });

  it('keeps other schedules active and resumes normal recurring runs', async () => {
    const paused = await seed();
    const other = await seed();
    await scheduler.setSchedulePaused(paused, true);
    await scheduler.setSchedulePaused(paused, true);
    await poll();
    expect(executeTask).toHaveBeenCalledTimes(1);
    expect(executeTask).toHaveBeenCalledWith(other);
    expect(await pending(paused)).toHaveLength(0);
    const [next] = await pending(other);
    expect(new Date(next.scheduled_for).getTime()).toBeGreaterThan(Date.now());
    const moved = new Date(Date.now() + 3600000);
    await execution.rescheduleTask(other, { scheduledFor: moved });
    expect(new Date((await pending(other))[0].scheduled_for)).toEqual(moved);
  });

  it('rejects invalid actions and protects completed one-time tasks', async () => {
    const id = await seed(false);
    await client`update task set status = 'completed' where task_id = ${id}`;
    await expect(scheduler.setSchedulePaused(id, true)).rejects.toMatchObject({ status: 409 });
    await expect(execution.setSchedulePaused(id, 'false' as never)).rejects.toMatchObject({ status: 400 });
    await expect(scheduler.setSchedulePaused(randomUUID(), true)).rejects.toMatchObject({ status: 404 });
  });

  it('preserves one-time dates and requires confirmation once the time has passed', async () => {
    const future = await seed(false, 3600000);
    const [before] = await pending(future);
    await scheduler.setSchedulePaused(future, true);
    await scheduler.setSchedulePaused(future, false);
    expect((await pending(future))[0].scheduled_for).toEqual(before.scheduled_for);
    const past = await seed(false);
    await scheduler.setSchedulePaused(past, true);
    await expect(scheduler.setSchedulePaused(past, false)).rejects.toMatchObject({ status: 409 });
    expect(await pending(past)).toHaveLength(0);
    await scheduler.setSchedulePaused(past, false, true);
    await poll();
    expect(executeTask).toHaveBeenCalledWith(past);
    expect(executeTask).toHaveBeenCalledTimes(1);
  });
});
