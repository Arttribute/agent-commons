import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/auth";
import { AuthShell, AuthTitle, authPrimaryButtonClass, authSecondaryButtonClass } from "@/components/auth/auth-shell";
import { AcceptInvite } from "@/components/console/accept-invite";

// The address holds a secret, so it is not passed on or indexed.
export const metadata: Metadata = { title: "Join a workspace", referrer: "no-referrer", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type Invite = { workspace: string; email: string; role: string; invitedBy: string | null; expiresAt: string };

async function find(token: string): Promise<{ invite?: Invite; problem?: string }> {
  const origin = (process.env.COMMONS_IDENTITY_ISSUER ?? "https://auth.agentcommons.io").replace(/\/api\/auth\/?$/, "").replace(/\/$/, "");
  const response = await fetch(`${origin}/api/platform/invites/lookup`, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) }).catch(() => null);
  if (!response || response.status >= 500) return { problem: "The invitation could not be checked. Try again in a moment." };
  const body = await response.json().catch(() => ({}));
  if (!response.ok) return { problem: body?.error?.message ?? body?.message ?? "This invitation no longer works. Ask for a new one." };
  return { invite: body.data };
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token } = await searchParams;
  const { invite, problem } = typeof token === "string" && token.length < 300 ? await find(token) : { invite: undefined, problem: "This link is missing its invitation. Open it again from the email." };
  if (!invite) return (
    <AuthShell><AuthTitle description={problem}>Invitation not available</AuthTitle><Link className={authSecondaryButtonClass} href="/developers">Open your workspaces</Link></AuthShell>
  );
  const user = (await auth())?.user;
  const back = `/invite?token=${encodeURIComponent(token as string)}`;
  const article = /^[aeiou]/i.test(invite.role) ? "an" : "a";
  return (
    <AuthShell>
      <AuthTitle description={`${invite.invitedBy ?? "A teammate"} invited you as ${article} ${invite.role}.`}>{`Join ${invite.workspace}`}</AuthTitle>
      {user?.id ? <AcceptInvite token={token as string} email={invite.email} signedInAs={user.email ?? null} back={back} />
        : <><Link className={authPrimaryButtonClass} href={`/login?callbackUrl=${encodeURIComponent(back)}`}>Sign in to join</Link><p className="mt-4 text-center text-sm leading-6 text-stone-500">Use {invite.email}. New here? The same button creates your account.</p></>}
    </AuthShell>
  );
}
