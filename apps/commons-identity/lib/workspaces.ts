import { createHash, randomBytes } from "node:crypto";
import { createCommonsId, normalizeEmail } from "./ids.js";

export type Database = {
  query: (
    text: string,
    values?: unknown[],
  ) => Promise<{ rows: Array<Record<string, any>> }>;
};

/** An expected refusal, with the status and message the caller should see. */
export class PlatformError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 410 | 429 | 503,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const forbidden = (message = "You do not have permission to do this.") =>
  new PlatformError(403, "forbidden", message);

export const ROLES = ["owner", "admin", "member", "billing", "viewer"] as const;
export type Role = (typeof ROLES)[number];

const everyone: readonly Role[] = ROLES;
const builders: readonly Role[] = ["owner", "admin", "member"];
const managers: readonly Role[] = ["owner", "admin"];
const payers: readonly Role[] = ["owner", "admin", "billing"];

/** What each role may do. The web app, API and docs all read this one table. */
export const PERMISSIONS = {
  "workspace.close": ["owner"],
  "workspace.edit": managers,
  "members.read": everyone,
  "members.manage": managers,
  "activity.read": managers,
  "projects.create": builders,
  "projects.manage": managers,
  "keys.read": ["owner", "admin", "member", "viewer"],
  "keys.create": builders,
  "keys.manage": managers,
  "playground.run": builders,
  "logs.read": ["owner", "admin", "member", "viewer"],
  "usage.read": everyone,
  "limits.manage": managers,
  "billing.read": payers,
  "billing.manage": payers,
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;

/** A role we do not know is treated as the least powerful one. */
export function roleOf(value: unknown): Role {
  return ROLES.includes(value as Role) ? (value as Role) : "viewer";
}

export function permissionsFor(role: Role): Permission[] {
  return (Object.keys(PERMISSIONS) as Permission[]).filter((permission) =>
    (PERMISSIONS[permission] as readonly Role[]).includes(role),
  );
}

export const can = (role: Role, permission: Permission) =>
  (PERMISSIONS[permission] as readonly Role[]).includes(role);

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const INVITE_DAYS = 7;
const MOST_TEAMS = 20;
const MOST_MEMBERS = 200;
const INVITES_PER_DAY = 50;

/** Names travel into emails and other people's screens, so links are refused. */
export function cleanName(value: unknown, label = "Name", longest = 60) {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!name) throw new PlatformError(400, "invalid_name", `${label} is required.`);
  if (name.length > longest)
    throw new PlatformError(400, "invalid_name", `${label} can be up to ${longest} characters.`);
  if (/:\/\/|www\.|[<>\u0000-\u001f]/i.test(name))
    throw new PlatformError(400, "invalid_name", `${label} cannot contain links or symbols like < and >.`);
  return name;
}

function slugify(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "workspace"
  );
}

export async function audit(
  database: Database,
  event: {
    workspaceId: string;
    projectId?: string | null;
    userId: string;
    action: string;
    target?: string | null;
    detail?: Record<string, unknown>;
  },
) {
  await database.query(
    `insert into commons_audit_event
       (workspace_id, project_id, actor_user_id, action, target, detail)
     values ($1, $2, $3, $4, $5, $6)`,
    [
      event.workspaceId,
      event.projectId ?? null,
      event.userId,
      event.action,
      event.target ?? null,
      JSON.stringify(event.detail ?? {}),
    ],
  );
}

export async function workspaceFor(
  database: Database,
  workspaceId: string,
  userId: string,
  permission?: Permission,
) {
  const result = await database.query(
    `select w.id, w.name, w.slug, w.kind, w.created_at as "createdAt", m.role
       from commons_workspace w
       join commons_workspace_membership m on m.workspace_id = w.id
      where w.id = $1 and m.user_id = $2 and m.status = 'active'
        and w.closed_at is null`,
    [workspaceId, userId],
  );
  const row = result.rows[0];
  if (!row) throw forbidden("You are not a member of this workspace.");
  const role = roleOf(row.role);
  if (permission && !can(role, permission)) throw forbidden();
  return { ...row, role, permissions: permissionsFor(role) } as {
    id: string;
    name: string;
    slug: string;
    kind: "personal" | "team" | "education";
    createdAt: string;
    role: Role;
    permissions: Permission[];
  };
}

