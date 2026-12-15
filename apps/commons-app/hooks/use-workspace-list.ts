"use client";

import { useCallback, useEffect, useSyncExternalStore, type SetStateAction } from "react";

type Snapshot<T> = {
  data?: T[];
  error: string | null;
  expiresAt: number;
  fetching: boolean;
};

type Entry<T> = {
  snapshot: Snapshot<T>;
  listeners: Set<() => void>;
  version: number;
  request?: Promise<void>;
  invalidated: boolean;
};

const empty: Snapshot<never> = { error: null, expiresAt: 0, fetching: false };
const emptyList: never[] = [];

export class WorkspaceListError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Private list snapshots are shared by views in this tab and keyed by account and mode. */
export function createWorkspaceList<T>(lifetime = 60_000) {
  const entries = new Map<string, Entry<T>>();
  function entry(key: string) {
    let value = entries.get(key);
    if (!value) {
      value = { snapshot: empty, listeners: new Set(), version: 0, invalidated: false };
      entries.set(key, value);
    }
    return value;
  }

  function publish(value: Entry<T>, patch: Partial<Snapshot<T>>) {
    value.snapshot = { ...value.snapshot, ...patch };
    for (const listener of value.listeners) listener();
  }

  function load(key: string, read: () => Promise<T[]>, force = false): Promise<void> {
    const value = entry(key);
    if (value.request) return value.request;
    if (!force && value.snapshot.expiresAt > Date.now()) return Promise.resolve();
    const version = value.version;
    value.request = Promise.resolve().then(read).then(
      (data) => {
        if (value.version === version) {
          publish(value, { data, error: null, expiresAt: Date.now() + lifetime });
        }
      },
      (error: unknown) => {
        if (value.version !== version) return;
        const denied = error instanceof WorkspaceListError && [401, 403].includes(error.status);
        publish(value, {
          data: denied ? undefined : value.snapshot.data,
          error: error instanceof Error ? error.message : "Could not load the list.",
          expiresAt: 0,
        });
      },
    ).finally(() => {
      value.request = undefined;
      const revalidate = value.invalidated && value.listeners.size > 0;
      value.invalidated = false;
      publish(value, { fetching: false });
      if (revalidate) void load(key, read);
    });
    publish(value, { error: null, fetching: true });
    return value.request;
  }

  return {
    load,
    get: (key: string) => entries.get(key)?.snapshot ?? empty,
    subscribe(key: string, listener: () => void) {
      const value = entry(key);
      value.listeners.add(listener);
      return () => { value.listeners.delete(listener); };
    },
    invalidate() {
      for (const value of entries.values()) {
        value.snapshot = { ...value.snapshot, expiresAt: 0 };
        value.version++;
        value.invalidated = Boolean(value.request);
      }
    },
    setData(key: string, update: SetStateAction<T[]>) {
      const value = entry(key);
      value.version++;
      const data = typeof update === "function" ? update(value.snapshot.data ?? emptyList) : update;
      publish(value, { data, error: null, expiresAt: value.snapshot.data ? value.snapshot.expiresAt : Date.now() + lifetime });
    },
  };
}

export function useWorkspaceList<T>(
  cache: ReturnType<typeof createWorkspaceList<T>>,
  key: string | undefined,
  read: () => Promise<T[]>,
  changedEvent?: string,
) {
  const subscribe = useCallback(
    (listener: () => void) => key ? cache.subscribe(key, listener) : () => {},
    [cache, key],
  );
  const snapshot = useSyncExternalStore(
    subscribe,
    () => key ? cache.get(key) : empty,
    () => empty,
  );
  const refresh = useCallback(
    () => key ? cache.load(key, read, true) : Promise.resolve(),
    [cache, key, read],
  );
  useEffect(() => {
    if (!key) return;
    const revalidate = () => void cache.load(key, read);
    revalidate();
    window.addEventListener("focus", revalidate);
    if (changedEvent) window.addEventListener(changedEvent, revalidate);
    return () => {
      window.removeEventListener("focus", revalidate);
      if (changedEvent) window.removeEventListener(changedEvent, revalidate);
    };
  }, [cache, changedEvent, key, read]);

  const setData = useCallback(
    (update: SetStateAction<T[]>) => { if (key) cache.setData(key, update); },
    [cache, key],
  );
  return {
    data: snapshot.data ?? emptyList,
    error: snapshot.error,
    loading: Boolean(key && !snapshot.data && !snapshot.error),
    refreshing: Boolean(key && (snapshot.fetching || !snapshot.error && snapshot.expiresAt <= Date.now())),
    refresh,
    setData,
  };
}
