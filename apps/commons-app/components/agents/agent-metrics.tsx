"use client";

import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
} from "@/components/ui/drawer";
import Link from "next/link";
import { ToolsUsageStatistics } from "@/components/tools/stats/tools-usage-stats";
import { ScrollArea } from "@/components/ui/scroll-area";
import { BarChart2, XIcon } from "lucide-react";
import { useState } from "react";

interface AgentMetricsProps {
  agentId: string;
  workspaceId?: string | null;
}

export function AgentMetrics({ agentId, workspaceId }: AgentMetricsProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="w-full gap-2"
        onClick={() => setOpen(true)}
      >
        <BarChart2 className="h-3.5 w-3.5" />
        Observability
      </Button>

      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent className="h-[94vh]">
          <div className="px-4 pb-2 h-full flex flex-col">
            <div className="flex items-center justify-between gap-3 py-3">
              <h2 className="mr-auto text-sm font-medium">Tool usage</h2>
              <Button asChild variant="outline" size="sm">
                <Link href={`/developers/logs?view=agents&workspace=${encodeURIComponent(workspaceId || "personal")}&agent=${encodeURIComponent(agentId)}`}>View agent logs</Link>
              </Button>
              <DrawerClose asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Close">
                  <XIcon className="h-4 w-4" />
                </Button>
              </DrawerClose>
            </div>
            <ScrollArea className="flex-1">
              <ToolsUsageStatistics agentId={agentId} />
            </ScrollArea>
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}
