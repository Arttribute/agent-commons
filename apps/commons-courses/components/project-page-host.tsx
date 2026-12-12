"use client";
import { useCallback, useEffect, useState } from "react";
import {
  ProjectPageFrame,
  PublicPageChat,
  type ProjectPageFrameSession,
} from "@agent-commons/ui";
import "@agent-commons/ui/styles.css";
import type { PublicPage } from "@/lib/project-pages";
import { projectShowcaseRequest } from "@/lib/project-showcase-bridge";
export function ProjectPageHost({
  page,
  session,
}: {
  page: PublicPage;
  session?: ProjectPageFrameSession;
  commonsUrl: string;
}) {
  const [open, setOpen] = useState(false);
  const request = useCallback(() => setOpen(true), []);
  useEffect(() => {
    let disposed = false;
    const receive = async (event: MessageEvent) => {
      const iframe = document.querySelector(
        "[data-commons-page-host] iframe",
      ) as HTMLIFrameElement | null;
      const request = projectShowcaseRequest(
        event,
        iframe?.contentWindow,
        session?.nonce,
        new URL(page.entryUrl).origin,
        page.registrationUrl,
      );
      if (!request) return;
      let data = null;
      try {
        const response = await fetch(
          `/api/v1/public-events/${request.slug}/showcase${request.cohortId ? "?cohort=" + encodeURIComponent(request.cohortId) : ""}`,
          { credentials: "omit", cache: "no-store" },
        );
        if (response.ok) data = (await response.json()).data;
      } catch {
        /* Unavailable showcases stay hidden on the public page. */
      }
      if (!disposed)
        (event.source as Window).postMessage(
          {
            type: "commons-page:showcase-reply",
            nonce: session?.nonce,
            id: request.id,
            data,
          },
          "*",
        );
    };
    window.addEventListener("message", receive);
    return () => {
      disposed = true;
      window.removeEventListener("message", receive);
    };
  }, [page.entryUrl, page.registrationUrl, session?.nonce]);
  useEffect(() => {
    // The child frame has installed its normal bridge before this effect runs.
    window.dispatchEvent(
      new CustomEvent("commons-page:hydrated", {
        detail: { nonce: session?.nonce },
      }),
    );
  }, [session?.nonce]);
  return (
    <div
      data-commons-page-host
      className="w-full overflow-hidden bg-white supports-[height:100dvh]:[--commons-page-height:100dvh]"
      style={{ height: "var(--commons-page-height, 100vh)" }}
    >
      <ProjectPageFrame
        page={page}
        session={session}
        onChatDraftRequest={request}
      />
      <PublicPageChat
        page={page}
        open={open}
        onOpenChange={setOpen}
        apiBase="/api"
      />
    </div>
  );
}
