"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";

type NativeAuthOptions = {
  callbackUrl: string;
  initialOauthQuery: string;
  directGoogle: boolean;
  identityUrl: string;
  appUrl: string;
};

// A page view is not a login attempt. Only issue PKCE cookies and prepare
// Identity when a visitor commits to email or the Identity Google flow.
export function useNativeAuth({
  callbackUrl, initialOauthQuery, directGoogle, identityUrl, appUrl,
}: NativeAuthOptions) {
  const current = useRef<AbortController | null>(null);
  const forwarding = useRef<HTMLFormElement | null>(null);
  const [preparing, setPreparing] = useState<"email" | "google" | null>(null);
  const [prepareError, setPrepareError] = useState("");
  const returnTo = `${appUrl}/auth/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`;

  useEffect(() => () => {
    current.current?.abort();
    current.current = null;
  }, [callbackUrl, initialOauthQuery]);

  async function begin(form?: HTMLFormElement) {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setPreparing(form ? "email" : "google");
    setPrepareError("");
    try {
      if (!form && directGoogle) {
        await signIn("google", { callbackUrl });
        return;
      }

      let query = initialOauthQuery;
      if (!query) {
        const response = await fetch(
          `/api/auth/native/start?format=json&callbackUrl=${encodeURIComponent(callbackUrl)}`,
          { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) }
        );
        if (!response.ok) throw new Error("Identity unavailable");
        const result = await response.json();
        if (typeof result.oauthQuery !== "string" || !result.oauthQuery) {
          throw new Error("Missing authorization query");
        }
        query = result.oauthQuery;
      }
      if (controller.signal.aborted) return;
      if (form) {
        // Keep the normal, validated browser POST directly to Identity.
        // No email, password or name is ever sent to the preparation route.
        if (!form.isConnected || !form.reportValidity()) return;
        const field = form.elements.namedItem("oauth_query");
        if (!(field instanceof HTMLInputElement)) throw new Error("Missing form field");
        field.value = query;
        forwarding.current = form;
        try {
          form.requestSubmit();
        } finally {
          forwarding.current = null;
        }
      } else {
        const target = new URL("/native/sign-in/google", identityUrl);
        target.searchParams.set("app", "commonlabs");
        target.searchParams.set("oauth_query", query);
        target.searchParams.set("return_to", returnTo);
        window.location.assign(target.href);
      }
    } catch {
      if (!controller.signal.aborted) {
        setPrepareError("Could not start sign-in. Please try again.");
      }
    } finally {
      if (current.current === controller) {
        current.current = null;
        setPreparing(null);
      }
    }
  }

  function submitEmail(event: FormEvent<HTMLFormElement>) {
    if (initialOauthQuery || forwarding.current === event.currentTarget) return;
    event.preventDefault();
    void begin(event.currentTarget);
  }

  return { returnTo, preparing, prepareError, submitEmail, continueWithGoogle: () => begin() };
}
