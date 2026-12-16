import { auth } from "@/lib/auth";
import Link from "next/link";

export default async function Connected() {
  const session = await auth();
  const ready =
    session?.user?.identityUserId &&
    session.accessToken &&
    !session.accessTokenError;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-3 p-6">
      <h1 className="text-xl font-semibold">
        {ready ? "Connected to Agent Commons" : "Connection incomplete"}
      </h1>
      <p>
        {ready
          ? "You can close this tab and retry your action in CommonLab."
          : "Return to your lab and sign in again with the same Commons account."}
      </p>
      <Link className="underline" href="/labs">
        Open CommonLab
      </Link>
    </main>
  );
}