export async function listWorkspaces(database: Database, userId: string) {
  const result = await database.query(
    `select w.id, w.name, w.slug, w.kind, w.created_at as "createdAt", m.role,
            (select count(*)::int from commons_workspace_membership x
              where x.workspace_id = w.id and x.status = 'active') as members,
            (select count(*)::int from commons_project p
              where p.workspace_id = w.id and p.status = 'active') as projects
       from commons_workspace w
       join commons_workspace_membership m on m.workspace_id = w.id
      where m.user_id = $1 and m.status = 'active' and w.closed_at is null
      order by case when w.kind = 'personal' then 0 else 1 end, w.created_at`,
    [userId],
  );
  return result.rows.map((row) => {
    const role = roleOf(row.role);
    return { ...row, role, permissions: permissionsFor(role) };
  });
}

/**
 * A team has its own identity on the API: its projects, agents, files and
 * balance belong to the workspace, never to the person who made it.
 */
export async function createWorkspace(
  database: Database,
  userId: string,
  input: { name?: unknown },
) {
  const name = cleanName(input.name, "Workspace name");
  const owned = await database.query(
    `select count(*)::int as total from commons_workspace w
       join commons_workspace_membership m on m.workspace_id = w.id
      where m.user_id = $1 and m.role = 'owner' and w.kind = 'team' and w.closed_at is null`,
    [userId],
  );
  if (owned.rows[0]!.total >= MOST_TEAMS)
    throw new PlatformError(409, "too_many_workspaces", `You can own up to ${MOST_TEAMS} team workspaces.`);
  const id = createCommonsId("workspace");
  await database.query(
    `with workspace as (
       insert into commons_workspace (id, name, slug, kind)
       values ($1, $2, $3, 'team') returning id
     )
     insert into commons_workspace_membership (id, workspace_id, user_id, role)
     select $4, id, $5, 'owner' from workspace`,
    [id, name, `${slugify(name)}-${randomBytes(3).toString("hex")}`, createCommonsId("membership"), userId],
  );
  await audit(database, { workspaceId: id, userId, action: "workspace.created", target: name });
  return workspaceFor(database, id, userId);
}

export async function renameWorkspace(
  database: Database,
  workspaceId: string,
  userId: string,
  input: { name?: unknown },
) {
  const before = await workspaceFor(database, workspaceId, userId, "workspace.edit");
  const name = cleanName(input.name, "Workspace name");
  await database.query(
    `update commons_workspace set name = $2, updated_at = now() where id = $1`,
    [workspaceId, name],
  );
  await audit(database, {
    workspaceId, userId, action: "workspace.renamed", target: name, detail: { from: before.name },
  });
  return workspaceFor(database, workspaceId, userId);
}

/** Closing stops every key at once. Records stay, so usage can still be explained. */
export async function closeWorkspace(database: Database, workspaceId: string, userId: string) {
  const workspace = await workspaceFor(database, workspaceId, userId, "workspace.close");
  if (workspace.kind === "personal")
    throw new PlatformError(409, "personal_workspace", "Your personal workspace cannot be closed.");
  await database.query(
    `update commons_project_api_key set status = 'revoked', revoked_at = now()
      where status = 'active' and project_id in
        (select id from commons_project where workspace_id = $1)`,
    [workspaceId],
  );
  await database.query(
    `update commons_project set status = 'archived', updated_at = now() where workspace_id = $1`,
    [workspaceId],
  );
  await database.query(
    `update commons_workspace_invite set status = 'revoked'
      where workspace_id = $1 and status = 'pending'`,
    [workspaceId],
  );
  await audit(database, { workspaceId, userId, action: "workspace.closed", target: workspace.name });
  await database.query(
    `update commons_workspace set closed_at = now(), updated_at = now() where id = $1`,
    [workspaceId],
  );
}

