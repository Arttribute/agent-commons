"use client";

import { useState } from "react";
import { Download } from "lucide-react";

export type Operation = {
  service: string;
  path: string;
  requests: number;
  errors: number;
  averageLatencyMs: number;
};

function group({ service, path }: Operation) {
  if (service === "common-os" || path.startsWith("/v1/compute/")) return "Compute";
  if (path.startsWith("/v1/agents/")) return "Agents";
  if (/^\/v1\/(runtime|audio|models|media)\//.test(path)) return "Models";
  if (path.startsWith("/v1/storage/")) return "Storage";
  if (path.startsWith("/v1/distribution/")) return "Distribution";
  return service;
}

export function ProjectOperations({ rows }: { rows: Operation[] }) {
  const [filter, setFilter] = useState("");
  const groups = Array.from(new Set(rows.map(group))).sort();
  const chosen = groups.includes(filter) ? filter : "";
  const visible = rows.filter((row) => !chosen || group(row) === chosen);

  function download() {
    const data = { exportedAt: new Date().toISOString(), days: 7, endpoints: visible };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "project-endpoints.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="rounded-xl border border-border bg-white p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Usage by endpoint · 7 days</h2>
        <div className="flex items-center gap-2 text-xs">
          <select className="rounded-lg border bg-white p-2" aria-label="Filter endpoints by service"
            value={chosen} onChange={(event) => setFilter(event.target.value)}>
            <option value="">All services</option>
            {groups.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <button type="button" onClick={download}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 font-medium hover:bg-stone-50">
            <Download className="h-3.5 w-3.5" /> Save JSON
          </button>
        </div>
      </div>
      <p className="mb-4 mt-2 text-xs leading-5 text-stone-500">
        Showing {visible.length} endpoints from the top 100 by traffic. Requests include failures.
        Use the credit ledger for charges and compute records for running time.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs tabular-nums">
          <thead>
            <tr>{["Service", "Endpoint", "Requests", "Errors", "Avg latency"].map((h) =>
              <th key={h} scope="col" className="whitespace-nowrap pb-2 pr-4 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody>{visible.map((row) => (
            <tr key={JSON.stringify([row.service, row.path])} className="border-t border-stone-100">
              <td className="py-3 pr-3">{group(row)}</td>
              <td className="max-w-64 truncate pr-3 font-mono" title={row.path}>{row.path}</td>
              <td>{row.requests.toLocaleString()}</td>
              <td className={row.errors > 0 ? "text-amber-800" : ""}>{row.errors.toLocaleString()}</td>
              <td>{row.averageLatencyMs} ms</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}
