import { useCallback, useLayoutEffect, useSyncExternalStore } from "react";
import { useIsCompactFormFactor } from "@/constants/layout";
import { usePaneContext } from "@/panels/pane-context";
import type { TextFileView } from "./toolbar";

interface PreviewToggle {
  destination: TextFileView;
  activate(): void;
}
const toggles = new Map<string, PreviewToggle>();
const listeners = new Set<() => void>();
const keyFor = (serverId: string, workspaceId: string, tabId: string) =>
  JSON.stringify([serverId, workspaceId, tabId]);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useFilePreviewControls(
  hasPreview: boolean,
  previewInTabBar: boolean | undefined,
  ready: boolean,
  view: TextFileView,
  setView: (view: TextFileView) => void,
) {
  const { serverId, workspaceId, tabId, host } = usePaneContext();
  const compact = useIsCompactFormFactor();
  const inTabBar = hasPreview && previewInTabBar && ready && !compact && host === "main";
  const key = keyFor(serverId, workspaceId, tabId);
  useLayoutEffect(() => {
    if (!inTabBar) return;
    const destination = view === "source" ? "preview" : "source";
    const toggle: PreviewToggle = { destination, activate: () => setView(destination) };
    toggles.set(key, toggle);
    for (const listener of listeners) listener();
    return () => {
      if (toggles.get(key) !== toggle) return;
      toggles.delete(key);
      for (const listener of listeners) listener();
    };
  }, [inTabBar, key, setView, view]);
  return hasPreview && !inTabBar ? { view, onViewChange: setView } : undefined;
}

export function usePreviewToggle(serverId: string, workspaceId: string, tabId?: string) {
  const read = useCallback(
    () => (tabId === undefined ? undefined : toggles.get(keyFor(serverId, workspaceId, tabId))),
    [serverId, workspaceId, tabId],
  );
  return useSyncExternalStore(subscribe, read, read);
}
