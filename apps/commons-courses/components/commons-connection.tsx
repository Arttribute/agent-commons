"use client";

import { getSession, useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import { X } from "lucide-react";

function serializeRenewal<T>(renew: () => Promise<T>) {
  return navigator.locks
    ? navigator.locks.request("commonlab-session", renew)
    : renew();
}

const reconnectEvent = "commonlab:reconnect";

// Persist a possible rotation before starting a transfer. Never replay a
// write, credit purchase or job if a remote service rejects the request.
export async function commonsRequest(url: string, init: RequestInit) {
  if (url === "/api/code-lab/artifacts") {
    await serializeRenewal(() => getSession({ broadcast: false }));
  }
  const response = await fetch(url, init);
  if (response.status === 401) {
    const data = await response
      .clone()
      .json()
      .catch(() => null);
    if (data?.code === "commons_reconnect")
      window.dispatchEvent(new Event(reconnectEvent));
  }
  return response;
}

export function CommonsConnection() {
  const { data, update } = useSession();
  const [open, setOpen] = useState(false);
  const expiry = data?.accessTokenExpiresAt;
  const problem = data?.accessTokenError;
  const retry = data?.refreshRetryAt;
  useEffect(() => {
    if (problem === "RefreshTokenRejected" || (!expiry && !retry)) return;
    const due = retry ?? expiry! - 45000;
    let timer: ReturnType<typeof setTimeout>;
    let active = true;
    const schedule = () => {
      clearTimeout(timer);
      if (!active || document.hidden) return;
      timer = setTimeout(
        async () => {
          try {
            const result = await serializeRenewal(() => update());
            if (result) return;
          } catch {
            /* A tab can wake up offline. */
          }
          if (active) timer = setTimeout(schedule, 30000);
        },
        Math.max(1000, due - Date.now()),
      );
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [expiry, problem, retry, update]);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(reconnectEvent, show);
    return () => window.removeEventListener(reconnectEvent, show);
  }, []);
  if (!open) return null;
  return (
    <aside
      role="alert"
      className="fixed left-1/2 top-4 z-[150] w-[min(94vw,420px)] -translate-x-1/2 rounded-2xl border border-stone-200 bg-white p-4 text-sm text-stone-900 shadow-xl"
    >
      <button
        type="button"
        aria-label="Dismiss connection notice"
        onClick={() => setOpen(false)}
        className="float-right rounded p-1"
      >
        <X size={16} />
      </button>
      <strong>Connect to Agent Commons</strong>
      <p className="mb-3 mt-1 text-stone-600">
        Use the same account in the new tab. Return here and try again. Your
        work stays open.
      </p>
      <a
        href="/api/auth/native/start?direct=1&callbackUrl=%2Fauth%2Fconnected"
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => setOpen(false)}
        className="inline-block rounded-lg bg-stone-900 px-3 py-2 font-medium text-white"
      >
        {data?.user ? "Reconnect Commons" : "Sign in with Commons"}
      </a>
    </aside>
  );
}
