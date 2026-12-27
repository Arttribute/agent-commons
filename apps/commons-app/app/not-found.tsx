import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-page px-6 py-16 text-center text-foreground">
      <p className="font-mono text-xs text-muted-foreground">404</p>
      <h1 className="mt-3 text-2xl font-medium tracking-tight">We can&apos;t find that page</h1>
      <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">It may have moved, or the address has a typo.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button asChild className="h-9 rounded-lg"><Link href="/">Go home</Link></Button>
        <Button asChild variant="outline" className="h-9 rounded-lg bg-white"><a href="https://docs.agentcommons.io/docs">Read the docs</a></Button>
      </div>
    </main>
  );
}
