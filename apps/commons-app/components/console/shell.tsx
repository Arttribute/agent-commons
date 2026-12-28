"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowUpRight, BookOpen, Bot, Menu, Search } from "lucide-react";
import { CommonsLogo } from "@/components/layout/commons-logo";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { DOCS_URL } from "@/lib/docs";
import { openCommonsCopilot } from "@/lib/commons-copilot-events";
import { cn } from "@/lib/utils";
import { ConsoleLink, ConsoleProvider, useConsole } from "./context";
import { InviteBanner } from "./invites";
import { activeItem, navigation } from "./nav";
import { Palette } from "./palette";
import { Switcher } from "./switcher";

export function ConsoleShell({ children }: { children: React.ReactNode }) {
  return <ConsoleProvider><Frame>{children}</Frame></ConsoleProvider>;
}

function Frame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [menu, setMenu] = useState(false);
  const [finding, setFinding] = useState(false);
  useEffect(() => setMenu(false), [pathname]);
  return (
    <div className="flex h-app flex-col overflow-hidden bg-page text-foreground md:flex-row">
      <a href="#console-main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground">Skip to content</a>
      <aside className="hidden w-[268px] shrink-0 flex-col border-r border-border bg-sidebar md:flex lg:w-[290px]"><Side find={() => setFinding(true)} /></aside>
      <div className="flex h-14 shrink-0 items-center gap-1 border-b border-border bg-sidebar px-2 md:hidden">
        <button type="button" aria-label="Open menu" onClick={() => setMenu(true)} className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-accent"><Menu className="h-5 w-5" strokeWidth={1.75} /></button>
        <Brand className="min-w-0 flex-1" />
        <button type="button" aria-label="Search" onClick={() => setFinding(true)} className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-accent"><Search className="h-[18px] w-[18px]" strokeWidth={1.75} /></button>
      </div>
      <Sheet open={menu} onOpenChange={setMenu}>
        <SheetContent side="left" className="flex w-[280px] flex-col bg-sidebar p-0 data-[state=open]:duration-200 sm:max-w-[280px]">
          <SheetTitle className="sr-only">Menu</SheetTitle><SheetDescription className="sr-only">Pages of the developer console</SheetDescription>
          <Side find={() => { setMenu(false); setFinding(true); }} onPicked={() => setMenu(false)} />
        </SheetContent>
      </Sheet>
      <main id="console-main" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <InviteBanner />
        <div className="min-h-0 flex-1">{children}</div>
      </main>
      <Palette open={finding} onOpenChange={setFinding} />
    </div>
  );
}

const Brand = ({ className }: { className?: string }) => (
  <ConsoleLink href="/developers" className={cn("flex items-center gap-2 rounded-lg py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}>
    <CommonsLogo priority className="h-8 w-auto rounded-md object-contain" />
    <span className="truncate rounded-full border border-border px-1.5 py-px font-space text-[11px] font-medium text-muted-foreground">Developers</span>
  </ConsoleLink>
);

function Side({ find, onPicked }: { find: () => void; onPicked?: () => void }) {
  const { can, workspace } = useConsole();
  const active = activeItem(usePathname());
  const row = "flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <>
      <div className="shrink-0 space-y-3 px-3 pt-4">
        <Brand className="w-fit px-1" />
        <Switcher onPicked={onPicked} />
        <button type="button" onClick={find} className={cn(row, "w-full text-muted-foreground hover:bg-accent hover:text-foreground")}>
          <Search className="h-4 w-4" strokeWidth={1.75} />Search<kbd className="ml-auto hidden rounded border border-border px-1 font-sans text-[11px] md:inline">⌘K</kbd>
        </button>
      </div>
      <nav aria-label="Developer console" className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3 pb-4 pt-1 [@media(max-height:860px)]:space-y-2 [@media(max-height:860px)]:pb-1">
        {navigation.map((group, i) => {
          const items = group.items.filter((item) => !item.needs || !workspace || can(item.needs));
          if (!items.length) return null;
          return (
            <div key={i}>
              {group.label && <p className="mb-1 px-2.5 text-xs text-muted-foreground">{group.label}</p>}
              <ul className="space-y-0.5">
                {items.map(({ href, label, icon: Icon }) => (
                  <li key={href}>
                    <ConsoleLink href={href} aria-current={active === href ? "page" : undefined}
                      className={cn(row, active === href ? "bg-accent font-medium text-foreground" : "text-stone-600 hover:bg-accent/60 hover:text-foreground")}>
                      <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />{label}
                    </ConsoleLink>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="shrink-0 space-y-0.5 border-t border-border px-3 py-3">
        <button type="button" onClick={() => { onPicked?.(); openCommonsCopilot(); }} className={cn(row, "w-full text-stone-600 hover:bg-accent/60 hover:text-foreground")}><Bot className="h-4 w-4" strokeWidth={1.75} />Ask Copilot</button>
        <a href={DOCS_URL} target="_blank" rel="noreferrer" className={cn(row, "text-stone-600 hover:bg-accent/60 hover:text-foreground")}><BookOpen className="h-4 w-4" strokeWidth={1.75} />Docs<ArrowUpRight className="ml-auto h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} /></a>
        <Link href="/new" className={cn(row, "text-stone-600 hover:bg-accent/60 hover:text-foreground")}><ArrowLeft className="h-4 w-4" strokeWidth={1.75} />Back to Studio</Link>
      </div>
    </>
  );
}
