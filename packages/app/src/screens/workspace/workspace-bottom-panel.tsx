import { useCallback, useMemo, useState, type ReactNode } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { DaemonClient } from "@mixer/client/internal/daemon-client";
import { workspaceDocuments } from "@/file-panels/source/editor/workspace";
import { ResizeHandle } from "@/components/resize-handle";
import { WORKSPACE_ISLAND_GAP, workspaceIslandStyles } from "@/styles/workspace-islands";
import { MIN_SPLIT_SIZE } from "@/stores/workspace-layout-constants";
import type { WorkspaceFileLocation } from "@/workspace/file-open";
import { useBottomPanel } from "./bottom-panel-state";
import { WorkspaceProblemsPanel } from "./workspace-problems-panel";

export function WorkspaceBottomPanelLayout({
  children,
  workspaceKey,
  client,
  root,
  onOpenFile,
}: {
  children: ReactNode;
  workspaceKey: string;
  client: DaemonClient | null;
  root: string | null;
  onOpenFile(location: WorkspaceFileLocation): void;
}) {
  const open = useBottomPanel((state) => state.workspaceKey === workspaceKey);
  const close = useCallback(() => useBottomPanel.getState().close(workspaceKey), [workspaceKey]);
  const [availableHeight, setAvailableHeight] = useState(0);
  const [preferredHeight, setPreferredHeight] = useState(220);
  const splitHeight = Math.max(0, availableHeight - WORKSPACE_ISLAND_GAP);
  const panelHeight = Math.min(
    splitHeight * (1 - MIN_SPLIT_SIZE),
    Math.max(splitHeight * MIN_SPLIT_SIZE, preferredHeight),
  );
  const sizes = useMemo(() => {
    const fraction = splitHeight ? panelHeight / splitHeight : 0;
    return [1 - fraction, fraction];
  }, [panelHeight, splitHeight]);
  const measure = useCallback(
    (event: LayoutChangeEvent) => setAvailableHeight(event.nativeEvent.layout.height),
    [],
  );
  const resize = useCallback(
    (_: string, next: number[]) => setPreferredHeight(next[1] * splitHeight),
    [splitHeight],
  );
  const panelStyle = useMemo(
    () => [workspaceIslandStyles.frame, styles.panel, { height: panelHeight }],
    [panelHeight],
  );
  return (
    <View style={styles.layout} onLayout={measure}>
      {children}
      {open && client && root && splitHeight > 0 && (
        <>
          <View style={styles.gap}>
            <ResizeHandle
              testID="workspace-bottom-panel-resize"
              direction="vertical"
              showTrack={false}
              groupId={workspaceKey}
              index={0}
              sizes={sizes}
              containerSize={splitHeight}
              onPreviewResizeSplit={resize}
              onResizeSplit={resize}
            />
          </View>
          <View
            style={panelStyle}
            accessibilityLabel="Bottom panel"
            testID="workspace-bottom-panel"
          >
            <WorkspaceProblemsPanel
              documents={workspaceDocuments(client, root.trim())}
              onOpenFile={onOpenFile}
              onClose={close}
            />
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  layout: { flex: 1, minHeight: 0, minWidth: 0 },
  gap: { height: WORKSPACE_ISLAND_GAP, flexShrink: 0, justifyContent: "center", zIndex: 1 },
  panel: { backgroundColor: theme.colors.surface0, flexShrink: 0, overflow: "hidden" },
}));
