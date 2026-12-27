"use client";

import { Check, Minus } from "lucide-react";
import { Drawer } from "./ui";

export type Role = "owner" | "admin" | "member" | "billing" | "viewer";
/** Mirrors the table in Commons Identity, which is what decides. */
export const roles: { id: Role; label: string; text: string }[] = [
  { id: "owner", label: "Owner", text: "Everything, including closing the workspace and naming other owners." },
  { id: "admin", label: "Admin", text: "Manages people, projects, keys, limits and billing." },
  { id: "member", label: "Member", text: "Builds: creates projects and keys, and uses the playground and logs." },
  { id: "billing", label: "Billing", text: "Sees usage, and pays. No access to keys or logs." },
  { id: "viewer", label: "Viewer", text: "Looks at projects, usage and logs. Changes nothing." },
];
export const roleName = (id: string) => roles.find((role) => role.id === id)?.label ?? id;

const all: Role[] = ["owner", "admin", "member", "billing", "viewer"];
const table: [what: string, who: Role[]][] = [
  ["See projects, people and usage", all],
  ["See request logs and key names", ["owner", "admin", "member", "viewer"]],
  ["Use the playground", ["owner", "admin", "member"]],
  ["Create projects and keys", ["owner", "admin", "member"]],
  ["Change or revoke anyone's keys", ["owner", "admin"]],
  ["Edit projects and limits", ["owner", "admin"]],
  ["Invite people and set roles", ["owner", "admin"]],
  ["See the activity record", ["owner", "admin"]],
  ["See and add to the balance", ["owner", "admin", "billing"]],
  ["Rename the workspace", ["owner", "admin"]],
  ["Move projects to another workspace", ["owner", "admin"]],
  ["Name other owners, or hand it over", ["owner"]],
  ["Close the workspace", ["owner"]],
];

export function RolesDrawer({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Drawer wide open={open} onOpenChange={onOpenChange} title="What each role can do" description="People can always edit the projects and keys they made themselves." docs="roles">
      <div className="-mx-5 overflow-x-auto px-5"><table className="w-full min-w-[30rem] text-left text-sm">
        <thead className="text-xs text-muted-foreground"><tr><th scope="col" className="pb-2 font-normal"><span className="sr-only">Permission</span></th>{roles.map((role) => <th key={role.id} scope="col" className="w-16 pb-2 text-center font-normal">{role.label}</th>)}</tr></thead>
        <tbody>{table.map(([what, who]) => (
          <tr key={what} className="border-t border-border"><th scope="row" className="py-2.5 pr-3 font-normal">{what}</th>
            {roles.map((role) => <td key={role.id} className="py-2.5 text-center">{who.includes(role.id)
              ? <Check aria-label="Yes" className="mx-auto h-4 w-4 text-emerald-600" strokeWidth={2} /> : <Minus aria-label="No" className="mx-auto h-4 w-4 text-muted-foreground/40" strokeWidth={1.75} />}</td>)}</tr>
        ))}</tbody>
      </table></div>
      <dl className="mt-6 space-y-3 text-sm">{roles.map((role) => <div key={role.id}><dt className="font-medium">{role.label}</dt><dd className="text-muted-foreground">{role.text}</dd></div>)}</dl>
    </Drawer>
  );
}