export async function listMembers(database: Database, workspaceId: string, userId: string) {
  const workspace = await workspaceFor(database, workspaceId, userId, "members.read");
  const [members, invites] = await Promise.all([
    database.query(
      `select u.id as "userId", coalesce(o.display_name, u.name) as name, u.email,
              coalesce(o.image_url, u.image) as image, m.role, m.created_at as "joinedAt",
              (select count(*)::int from commons_project_api_key k
                 join commons_project p on p.id = k.project_id
                where p.workspace_id = m.workspace_id and k.created_by_user_id = u.id
                  and k.status = 'active' and k.kind = 'standard'
                  and (k.expires_at is null or k.expires_at > now())) as keys
         from commons_workspace_membership m
         join "user" u on u.id = m.user_id
         left join commons_user_profile_override o on o.user_id = u.id
        where m.workspace_id = $1 and m.status = 'active'
        order by m.created_at`,
      [workspaceId],
    ),
    can(workspace.role, "members.manage")
      ? database.query(
          `select i.id, i.email, i.role, i.sent_at as "sentAt", i.expires_at as "expiresAt",
                  i.expires_at <= now() as expired,
                  coalesce(o.display_name, u.name) as "invitedBy"
             from commons_workspace_invite i
             join "user" u on u.id = i.invited_by_user_id
             left join commons_user_profile_override o on o.user_id = u.id
            where i.workspace_id = $1 and i.status = 'pending'
            order by i.created_at desc`,
          [workspaceId],
        )
      : { rows: [] },
  ]);
  return {
    members: members.rows.map((row) => ({ ...row, role: roleOf(row.role), you: row.userId === userId })),
    invites: invites.rows,
  };
}

function inviteRole(value: unknown, inviter: Role): Role {
  if (!ROLES.includes(value as Role))
    throw new PlatformError(400, "invalid_role", "Role must be owner, admin, member, billing or viewer.");
  if (value === "owner" && inviter !== "owner")
    throw forbidden("Only an owner can invite another owner.");
  return value as Role;
}

export async function createInvite(
  database: Database,
  workspaceId: string,
  user: { id: string; emailVerified?: boolean | null },
  input: { email?: unknown; role?: unknown },
) {
  const workspace = await workspaceFor(database, workspaceId, user.id, "members.manage");
  if (workspace.kind === "personal")
    throw new PlatformError(409, "personal_workspace", "Create a team workspace to invite people.");
  if (user.emailVerified === false)
    throw forbidden("Verify your own email address before inviting people.");
  const email = normalizeEmail(typeof input.email === "string" ? input.email : null);
  if (!email || email.length > 254 || !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(email))
    throw new PlatformError(400, "invalid_email", "Enter a valid email address.");
  const role = inviteRole(input.role ?? "member", workspace.role);
  const counts = await database.query(
    `select
       (select count(*)::int from commons_workspace_membership m join "user" u on u.id = m.user_id
         where m.workspace_id = $1 and m.status = 'active' and lower(u.email) = $2) as already,
       (select count(*)::int from commons_workspace_membership
         where workspace_id = $1 and status = 'active') as members,
       (select count(*)::int from commons_workspace_invite
         where invited_by_user_id = $3 and created_at > now() - interval '1 day') as today`,
    [workspaceId, email, user.id],
  );
  const { already, members, today } = counts.rows[0]!;
  if (already) throw new PlatformError(409, "already_member", `${email} is already in this workspace.`);
  if (members >= MOST_MEMBERS)
    throw new PlatformError(409, "workspace_full", `A workspace can have up to ${MOST_MEMBERS} people.`);
  if (today >= INVITES_PER_DAY)
    throw new PlatformError(429, "too_many_invites", "You have sent a lot of invitations today. Try again tomorrow.");
  // One open invitation per address. A new one replaces the old link.
  await database.query(
    `update commons_workspace_invite set status = 'revoked'
      where workspace_id = $1 and email = $2 and status = 'pending'`,
    [workspaceId, email],
  );
  const token = `inv_${randomBytes(32).toString("base64url")}`;
  const created = await database.query(
    `insert into commons_workspace_invite
       (id, workspace_id, email, role, token_hash, invited_by_user_id, expires_at)
     values ($1, $2, $3, $4, $5, $6, now() + $7::interval)
     returning id, email, role, sent_at as "sentAt", expires_at as "expiresAt"`,
    [createCommonsId("invite"), workspaceId, email, role, hash(token), user.id, `${INVITE_DAYS} days`],
  );
  await audit(database, {
    workspaceId, userId: user.id, action: "member.invited", target: email, detail: { role },
  });
  return { invite: created.rows[0]!, token, workspace };
}

