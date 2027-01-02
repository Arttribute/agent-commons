"use client";
import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { desktopApiFetch } from "@/lib/desktop-api-fetch";
import { useToast } from "@/hooks/use-toast";

export function DesignDownloads({
  calls,
}: {
  calls: { name: string; result?: unknown; status?: string }[];
}) {
  const [busy, setBusy] = useState("");
  const { toast } = useToast();
  const seen = new Set<string>();
  async function download(fileId: string, format: string) {
    setBusy(fileId);
    try {
      const r = await desktopApiFetch(
        "/api/library/" + encodeURIComponent(fileId) + "/preview",
        { cache: "no-store" },
      );
      if (!r.ok) throw Error();
      const body = await r.json();
      const { readDesign } = await import("@/lib/designs");
      const d = readDesign((body.data ?? body).content);
      if (!d) throw Error();
      const { downloadDesign } = await import("./export");
      await downloadDesign(d, format);
    } catch {
      toast({
        title: "Couldn’t export this file. Open the design and try again.",
        variant: "destructive",
      });
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      {calls.map((c) => {
        if (
          c.name !== "designArtifact" ||
          c.status === "error" ||
          !c.result ||
          typeof c.result !== "object"
        )
          return null;
        const { fileId, exportFormat, error } = c.result as Record<
          string,
          unknown
        >;
        if (
          error ||
          typeof fileId !== "string" ||
          !/^[a-f0-9-]{36}$/i.test(fileId) ||
          typeof exportFormat !== "string" ||
          !/^(zip|stl|glb|json|svg|dxf|net|csv|drawio|png|ino|py)$/.test(
            exportFormat,
          )
        )
          return null;
        const key = fileId + exportFormat;
        if (seen.has(key)) return null;
        seen.add(key);
        return (
          <button
            key={key}
            className="my-1 mr-2 inline-flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-xs font-medium hover:bg-muted"
            disabled={!!busy}
            onClick={() => download(fileId, exportFormat)}
          >
            {busy === fileId ? (
              <Loader2 className="animate-spin" size={14} />
            ) : (
              <Download size={14} />
            )}{" "}
            Download {exportFormat.toUpperCase()}
          </button>
        );
      })}
    </>
  );
}
