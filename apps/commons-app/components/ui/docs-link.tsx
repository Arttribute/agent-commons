import { ArrowUpRight, BookOpen } from "lucide-react";
import { docsUrl, type DocsTopic } from "@/lib/docs";
import { cn } from "@/lib/utils";

/** A link in running text to the part of the docs that explains something. */
export function DocsLink({ to, children = "Learn more", className }: { to: DocsTopic; children?: React.ReactNode; className?: string }) {
  return (
    <a href={docsUrl(to)} target="_blank" rel="noreferrer"
      className={cn("inline-flex items-center gap-0.5 whitespace-nowrap font-medium text-foreground underline underline-offset-4", className)}>
      {children}<ArrowUpRight aria-hidden className="h-3 w-3" strokeWidth={1.75} /><span className="sr-only"> in the docs, opens in a new tab</span>
    </a>
  );
}

/** The quiet link beside a page's actions that opens its guide. */
export function DocsButton({ to, about, className }: { to: DocsTopic; about: string; className?: string }) {
  return (
    <a href={docsUrl(to)} target="_blank" rel="noreferrer" aria-label={`${about} docs, opens in a new tab`} title="Read the docs"
      className={cn("inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}>
      <BookOpen aria-hidden className="h-4 w-4" strokeWidth={1.75} /><span className="hidden sm:inline">Docs</span>
    </a>
  );
}