export async function renewInvite(
  database: Database,
  workspaceId: string,
  userId: string,
  inviteId: string,
) {
  const workspace = await workspaceFor(database, workspaceId, userId, "members.manage");
  const found = await database.query(
    `select id, sent_at > now() - interval '1 minute' as recent from commons_workspace_invite
      where id = $1 and workspace_id = $2 and status = 'pending'`,
    [inviteId, workspaceId],
  );
  if (!found.rows[0]) throw new PlatformError(404, "invite_not_found", "This invitation is no longer open.");
  if (found.rows[0].recent)
    throw new PlatformError(429, "just_sent", "This invitation was just sent. Wait a minute and try again.");
  const token = `inv_${randomBytes(32).toString("base64url")}`;
  const result = await database.query(
    `update commons_workspace_invite
        set token_hash = $2, sent_at = now(), expires_at = now() + $3::interval
      where id = $1
      returning id, email, role, sent_at as "sentAt", expires_at as "expiresAt"`,
    [inviteId, hash(token), `${INVITE_DAYS} days`],
  );
  return { invite: result.rows[0]!, token, workspace };
}

export async function revokeInvite(
  database: Database,
  workspaceId: string,
  userId: string,
  inviteId: string,
) {
  await workspaceFor(database, workspaceId, userId, "members.manage");
  const result = await database.query(
    `update commons_workspace_invite set status = 'revoked'
      where id = $1 and workspace_id = $2 and status = 'pending' returning email`,
    [inviteId, workspaceId],
  );
  if (!result.rows[0]) throw new PlatformError(404, "invite_not_found", "This invitation is no longer open.");
  await audit(database, { workspaceId, userId, action: "invite.revoked", target: result.rows[0].email });
}

const OPEN_INVITE = `
  select i.id, i.workspace_id as "workspaceId", i.email, i.role, i.status,
         i.expires_at as "expiresAt", i.expires_at <= now() as expired,
         w.name as workspace, w.closed_at is not null as closed,
         coalesce(o.display_name, u.name) as "invitedBy", i.invited_by_user_id as "invitedById"
    from commons_workspace_invite i
    join commons_workspace w on w.id = i.workspace_id
    join "user" u on u.id = i.invited_by_user_id
    left join commons_user_profile_override o on o.user_id = u.id`;

async function openInvite(database: Database, by: { token?: unknown; inviteId?: unknown }) {
  const token = typeof by.token === "string" && /^inv_[A-Za-z0-9_-]{20,80}$/.test(by.token) ? by.token : null;
  const inviteId = typeof by.inviteId === "string" ? by.inviteId : null;
  const result = token
    ? await database.query(`${OPEN_INVITE} where i.token_hash = $1`, [hash(token)])
    : inviteId
      ? await database.query(`${OPEN_INVITE} where i.id = $1`, [inviteId])
      : { rows: [] };
  const invite = result.rows[0];
  if (!invite || invite.closed || invite.status === "revoked")
    throw new PlatformError(404, "invite_not_found", "This invitation is no longer open. Ask for a new one.");
  if (invite.status === "accepted")
    throw new PlatformError(410, "invite_used", "This invitation has already been accepted.");
  if (invite.expired)
    throw new PlatformError(410, "invite_expired", "This invitation has expired. Ask for a new one.");
  return invite;
}

/** Enough to show who is asking. The token itself is the proof of receipt. */
export async function lookupInvite(database: Database, token: unknown) {
  const { workspace, email, role, invitedBy, expiresAt } = await openInvite(database, { token });
  return { workspace, email, role, invitedBy, expiresAt };
}

export async function invitesFor(database: Database, user: { email?: string | null; emailVerified?: boolean | null }) {
  const email = normalizeEmail(user.email);
  if (!email || !user.emailVerified) return [];
  const result = await database.query(
    `${OPEN_INVITE} where i.email = $1 and i.status = 'pending'
       and i.expires_at > now() and w.closed_at is null order by i.created_at desc`,
    [email],
  );
  return result.rows.map(({ id, workspace, role, invitedBy, expiresAt }) => ({
    id, workspace, role, invitedBy, expiresAt,
  }));
}

