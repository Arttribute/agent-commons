import { safeInternalReturnUrl } from "./safe-return-url";

/** Account permissions are chosen before visiting the provider. The existing
 * success and error callbacks restore the same conversation on return. */
export async function connectOAuth(
  providerKey: string,
  scopes: string[] | undefined,
  label: string,
  returnUrl: string,
  target: Window = window,
) {
  const response = await fetch("/api/oauth/connect", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      providerKey,
      scopes,
      redirectUri: `${window.location.origin}/api/oauth/callback/${encodeURIComponent(providerKey)}`,
    }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.authorizationUrl) {
    const reason = result?.error?.message ?? result?.error ?? result?.message;
    throw new Error(typeof reason === "string" ? reason : "Couldn’t start the connection.");
  }
  const url = new URL(result.authorizationUrl);
  if (url.protocol !== "https:") throw new Error("The provider returned an invalid authorization URL.");
  target.sessionStorage.setItem("oauthReturnUrl", safeInternalReturnUrl(returnUrl));
  target.sessionStorage.setItem("oauthProviderLabel", label);
  target.location.assign(url.href);
}
