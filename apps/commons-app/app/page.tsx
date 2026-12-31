import { CommonsLogo } from "@/components/layout/commons-logo";
import Link from "next/link";
import { Github, MonitorDown } from "lucide-react";
import { FeatureCarousel } from "@/components/landing/feature-carousel";
import { HeroComposer } from "@/components/landing/hero-composer";
import { LandingSidebar } from "@/components/landing/landing-sidebar";
import { DOCS_URL } from "@/lib/docs";

const GITHUB_URL = "https://github.com/Arttribute/agent-commons";

/**
 * The signed-out front door. It is the studio shell, same sidebar and same
 * page canvas, showing what the platform does and ending on the composer a
 * visitor would use once they are inside.
 *
 * Signed-in visitors never reach this page: middleware routes `/` straight to
 * /studio/agents at the edge.
 */
export default function Home() {
  return (
    <div className="h-dvh overflow-hidden bg-page">
      <div className="flex h-dvh">
        <LandingSidebar />

        <main className="flex h-dvh min-w-0 flex-1 flex-col overflow-hidden">
          <header className="flex shrink-0 items-center justify-between gap-4 px-5 pt-5 sm:px-6">
            <Link
              href="/"
              className="flex shrink-0 items-center md:hidden"
              aria-label="Agent Commons"
            >
              <CommonsLogo priority className="h-7 w-auto rounded-md object-contain" />
            </Link>
            <div className="hidden md:block" />

            <nav className="flex items-center gap-0.5 sm:gap-2">
              <a
                href={DOCS_URL}
                target="_blank"
                rel="noreferrer"
                className="rounded-md px-2 py-1.5 text-sm text-stone-600 transition-colors hover:bg-muted hover:text-stone-950 sm:px-3"
              >
                Docs
              </a>
              <Link
                href="/models"
                className="hidden rounded-md px-2 py-1.5 text-sm text-stone-600 transition-colors hover:bg-muted hover:text-stone-950 sm:block sm:px-3 md:hidden lg:block"
              >
                Models
              </Link>
              <Link
                href="/plans"
                className="rounded-md px-2 py-1.5 text-sm text-stone-600 transition-colors hover:bg-muted hover:text-stone-950 sm:px-3"
              >
                Pricing
              </Link>
              <Link
                href="/download/desktop"
                className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-stone-200 bg-white px-2 py-1.5 text-sm text-stone-700 shadow-card transition-colors hover:bg-muted hover:text-stone-950 sm:px-3"
              >
                <MonitorDown className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Download app</span>
                <span className="sm:hidden">App</span>
              </Link>
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noreferrer"
                aria-label="GitHub"
                className="hidden h-8 w-8 items-center justify-center rounded-md text-stone-600 transition-colors hover:bg-muted hover:text-stone-950 sm:flex"
              >
                <Github className="h-4 w-4" />
              </a>
              <Link
                href="/login"
                className="whitespace-nowrap sm:ml-1 rounded-md px-2 py-1.5 text-sm font-medium text-stone-900 transition-colors hover:bg-muted sm:px-3"
              >
                Log in
              </Link>
            </nav>
          </header>

          <div className="flex min-h-0 flex-1 flex-col items-center [justify-content:safe_center] overflow-y-auto px-5 py-4 sm:px-8 sm:py-6">
            <h1 className="shrink-0 text-center text-[1.5rem] font-medium leading-[1.1] tracking-[-0.04em] text-stone-950 dark:text-white sm:text-[1.8rem]">
              One space for your{" "}
              <span className="inline-block rounded-md border border-teal-300/70 dark:border-transparent bg-teal-200 dark:bg-transparent px-[0.18em] leading-[1.15] text-stone-950 dark:text-white">
                agents and knowledge
              </span>
              .
            </h1>

            <div className="mt-5 w-full max-w-[46rem] shrink-0 sm:mt-6">
              <FeatureCarousel />
            </div>

            <div className="mt-6 w-full max-w-[46rem] shrink-0 sm:mt-7">
              <HeroComposer />
            </div>
          </div>

          <footer className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 px-4 pb-3 text-xs text-muted-foreground sm:pb-4">
            <span className="text-sm font-semibold tracking-tight text-foreground">agentcommons</span>
            <Link href="/privacy" className="rounded-sm py-2 underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              Privacy Policy
            </Link>
            <Link href="/terms" className="rounded-sm py-2 underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              Terms
            </Link>
          </footer>
        </main>
      </div>
    </div>
  );
}