export async function acceptInvite(
  database: Database,
  user: { id: string; email?: string | null; emailVerified?: boolean | null },
  by: { token?: unknown; inviteId?: unknown },
) {
  const invite = await openInvite(database, by);
  if (normalizeEmail(user.email) !== invite.email)
    throw new PlatformError(403, "wrong_account", `This invitation is for ${invite.email}. Sign in with that address to accept it.`);
  if (invite.role === "owner") {
    const sender = await database.query(
      `select 1 from commons_workspace_membership
        where workspace_id = $1 and user_id = $2 and role = 'owner' and status = 'active'`,
      [invite.workspaceId, invite.invitedById],
    );
    if (!sender.rows[0])
      throw new PlatformError(410, "invite_expired", "The person who invited you no longer owns this workspace. Ask a current owner for a new invitation.");
  }
  // A link that arrived by email proves the address. The in-app list does not.
  if (!by.token && !user.emailVerified) throw forbidden("Verify your email address first.");
  const claimed = await database.query(
    `update commons_workspace_invite
        set status = 'accepted', accepted_by_user_id = $2, accepted_at = now()
      where id = $1 and status = 'pending' returning id`,
    [invite.id, user.id],
  );
  if (!claimed.rows[0])
    throw new PlatformError(410, "invite_used", "This invitation has already been accepted.");
  await database.query(
    `insert into commons_workspace_membership (id, workspace_id, user_id, role)
     values ($1, $2, $3, $4)
     on conflict (workspace_id, user_id) do update
       set role = case when commons_workspace_membership.status = 'active'
                       then commons_workspace_membership.role else excluded.role end,
           status = 'active', updated_at = now()`,
    [createCommonsId("membership"), invite.workspaceId, user.id, invite.role],
  );
  await audit(database, {
    workspaceId: invite.workspaceId, userId: user.id, action: "member.joined",
    target: invite.email, detail: { role: invite.role },
  });
  return workspaceFor(database, invite.workspaceId, user.id);
}

async function memberOf(database: Database, workspaceId: string, memberId: string) {
  const result = await database.query(
    `select m.role, u.email from commons_workspace_membership m join "user" u on u.id = m.user_id
      where m.workspace_id = $1 and m.user_id = $2 and m.status = 'active'`,
    [workspaceId, memberId],
  );
  if (!result.rows[0]) throw new PlatformError(404, "member_not_found", "This person is not in the workspace.");
  return { email: result.rows[0].email as string, role: roleOf(result.rows[0].role) };
}

export async function changeRole(
  database: Database,
  workspaceId: string,
  userId: string,
  memberId: string,
  next: unknown,
) {
  const workspace = await workspaceFor(database, workspaceId, userId, "members.manage");
  if (!ROLES.includes(next as Role))
    throw new PlatformError(400, "invalid_role", "Choose owner, admin, member, billing or viewer.");
  const role = next as Role;
  const member = await memberOf(database, workspaceId, memberId);
  if ((member.role === "owner" || role === "owner") && workspace.role !== "owner")
    throw forbidden("Only an owner can change who owns the workspace.");
  // The check and the change are one statement, so two owners stepping down at
  // the same moment cannot leave a workspace without one.
  const changed = await database.query(
    `with owners as (
       select user_id from commons_workspace_membership
        where workspace_id = $1 and role = 'owner' and status = 'active' for update
     )
     update commons_workspace_membership set role = $3, updated_at = now()
      where workspace_id = $1 and user_id = $2 and status = 'active'
        and ($3 = 'owner' or role <> 'owner' or (select count(*) from owners) > 1)
      returning user_id`,
    [workspaceId, memberId, role],
  );
  if (!changed.rows[0])
    throw new PlatformError(409, "last_owner", "A workspace needs at least one owner. Make someone else an owner first.");
  if (member.role !== role)
    await audit(database, {
      workspaceId, userId, action: "member.role_changed", target: member.email,
      detail: { from: member.role, to: role },
    });
}

/**
 * Makes someone else the owner and changes the caller's own role in the same
 * statement, so the workspace always has an owner and never two by accident.
 */
