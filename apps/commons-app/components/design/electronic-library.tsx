"use client";
import { useState, useEffect } from "react";
import {
  Plus,
  Check,
  CircuitBoard,
  FolderOpen,
  ExternalLink,
} from "lucide-react";
import {
  Dialog,
  DialogTitle,
  DialogDescription,
  DialogContent,
} from "@/components/ui/dialog";
import { desktopApiFetch } from "@/lib/desktop-api-fetch";
import {
  readDesign,
  saveDesign,
  designSchema,
  type ModelDesign,
} from "@/lib/designs";
import { insertModule, subsetModel, supplier } from "@/lib/module-library";
import { roleNames, type Part, type Plug, type Role } from "@/lib/electronics";
import { catalog } from "@/lib/electronic-catalog";
import { Hardware } from "./wiring-hardware";
import { layoutWiring } from "@/lib/model-wiring";

function Preview({ asset }: { asset: ModelDesign }) {
  const { boxes, plugs } = layoutWiring(asset, asset.links ?? []);
  const first =
    boxes.find(
      (b) =>
        b.part.device?.kind === "controller" ||
        b.part.device?.kind === "receiver",
    ) ?? boxes[0];
  const second = boxes.find(
    (b) =>
      ["servo", "camera"].includes(b.part.device?.kind ?? "") && b !== first,
  );
  return (
    <span className="wire-preview" aria-hidden="true">
      {(second ? [first, second] : [first]).map((b, index) => {
        if (!b) return null;
        const { left, right, x, y, h, part } = b;
        const scale =
          Math.min(48 / 206, 40 / h) * (second ? (index ? 0.59 : 0.82) : 1);
        return (
          <span
            key={index}
            style={{
              position: "absolute",
              transform: `translate(${second ? (index ? "10px, 8px" : "-5px, -6px") : "0px, 0px"}) scale(${scale})`,
            }}
          >
            <Hardware
              part={part}
              height={h}
              powered={false}
              pads={[left, right].flat().map((id) => {
                const p = plugs.get(id)!;
                return {
                  id,
                  x: p.x - x,
                  y: p.y - y,
                  right: right.includes(id),
                };
              })}
            />
          </span>
        );
      })}
    </span>
  );
}

const categories = ["All", ...new Set(catalog.map((e) => e.group))];
const kinds = [
  "battery",
  "supply",
  "controller",
  "receiver",
  "flight",
  "esc",
  "motor",
  "servo",
  "driver",
  "sensor",
  "camera",
  "hub",
  "switch",
] as const;
export function Reference({ part }: { part: Part }) {
  const ref = supplier(part);
  if (!ref) return null;
  return (
    <p className="wire-ref">
      <a href={ref.url} target="_blank" rel="noopener noreferrer">
        {ref.label} <ExternalLink size={12} />
      </a>{" "}
      {ref.notes}
    </p>
  );
}

