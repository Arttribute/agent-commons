"use client";

import { Loader2 } from "lucide-react";
import { AuthShell, AuthTitle, authPrimaryButtonClass, authSecondaryButtonClass } from "@/components/auth/auth-shell";
import { accountBrand } from "@/lib/brand-icons";
import { describeOAuthScope } from "@/lib/oauth-scope-labels";

import { Suspense, useState, useEffect, useCallback } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { OAuthProvider, OAuthProviderDetails } from "@/types/oauth";
import { useToast } from "@/hooks/use-toast";
import { connectOAuth } from "@/lib/connect-oauth";
import { safeInternalReturnUrl } from "@/lib/safe-return-url";

function OAuthConnectContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const { status } = useSession();
  const [provider, setProvider] = useState<OAuthProviderDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const providerKey = searchParams.get("provider");
  const returnUrl = safeInternalReturnUrl(searchParams.get("returnUrl"));
  const requestedScopes = searchParams.get("scopes");
  // Never let a link label impersonate another service on a consent screen.
  const requestedLabel = searchParams.get("label");
  const toolLabel = providerKey && ["google_workspace", "google", "google_oauth"].includes(providerKey) &&
    requestedLabel && ["Gmail", "Google Drive", "Google Calendar", "Google Meet", "Google Sheets"].includes(requestedLabel)
    ? requestedLabel : undefined;

  const fetchProvider = useCallback(
    async (key: string) => {
      try {
        let res = await fetch(`/api/oauth/providers/${key}`);
        if (!res.ok && key === "google_workspace") {
          const providersRes = await fetch("/api/oauth/providers");
          const providersData = await providersRes.json().catch(() => ({}));
          const alias = providersData.providers?.find((item: OAuthProvider) =>
            ["google_workspace", "google", "google_oauth"].includes(
              item.providerKey,
            ),
          );
          if (alias?.providerKey && alias.providerKey !== key) {
            res = await fetch(`/api/oauth/providers/${alias.providerKey}`);
          }
        }
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || "Failed to fetch provider");
        }
        const data = await res.json();
        setProvider(data.provider);
      } catch (error) {
        console.error("Error fetching provider:", error);
        toast({
          title: "Error",
          description: "Failed to load OAuth provider",
          variant: "destructive",
        });
        router.push(returnUrl);
      } finally {
        setLoading(false);
      }
    },
    [returnUrl, router, toast],
  );

  useEffect(() => {
    if (!providerKey || !/^[a-z0-9_-]+$/.test(providerKey)) {
      toast({
        title: "Error",
        description: "Missing provider parameter",
        variant: "destructive",
      });
      router.push(returnUrl);
      return;
    }

    // Fetch provider details
    fetchProvider(providerKey);
  }, [fetchProvider, providerKey, returnUrl, router, toast]);

  useEffect(() => {
    if (status !== "unauthenticated") return;
    window.sessionStorage.setItem("oauthReturnUrl", returnUrl);
    if (toolLabel)
      window.sessionStorage.setItem("oauthProviderLabel", toolLabel);
    const current = `${window.location.pathname}${window.location.search}`;
    window.location.href = `/api/auth/native/start?direct=1&callbackUrl=${encodeURIComponent(current)}`;
  }, [returnUrl, status, toolLabel]);

  const handleConnect = async () => {
    if (!providerKey || !provider) return;
    if (status !== "authenticated") {
      const current = `${window.location.pathname}${window.location.search}`;
      window.location.href = `/api/auth/native/start?direct=1&callbackUrl=${encodeURIComponent(current)}`;
      return;
    }

    setConnecting(true);
    setError(null);

    try {
      const scopes = requestedScopes
        ? requestedScopes
            .split(/\s+/)
            .map((scope) => scope.trim())
            .filter(Boolean)
        : provider.defaultScopes;
      await connectOAuth(provider.providerKey, scopes, toolLabel || provider.displayName, returnUrl);
    } catch (error) {
      console.error("Error connecting:", error);
      const message =
        error instanceof Error
          ? error.message
          : "Failed to connect to OAuth provider";
      setError(message);
      toast({
        title: "Error",
        description: message,
        variant: "destructive",
      });
      setConnecting(false);
    }
  };

  if (loading) {
    return (
      <AuthShell className="flex justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-stone-400" />
      </AuthShell>
    );
  }

  if (!provider) {
    return null;
  }

  const Mark = accountBrand(provider.providerKey)?.icon;
  const workspace = ["google", "google_workspace", "google_oauth"].includes(provider.providerKey);
  const meetingAccount = ["zoom", "teams"].includes(provider.providerKey);
  const identityScopes = workspace ? ["openid", "email"] : meetingAccount ? provider.defaultScopes : [];
  const permissions = requestedScopes ? requestedScopes.split(/\s+/).filter(Boolean) : provider.defaultScopes;
  const pending = permissions.some((scope) => provider.pendingScopes?.includes(scope));
  const scopes = [...identityScopes, ...permissions]
    .map(describeOAuthScope)
    .filter((scope, index, all) => all.indexOf(scope) === index);

  return (
    <AuthShell>
      {Mark && <Mark size={40} className="mb-4 dark:!invert-0" />}
      <AuthTitle description={workspace
        ? "Google tools share one account. Disconnect them together in Studio → Tools."
        : meetingAccount ? "These permissions are for your private meeting controls. You can disconnect in Studio → Tools."
        : "Choose which actions each agent can use. Disconnect at any time in Studio → Tools."}>
        Connect {toolLabel || provider.displayName}
      </AuthTitle>
      {status === "unauthenticated" && (
        <p className="mb-4 flex items-center gap-2 text-sm text-stone-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Preparing a secure connection
        </p>
      )}
      {error && (
        <p className="mb-4 rounded-[10px] border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700" role="alert">{error}</p>
      )}
      {provider.providerKey === "hubspot_mcp" && (
        <p className="mb-5 text-sm leading-6 text-stone-700">
          Select your portal on HubSpot. Check the optional permissions before connecting.
          Clear any preselected access you don’t need. These choices can affect other users in the account.
        </p>
      )}
      {scopes.length > 0 && (
        <>
          <p className="mb-2 text-[13px] text-stone-600">Requested account permissions</p>
          <ul className="mb-5 divide-y divide-stone-200 rounded-[12px] border border-stone-200">
            {scopes.map((scope) => (
              <li key={scope} className="flex items-start gap-2.5 px-3 py-2.5 text-[13px] text-stone-700">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-stone-400" />
                {scope}
              </li>
            ))}
          </ul>
        </>
      )}
      {pending && <p role="status" className="mb-4 text-sm">Google verification is pending for the requested permissions. Return to Tools to see which permissions are available.</p>}
      <p className="mb-4 text-xs text-stone-600">
        {workspace ? <>
          You confirm each use. Google results open privately. Only share content in chat if you want it sent to the model and saved in history.{" "}
          <a href="/privacy#google-workspace" target="_blank" rel="noreferrer" className="underline">Google data and privacy</a>
        </> : meetingAccount ? "Meeting details are private to you." :
          "Connected data may reach your model and chat history."}
      </p>
      <div className="flex gap-2">
        <button onClick={() => router.push(returnUrl)} disabled={connecting} className={authSecondaryButtonClass}>
          Cancel
        </button>
        <button onClick={handleConnect} disabled={connecting || pending} className={authPrimaryButtonClass}>
          {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {connecting ? "Connecting" : "Connect"}
        </button>
      </div>
    </AuthShell>
  );
}

export default function OAuthConnectPage() {
  return (
    <Suspense fallback={<AuthShell className="flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-stone-400" /></AuthShell>}>
      <OAuthConnectContent />
    </Suspense>
  );
}
