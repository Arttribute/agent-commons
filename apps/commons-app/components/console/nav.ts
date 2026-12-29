import {
  Boxes, ChartNoAxesColumn, CircleGauge, Coins, FolderClosed, House, KeyRound, Rocket, ScrollText,
  Settings, SquareTerminal, Users, Wallet, type LucideIcon,
} from "lucide-react";
import type { Permission } from "./context";

export type NavItem = { href: string; label: string; icon: LucideIcon; needs?: Permission; words?: string };

export const navigation: { label?: string; items: NavItem[] }[] = [
  {
    items: [
      { href: "/developers", label: "Home", icon: House, words: "overview dashboard" },
      { href: "/developers/start", label: "Get started", icon: Rocket, words: "quickstart sdk install code agent mcp" },
    ],
  },
  {
    label: "Build",
    items: [
      { href: "/developers/models", label: "Models", icon: Boxes, words: "catalog prices" },
      { href: "/developers/play/chat", label: "Playground", icon: SquareTerminal, words: "sandbox test try" },
      { href: "/developers/keys", label: "API keys", icon: KeyRound, needs: "keys.read", words: "secret credentials scopes" },
    ],
  },
  {
    label: "Observe",
    items: [
      { href: "/developers/logs", label: "Logs", icon: ScrollText, needs: "logs.read", words: "requests errors agents workflows" },
      { href: "/developers/usage", label: "Usage", icon: ChartNoAxesColumn, needs: "usage.read", words: "traffic spending people latency metrics" },
      { href: "/developers/limits", label: "Limits", icon: CircleGauge, needs: "usage.read", words: "budget rate" },
    ],
  },
  {
    label: "Manage",
    items: [
      { href: "/developers/projects", label: "Projects", icon: FolderClosed, words: "apps environments" },
      { href: "/developers/credits", label: "App credits", icon: Coins, needs: "usage.read", words: "people allowance refill gift balance price" },
      { href: "/developers/team", label: "Team", icon: Users, needs: "members.read", words: "members invite roles permissions" },
      { href: "/developers/billing", label: "Billing", icon: Wallet, needs: "billing.read", words: "balance money payments invoices" },
      { href: "/developers/settings", label: "Settings", icon: Settings, words: "workspace export activity" },
    ],
  },
];

/** The item a page belongs to, so its row stays marked on detail pages. */
export function activeItem(pathname: string) {
  const all = navigation.flatMap((group) => group.items);
  if (pathname.startsWith("/developers/play")) return "/developers/play/chat";
  return all.filter((item) => pathname === item.href || (item.href !== "/developers" && pathname.startsWith(`${item.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}