type Props = {
  model: ModelDesign;
  close: () => void;
  apply: (d: ModelDesign) => void;
  local?: boolean;
  mode: "add" | "save" | number;
  focus: number;
};
export function ElectronicLibrary({
  model,
  close,
  apply,
  mode,
  focus,
  local,
}: Props) {
  const [query, search] = useState("");
  const [group, filter] = useState("All");
  const [library, open] = useState(false);
  const [list, rows] = useState<{ itemId: string; name: string }[]>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [saved, done] = useState("");
  const all = model.items.flatMap((p, i) => (p.contacts?.length ? [i] : []));
  const [selected, select] = useState(() => (focus < 0 ? all : [focus]));
  const [name, title] = useState(() =>
    focus < 0 ? model.name.slice(0, 40) + " circuit" : model.items[focus].name,
  );
  const editing = typeof mode === "number";
  const [item, set] = useState<Part>(model.items[editing ? mode : 0]);
  useEffect(() => {
    if (!library) return;
    const ctrl = new AbortController();
    void desktopApiFetch("/api/library", {
      signal: ctrl.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const a = await r.json();
        rows(
          (a.data ?? a).filter((p: { name: string }) =>
            /\.model\.json$/i.test(p.name),
          ),
        );
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail("Couldn’t open this Library.");
      });
    return () => ctrl.abort();
  }, [library]);
  function adopt(next: ModelDesign) {
    const parsed = designSchema.safeParse(next);
    if (!parsed.success || parsed.data.kind !== "model")
      throw Error(parsed.error?.issues[0].message ?? "Check this model.");
    apply(parsed.data);
  }
  async function submit(asset?: ModelDesign | string) {
    if (busy) return;
    wait(true);
    fail("");
    try {
      if (mode === "save") {
        const id = await saveDesign(subsetModel(model, selected, name));
        done(id);
        window.dispatchEvent(new CustomEvent("library-changed"));
      } else if (editing) {
        adopt({
          ...model,
          items: model.items.map((p, i) => (mode === i ? item : p)),
        });
      } else {
        if (typeof asset === "string") {
          const response = await desktopApiFetch(
            "/api/library/" + encodeURIComponent(asset) + "/preview",
            { cache: "no-store" },
          );
          if (!response.ok) throw Error("This version is unavailable.");
          const data = await response.json(),
            d = readDesign((data.data ?? data).content);
          if (d?.kind !== "model")
            throw Error("Choose a 3D model or component.");
          asset = d;
        }
        if (asset) adopt(insertModule(model, asset));
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : "Check the component.");
    } finally {
      wait(false);
    }
  }
  function update(i: number, patch: Partial<Plug>) {
    set({
      ...item,
      contacts: item.contacts?.map((c, k) =>
        k === i ? { ...c, ...patch } : c,
      ),
    });
  }
  const match = (s: string) =>
    s.toLowerCase().includes(query.trim().toLowerCase());
  const device = item?.device;
  const adapters = library
    ? (list ?? []).map((p) => ({
        label: p.name.replace(/\.model\.json$/i, ""),
        asset: p.itemId,
        detail: "Library copy",
      }))
    : catalog
        .filter(
          (e) => (group === "All" || e.group === group) && match(e.keywords),
        )
        .map(({ model: p }) => ({
          label: p.name,
          asset: p,
          detail:
            p.items.length > 1
              ? p.items.length +
                " parts · " +
                (p.links?.length ?? 0) +
                " cables"
              : [
                  p.items[0].device?.part !== p.name && p.items[0].device?.part,
                  p.items[0].size.join(" × ") + " mm",
                ]
                  .filter(Boolean)
                  .join(" · "),
        }));
  const choices = library ? adapters.filter((x) => match(x.label)) : adapters;
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && close()}>
      <DialogContent className="wire-library">
        <DialogTitle>
          {editing ? item.name : mode === "save" ? "Save module" : "Components"}
        </DialogTitle>
        <DialogDescription>
          {editing
            ? "Assign each port a role. Paired connectors include their return."
            : mode === "save"
              ? "Copy the selected parts and their internal cables into a separate Library model."
              : "Insert an editable copy. Check dimensions and ratings against the parts you plan to use."}
        </DialogDescription>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        {editing ? (
          <>
            <div className="wire-scroll">
              <div className="wire-field">
                <label>Device</label>
                <select
                  aria-label="Device type"
                  value={device?.kind ?? ""}
                  onChange={(e) =>
                    set({
                      ...item,
                      device: e.target.value
                        ? {
                            ...device,
                            kind: e.target.value as (typeof kinds)[number],
                          }
                        : undefined,
                    })
                  }
                >
                  <option value="">Unassigned</option>
                  {kinds.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </div>
              {device && (
                <>
                  <label className="wire-field">
                    Part number
                    <input
                      placeholder="Optional"
                      value={device.part ?? ""}
                      maxLength={60}
                      onChange={(e) =>
                        set({
                          ...item,
                          device: {
                            ...device,
                            part: e.target.value || undefined,
                          },
                        })
                      }
                    />
                  </label>
                  <Reference part={item} />
                  <div className="wire-field">
                    <label>
                      Nominal V{" "}
                      <input
                        type="number"
                        min="0"
                        step="0.1"
                        value={device.volts ?? ""}
                        onChange={(e) =>
                          set({
                            ...item,
                            device: {
                              ...device,
                              volts: +e.target.value || undefined,
                            },
                          })
                        }
                      />
                    </label>
                    <label>
                      Rated A{" "}
                      <input
                        type="number"
                        min="0"
                        step="0.1"
                        value={device.amps ?? ""}
                        onChange={(e) =>
                          set({
                            ...item,
                            device: {
                              ...device,
                              amps: +e.target.value || undefined,
                            },
                          })
                        }
                      />
                    </label>
                  </div>
                  {(device.kind === "servo" || device.kind === "motor") && (
                    <label className="wire-field">
                      Drive
                      <select
                        aria-label="Actuator drive"
                        value={device.drive ?? ""}
                        onChange={(e) =>
                          set({
                            ...item,
                            device: {
                              ...device,
                              drive: +e.target.value || undefined,
                            },
                          })
                        }
                      >
                        <option value="">Unassigned</option>
                        {Array.from({ length: 20 }, (_, k) => (
                          <option key={k} value={k + 1}>
                            {k + 1}{" "}
                            {
                              model.items.find((p) => p.hinge?.id === k + 1)
                                ?.hinge?.label
                            }
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              )}
              <div className="wire-pin">
                <span>Port</span>
                <span>Function</span>
                <span>Channel</span>
              </div>
              {item.contacts?.map((c, i) => (
                <div className="wire-pin" key={c.id}>
                  <span title={c.pin}>{c.id}</span>
                  <select
                    aria-label={c.id + " function"}
                    value={c.role ?? ""}
                    onChange={(e) =>
                      update(i, { role: (e.target.value as Role) || undefined })
                    }
                  >
                    <option value="">Unassigned</option>
                    {Object.entries(roleNames).map(([v, n]) => (
                      <option key={v} value={v}>
                        {n}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label={c.id + " channel"}
                    value={c.channel ?? ""}
                    min={1}
                    max={20}
                    type="number"
                    disabled={
                      !["throttle", "pwm", "branch", "bus"].includes(
                        c.role ?? "",
                      )
                    }
                    onChange={(e) =>
                      update(i, { channel: +e.target.value || undefined })
                    }
                  />
                </div>
              ))}
            </div>
            <button className="wire-primary" onClick={() => submit()}>
              Apply changes
            </button>
          </>
        ) : mode === "save" ? (
          saved ? (
            <a
              className="wire-primary"
              target="_blank"
              rel="noopener"
              href={"/library/" + saved}
            >
              Open saved module <ExternalLink size={14} />
            </a>
          ) : (
            <>
              <input
                aria-label="Module name"
                value={name}
                maxLength={50}
                onChange={(e) => title(e.target.value)}
              />
              <button
                onClick={() =>
                  select(selected.length === all.length ? [] : all)
                }
              >
                {selected.length === all.length
                  ? "Clear selection"
                  : "Select all"}
              </button>
              <div className="wire-scroll">
                {all.map((i) => (
                  <label className="wire-choice" key={i}>
                    <input
                      type="checkbox"
                      checked={selected.includes(i)}
                      onChange={(e) =>
                        select(
                          e.target.checked
                            ? [...selected, i]
                            : selected.filter((k) => k !== i),
                        )
                      }
                    />
                    {i + 1}. {model.items[i].name}
                  </label>
                ))}
              </div>
              <button
                className="wire-primary"
                disabled={busy || !selected.length || !name.trim()}
                onClick={() => submit()}
              >
                <Check size={15} />
                Save {selected.length}{" "}
                {selected.length === 1 ? "part" : "parts"}
              </button>
            </>
          )
        ) : (
          <>
            {!local && (
              <div className="flex gap-1">
                {["Catalog", "Library"].map((label, i) => (
                  <button
                    key={label}
                    data-commons-details=""
                    className="wire-choice"
                    aria-pressed={library === !!i}
                    onClick={() => {
                      open(!!i);
                      fail("");
                      search("");
                    }}
                  >
                    {i ? <FolderOpen size={15} /> : <CircuitBoard size={15} />}
                    {label}
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <input
                type="search"
                placeholder="Search components"
                aria-label="Search components"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {!library && (
                <select
                  aria-label="Component category"
                  style={{ width: "auto", flexShrink: 0 }}
                  value={group}
                  onChange={(e) => filter(e.target.value)}
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c === "All" ? "All parts" : c}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="wire-scroll">
              {choices.map((x) => (
                <button
                  data-commons-details=""
                  className="wire-choice"
                  aria-label={typeof x.asset === "string" ? undefined : x.label}
                  data-commons-module={
                    typeof x.asset === "string" ? undefined : "catalog"
                  }
                  key={typeof x.asset === "string" ? x.asset : x.label}
                  disabled={busy}
                  onClick={() => submit(x.asset)}
                >
                  {typeof x.asset !== "string" && <Preview asset={x.asset} />}
                  <span>
                    {x.label}
                    <small>{x.detail}</small>
                  </span>
                  <Plus size={16} className="ml-auto" />
                </button>
              ))}
              {!choices.length && (
                <p className="py-2 text-sm">
                  {library && !list && !error
                    ? "Loading…"
                    : "No matching components."}
                </p>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