export async function handOver(
  database: Database,
  workspaceId: string,
  userId: string,
  input: { userId?: unknown; role?: unknown },
) {
  const workspace = await workspaceFor(database, workspaceId, userId);
  if (workspace.kind === "personal")
    throw new PlatformError(409, "personal_workspace", "Your personal workspace is always yours. Move the project to a team workspace first.");
  if (workspace.role !== "owner") throw forbidden("Only an owner can hand over the workspace.");
  const next = (input.role ?? "admin") as Role;
  if (!ROLES.includes(next) || next === "owner")
    throw new PlatformError(400, "invalid_role", "Your own role afterwards can be admin, member, billing or viewer.");
  if (typeof input.userId !== "string" || input.userId === userId)
    throw new PlatformError(400, "invalid_person", "Choose the person who takes over.");
  const member = await memberOf(database, workspaceId, input.userId);
  const changed = await database.query(
    `with owners as (
       select user_id from commons_workspace_membership
        where workspace_id = $1 and role = 'owner' and status = 'active' for update
     )
     update commons_workspace_membership
        set role = case when user_id = $2 then 'owner' else $4 end, updated_at = now()
      where workspace_id = $1 and user_id in ($2, $3) and status = 'active'
        and exists (select 1 from owners where user_id = $3)
        and (select count(*) from commons_workspace_membership
              where workspace_id = $1 and user_id = $2 and status = 'active') = 1
      returning user_id`,
    [workspaceId, input.userId, userId, next],
  );
  if (changed.rows.length !== 2)
    throw new PlatformError(409, "try_again", "The team has just changed. Reload the page and try again.");
  await audit(database, {
    workspaceId, userId, action: "workspace.handed_over", target: member.email,
    detail: { role: next },
  });
}

/** Used for removing someone and for leaving. */
export async function removeMember(
  database: Database,
  workspaceId: string,
  userId: string,
  memberId: string,
  options: { revokeKeys: boolean },
) {
  const leaving = userId === memberId;
  const workspace = await workspaceFor(
    database, workspaceId, userId, leaving ? undefined : "members.manage",
  );
  if (workspace.kind === "personal")
    throw new PlatformError(409, "personal_workspace", "You cannot leave your personal workspace.");
  const member = await memberOf(database, workspaceId, memberId);
  if (member.role === "owner" && workspace.role !== "owner")
    throw forbidden("Only an owner can remove another owner.");
  const removed = await database.query(
    `with owners as (
       select user_id from commons_workspace_membership
        where workspace_id = $1 and role = 'owner' and status = 'active' for update
     )
     delete from commons_workspace_membership
      where workspace_id = $1 and user_id = $2
        and (role <> 'owner' or (select count(*) from owners) > 1)
      returning user_id`,
    [workspaceId, memberId],
  );
  if (!removed.rows[0])
    throw new PlatformError(409, "last_owner", "A workspace needs at least one owner. Make someone else an owner first.");
  // Playground keys belong to a person's session, so they always go.
  const keys = await database.query(
    `update commons_project_api_key set status = 'revoked', revoked_at = now()
      where created_by_user_id = $2 and status = 'active' and (kind = 'playground' or $3)
        and project_id in (select id from commons_project where workspace_id = $1)
      returning kind`,
    [workspaceId, memberId, options.revokeKeys],
  );
  await audit(database, {
    workspaceId, userId, action: leaving ? "member.left" : "member.removed", target: member.email,
    detail: { keysRevoked: keys.rows.filter((key) => key.kind === "standard").length },
  });
}

export async function listActivity(
  database: Database,
  workspaceId: string,
  userId: string,
  before?: string,
) {
  await workspaceFor(database, workspaceId, userId, "activity.read");
  const cursor = before && /^\d{1,18}$/.test(before) ? before : null;
  const result = await database.query(
    `select a.id::text as id, a.action, a.target, a.detail, a.project_id as "projectId",
            p.name as project, a.created_at as "createdAt",
            coalesce(o.display_name, u.name, 'Someone') as actor, u.email as "actorEmail"
       from commons_audit_event a
       left join "user" u on u.id = a.actor_user_id
       left join commons_user_profile_override o on o.user_id = u.id
       left join commons_project p on p.id = a.project_id
      where a.workspace_id = $1 and ($2::bigint is null or a.id < $2::bigint)
      order by a.id desc limit 51`,
    [workspaceId, cursor],
  );
  const events = result.rows.slice(0, 50);
  return { events, next: result.rows.length > 50 ? events[49]!.id : null };
}
