"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

const DRAFT_PREFIX = "travelmate:draft:";
const DRAFT_EVENT = "travelmate-draft-change";

function getStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function notifyDraftChanged(key?: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(DRAFT_EVENT, { detail: { key } }));
}

export function readDraft<T>(key: string): T | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(`${DRAFT_PREFIX}${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function writeDraft<T>(key: string, value: T): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(`${DRAFT_PREFIX}${key}`, JSON.stringify(value));
    notifyDraftChanged(key);
  } catch {
    // Ignore storage quota or private browsing errors gracefully
  }
}

export function removeDraft(key: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(`${DRAFT_PREFIX}${key}`);
    notifyDraftChanged(key);
  } catch {
    // Ignore storage restrictions
  }
}

export function removeDraftPrefix(prefix: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const fullPrefix = `${DRAFT_PREFIX}${prefix}`;
    const toRemove: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(fullPrefix)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      storage.removeItem(k);
    }
    if (toRemove.length > 0) {
      notifyDraftChanged();
    }
  } catch {
    // Ignore storage restrictions
  }
}

export function clearAllDrafts(): void {
  removeDraftPrefix("");
}

/**
 * Hydration-safe React 19 hook backed by sessionStorage via useSyncExternalStore.
 * Renders SSR-identical defaults initially, then synchronously restores any in-progress
 * user edits after browser refresh without setState-in-effect cascading renders.
 */
export function useSessionDraft<T extends object>(key: string, defaults: T) {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === "undefined") return () => {};
      const handleCustom = (ev: Event) => {
        const detailKey = (ev as CustomEvent<{ key?: string }>).detail?.key;
        if (!detailKey || detailKey === key) {
          onStoreChange();
        }
      };
      const handleStorage = (ev: StorageEvent) => {
        if (!ev.key || ev.key === `${DRAFT_PREFIX}${key}`) {
          onStoreChange();
        }
      };
      window.addEventListener(DRAFT_EVENT, handleCustom);
      window.addEventListener("storage", handleStorage);
      return () => {
        window.removeEventListener(DRAFT_EVENT, handleCustom);
        window.removeEventListener("storage", handleStorage);
      };
    },
    [key]
  );

  const getSnapshot = useCallback((): string | null => {
    const storage = getStorage();
    if (!storage) return null;
    try {
      return storage.getItem(`${DRAFT_PREFIX}${key}`);
    } catch {
      return null;
    }
  }, [key]);

  const rawJson = useSyncExternalStore(subscribe, getSnapshot, () => null);

  const value = useMemo<T>(() => {
    if (!rawJson) return defaults;
    try {
      const parsed = JSON.parse(rawJson) as Partial<T>;
      if (!parsed || typeof parsed !== "object") return defaults;
      return { ...defaults, ...parsed };
    } catch {
      return defaults;
    }
  }, [rawJson, defaults]);

  const updateDraft = useCallback(
    (updater: Partial<T> | ((current: T) => Partial<T>)) => {
      const currentRaw = getSnapshot();
      let current = defaults;
      if (currentRaw) {
        try {
          const parsed = JSON.parse(currentRaw) as Partial<T>;
          if (parsed && typeof parsed === "object") {
            current = { ...defaults, ...parsed };
          }
        } catch {
          current = defaults;
        }
      }
      const patch = typeof updater === "function" ? updater(current) : updater;
      writeDraft<T>(key, { ...current, ...patch });
    },
    [key, defaults, getSnapshot]
  );

  const clearDraft = useCallback(() => {
    removeDraft(key);
  }, [key]);

  return { value, updateDraft, clearDraft };
}
