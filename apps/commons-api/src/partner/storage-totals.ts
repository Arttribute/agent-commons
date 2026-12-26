import { sql } from 'drizzle-orm';
import { freeStorageGb } from '~/billing/rate-card';
import type { DatabaseService } from '~/modules/database';

export type StorageOwner = {
  projectId: string;
  workspaceId: string;
  principalId: string;
};

/**
 * What each app keeps in private storage. Space is claimed before a file is
 * written, so uploads run side by side and never have to count every file.
 */
export class StorageTotals {
  constructor(private readonly db: DatabaseService) {}

  async read(owner: StorageOwner) {
    const [row] = await this.db.execute(sql`
      select bytes::float8 as bytes, objects from app_storage
      where project_id = ${owner.projectId} and workspace_id = ${owner.workspaceId}`);
    return row && { bytes: Number(row.bytes), objects: Number(row.objects) };
  }

  /** The bucket is the truth. Used for the first write and by a full listing. */
  async set(owner: StorageOwner, bytes: number, objects: number, first = false) {
    await this.db.execute(sql`
      insert into app_storage (project_id, workspace_id, principal_id, bytes, objects)
      values (${owner.projectId}, ${owner.workspaceId}, ${owner.principalId}, ${bytes}, ${objects})
      on conflict (project_id, workspace_id) do ${
        first
          ? sql`nothing`
          : sql`update set bytes = excluded.bytes, objects = excluded.objects,
        principal_id = excluded.principal_id, updated_at = now()`
      }`);
  }

  async claim(owner: StorageOwner, bytes: number, most: { bytes: number; objects: number }) {
    const rows = await this.db.execute(sql`
      update app_storage set bytes = bytes + ${bytes}, objects = objects + 1,
        principal_id = ${owner.principalId}, updated_at = now()
      where project_id = ${owner.projectId} and workspace_id = ${owner.workspaceId}
        and bytes + ${bytes} <= ${most.bytes} and objects < ${most.objects}
      returning objects`);
    return rows.length > 0;
  }

  async release(owner: StorageOwner, bytes: number) {
    await this.db.execute(sql`
      update app_storage set bytes = greatest(0, bytes - ${bytes}), objects = greatest(0, objects - 1), updated_at = now()
      where project_id = ${owner.projectId} and workspace_id = ${owner.workspaceId}`);
  }
}

/** A day of storage in dollars, after the free gigabyte. */
export function storageDay(bytes: number, perGbMonth: number, day: Date) {
  const days = new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return (Math.max(0, bytes / 1e9 - freeStorageGb) * perGbMonth) / days;
}
