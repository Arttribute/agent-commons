import { canRequestInboxSummary } from "./agent-setup";
import { connectOAuth } from "./connect-oauth";
import { setupItem, type ToolCatalogItem } from "./tools/catalog";
import { setupNames, type Setup } from "./tools/connector-setup";

const pendingKey = "commons:pending-chat-connection";
const resultKey = "commons:chat-connection-result";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
type Transaction = {
  catalogId: Setup["catalogId"]; sessionId: string; agentId?: string;
  nonce: string; expires: number; popup: boolean;
};
function valid(value: Transaction) {
  return value && uuid.test(value.sessionId) && uuid.test(value.nonce) && value.expires > Date.now() &&
    Object.hasOwn(setupNames, value.catalogId) && (!value.agentId || /^[a-zA-Z0-9_-]{1,160}$/.test(value.agentId));
}

// Give the provider its own window when possible. Only the random channel
// name and a completion flag cross tabs. No tokens, provider URLs or scopes.
export async function startChatConnection(item: ToolCatalogItem, sessionId: string, agentId: string | undefined,
  scopes: string[], done: (ok: boolean) => void) {
  if (!item.authProviderKey || !uuid.test(sessionId) || !Object.hasOwn(setupNames, item.id)) throw new Error();
  const popup = typeof BroadcastChannel === "function"
    ? window.open("about:blank", "_blank", "popup,width=530,height=740") : null;
  const tx: Transaction = { catalogId: item.id as Setup["catalogId"], sessionId, agentId,
    nonce: crypto.randomUUID(), expires: Date.now() + 12 * 60000, popup: !!popup };
  const target = popup || window;
  let channel: BroadcastChannel | undefined;
  let poll: number | undefined;
  const cleanup = () => { window.clearInterval(poll); channel?.close(); };
  try {
    if (popup) {
      popup.opener = null;
      popup.document.title = "Connect " + setupNames[tx.catalogId];
      popup.document.body.textContent = "Opening secure sign-in…";
      channel = new BroadcastChannel("commons:connect:" + tx.nonce);
      channel.onmessage = ({ data }) => {
        if (typeof data?.success !== "boolean" || !valid(tx)) return;
        channel?.postMessage({ received: true });
        cleanup();
        done(data.success);
        window.focus();
      };
      poll = window.setInterval(() => {
        if (!valid(tx) || popup.closed) { cleanup(); done(false); }
      }, 1500);
    }
    target.sessionStorage.setItem(pendingKey,JSON.stringify(tx));
    await connectOAuth(item.authProviderKey, scopes, item.displayName, "/sessions/" + sessionId, target);
  } catch (error) {
    cleanup();
    if (popup) popup.close();
    else sessionStorage.removeItem(pendingKey);
    throw error;
  }
}

export function finishChatConnection(success: boolean) {
  const raw = sessionStorage.getItem(pendingKey);
  if (!raw) return false;
  sessionStorage.removeItem(pendingKey);
  let tx: Transaction;
  try { tx = JSON.parse(raw); } catch { return false; }
  if (!valid(tx)) return false;
  const path = "/sessions/" + tx.sessionId;
  if (sessionStorage.getItem("oauthReturnUrl") !== path) return false;
  sessionStorage.removeItem("oauthReturnUrl");
  sessionStorage.removeItem("oauthProviderLabel");
  const fallback = () => {
    sessionStorage.setItem(resultKey, JSON.stringify({ ...tx, success }));
    location.replace(path);
  };
  if (tx.popup && typeof BroadcastChannel === "function") {
    const channel = new BroadcastChannel("commons:connect:" + tx.nonce);
    const timer = window.setTimeout(() => { channel.close(); fallback(); }, 1400);
    channel.onmessage = ({ data }) => {
      if (data?.received !== true) return;
      window.clearTimeout(timer);
      channel.close();
      window.close();
    };
    channel.postMessage({ success });
  } else fallback();
  return true;
}

export function returnedConnection(sessionId: string, agentId: string | undefined, catalogId: string) {
  const raw = sessionStorage.getItem(resultKey);
  if (!raw) return;
  try {
    const result = JSON.parse(raw);
    if (valid(result) && result.sessionId === sessionId && result.agentId === agentId &&
        result.catalogId === catalogId && typeof result.success === "boolean") {
      sessionStorage.removeItem(resultKey);
      return result.success as boolean;
    }
  } catch { sessionStorage.removeItem(resultKey); }
}

export async function connectionMessage(id: Setup["catalogId"], agentId: string | undefined, success: boolean) {
  const name = setupNames[id];
  if (!success) return `I couldn’t confirm the ${name} connection. You can try again here.`;
  try {
    const response = await fetch("/api/tools/catalog", { cache: "no-store" });
    if (!response.ok) throw new Error();
    const item = setupItem((await response.json()).items, id);
    if (!item || (!item.oauthConnectionId && item.status !== "connected")) throw new Error();
    if (id === "google:gmail" && item.pendingScopes?.includes("https://www.googleapis.com/auth/gmail.readonly"))
      return "Google is linked. Reading your inbox is still waiting for Google verification.";
    const scopes = new Set([...(item.grantedScopes ?? []), ...(item.coveredScopes ?? [])]);
    if (id === "google:gmail" && (!scopes.has("https://www.googleapis.com/auth/gmail.readonly") ||
      item.disabledScopes?.includes("https://www.googleapis.com/auth/gmail.readonly")))
      return "Google is linked. I still don’t have verified access to read your inbox.";
    const connected = `${name} is linked. Review my actions here before I use it.`;
    if (!agentId || !item.tools?.length || item.status !== "connected") return connected;
    const check = await fetch("/api/agents/" + encodeURIComponent(agentId) + "/tools", { cache: "no-store" });
    if (!check.ok) return connected;
    const assigned: { toolId: string; isEnabled: boolean }[] = (await check.json()).data;
    if (id === "google:gmail") return canRequestInboxSummary(item, assigned ?? [])
      ? "Gmail is connected. I’ll ask you to review each search and each message I read."
      : "Google is linked. Check the search and read actions in Agent approvals before requesting an inbox summary.";
    const active = item.tools.some(tool => assigned?.some(row => row.toolId === tool.toolId && row.isEnabled === true));
    return active ? `${name} is connected. I’m ready to use the actions you’ve enabled.` : connected;
  } catch { return `I couldn’t verify access to ${name} yet. Check the connection here.`; }
}
