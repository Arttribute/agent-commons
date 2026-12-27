"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { signOut } from "next-auth/react";
import { authPrimaryButtonClass, authSecondaryButtonClass } from "@/components/auth/auth-shell";
import { platform, useAction } from "./ui";

export function AcceptInvite({ token, email, signedInAs, back }: { token: string; email: string; signedInAs: string | null; back: string }) {
  const { busy, problem, run } = useAction();
  const [leaving, setLeaving] = useState(false);
  const other = Boolean(signedInAs) && signedInAs!.toLowerCase() !== email.toLowerCase();
  if (other) return (
    <>
      <p className="mb-5 text-sm leading-6 text-stone-600">This invitation is for {email}, and you are signed in as {signedInAs}. Sign in with the invited address to accept it.</p>
      <button type="button" className={authPrimaryButtonClass} disabled={leaving} onClick={() => { setLeaving(true); void signOut({ callbackUrl: `/login?callbackUrl=${encodeURIComponent(back)}` }); }}>{leaving && <Loader2 className="h-4 w-4 animate-spin" />}Use another account</button>
      <a className={`${authSecondaryButtonClass} mt-2`} href="/developers">Not now</a>
    </>
  );
  return (
    <>
      {problem && <p role="alert" className="mb-4 rounded-[10px] border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{problem}</p>}
      <button type="button" className={authPrimaryButtonClass} disabled={busy} onClick={() => void run(async () => {
        const joined = await platform<{ id: string }>("POST", "invites/accept", { token });
        window.location.assign(`/developers?workspace=${encodeURIComponent(joined.id)}`);
      })}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Join workspace</button>
      <p className="mt-4 text-center text-sm text-stone-500">Signed in as {signedInAs ?? email}</p>
    </>
  );
}
