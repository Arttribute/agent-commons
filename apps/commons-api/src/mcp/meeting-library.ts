import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { DatabaseService } from '~/modules/database';

export type MeetingAsset = {
  grantId: string; itemId: string; agentId: string; label: string;
  kind: string; firstPage: number; lastPage: number; expiresAt: Date | null;
};
const fields = sql`g.grant_id as "grantId", g.item_id as "itemId", g.agent_id as "agentId",
  g.label, i.kind, g.first_page as "firstPage", g.last_page as "lastPage", g.expires_at as "expiresAt"`;
// Only directly owned assets. A read grant or shared workspace is insufficient.
// Changing the original, deleting, quarantining, expiry and transfers all fail closed.
export const liveAssets = sql`meeting_asset g
    join library_item i on i.item_id = g.item_id and i.owner_user_id = g.owner_id
      and i.sha256 = g.version and i.deleted_at is null and i.status in ('ready','partial')
    join agent a on a.agent_id = g.agent_id and coalesce(nullif(a.owner_user_id,''),a.owner) = g.owner_id
    where (g.expires_at is null or g.expires_at > now())`;

export async function meetingAssets(db: DatabaseService, ownerId: string, agentId: string, grantId?: string) {
  return db.execute<MeetingAsset & { version: string }>(sql`select ${fields}, g.version from ${liveAssets}
    and g.owner_id=${ownerId} and g.agent_id=${agentId}
    ${grantId ? sql`and g.grant_id=${grantId}` : sql``} order by g.created_at desc`);
}

export async function assetPermissions(db: DatabaseService, ownerId: string, itemId: string, input?: unknown) {
  const invalid = () => new BadRequestException('Choose a meeting name, agent, page range and duration.');
  const [item] = await db.execute<{ kind: string; sha256: string; size: number; status: string; available: boolean }>(sql`
    select kind, sha256, size_bytes as size, status, exists (
      select 1 from library_blob b where b.item_id=i.item_id and b.storage_provider='s3' and (
        (i.kind='pdf' and b.role='pdf_page_image') or
        (i.kind='presentation' and (b.role='presentation_slide_image' or (b.role='original' and lower(i.name) like '%.pptx'))) or
        (i.kind='spreadsheet' and b.role='original' and lower(i.name) like '%.xlsx') or
        (i.kind='image' and b.role='original' and b.mime_type in ('image/jpeg','image/png','image/webp'))
      )) as available from library_item i where item_id=${itemId}
      and owner_user_id=${ownerId} and deleted_at is null`);
  if (!item) throw new ForbiddenException();
  const supported = item.available && ['image','presentation','spreadsheet','pdf'].includes(item.kind) &&
    ['ready','partial'].includes(item.status) && item.size <= 12_000_000;
  if (input !== undefined) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
    const { action, agentId, label, firstPage = 1, lastPage = 100, duration, grantId, ...extra } = input as Record<string, unknown>;
    if (Object.keys(extra).length) throw invalid();
    if (action === 'revoke') {
      if (Object.keys(input).length !== 2 || typeof grantId !== 'string' ||
          !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(grantId)) throw invalid();
      await db.execute(sql`delete from meeting_asset where owner_id=${ownerId} and item_id=${itemId} and grant_id=${grantId}`);
    } else {
      if (action !== 'allow' || !supported || grantId !== undefined ||
          typeof agentId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(agentId) ||
          typeof label !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,79}$/u.test(label) ||
          typeof firstPage !== 'number' || typeof lastPage !== 'number' ||
          !Number.isInteger(firstPage) || !Number.isInteger(lastPage) || firstPage < 1 ||
          firstPage > lastPage || lastPage > 100 || (item.kind === 'image' && firstPage !== 1) ||
          (duration !== 'hour' && duration !== 'day' && duration !== 'always')) throw invalid();
      const [granted] = await db.execute(sql`insert into meeting_asset
        (owner_id,agent_id,item_id,version,label,first_page,last_page,expires_at)
        select ${ownerId},a.agent_id,${itemId},${item.sha256},${label.trim()},${firstPage},${item.kind === 'image' ? 1 : lastPage},
          ${duration === 'always' ? sql`null::timestamptz` : duration === 'day' ? sql`now()+interval '1 day'` : sql`now()+interval '1 hour'`}
        from agent a where a.agent_id=${agentId} and coalesce(nullif(a.owner_user_id,''),a.owner)=${ownerId}
        on conflict (owner_id,agent_id,item_id) do update set grant_id=gen_random_uuid(),version=excluded.version,
          label=excluded.label,first_page=excluded.first_page,last_page=excluded.last_page,
          expires_at=excluded.expires_at,created_at=now() returning 1`);
      if (!granted) throw new ForbiddenException();
    }
  }
  const assets = await db.execute<MeetingAsset>(sql`select ${fields} from ${liveAssets}
    and g.owner_id=${ownerId} and g.item_id=${itemId} order by g.created_at desc`);
  return { supported, assets };
}
