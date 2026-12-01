import { useCallback, useMemo } from "react";
import { Text, View } from "react-native";
import { CircleX, TriangleAlert } from "lucide-react-native";
import { StyleSheet } from "react-native-unistyles";
import { useStore } from "zustand";
import { getIsElectron } from "@/constants/platform";
import { useHostRuntimeClient } from "@/runtime/host-runtime";
import { workspaceDocuments } from "@/file-panels/source/editor/workspace";
import {
  workspaceProblems,
  type ProblemReport,
} from "@/file-panels/source/editor/workspace-problems";
import { useBottomPanel } from "@/screens/workspace/bottom-panel-state";
import type { WorkspaceDocuments } from "@/file-panels/source/editor/documents";
import { StatusEntry } from "./item";

export function ProblemsStatus({
  serverId,
  workspaceId,
  root,
  color,
}: {
  serverId: string;
  workspaceId: string;
  root: string | null;
  color: string;
}) {
  const client = useHostRuntimeClient(serverId);
  if (!getIsElectron() || !client || !root) return null;
  return (
    <ProblemCounts
      documents={workspaceDocuments(client, root.trim())}
      workspaceKey={`${serverId}:${workspaceId}`}
      color={color}
    />
  );
}

function countProblems(reports: ProblemReport[], severity: 1 | 2) {
  let count = 0;
  for (const { problems } of reports) {
    for (const problem of problems) {
      const statusSeverity = problem.severity === 1 ? 1 : 2;
      if (statusSeverity === severity) count++;
    }
  }
  return count;
}
const countErrors = (reports: ProblemReport[]) => countProblems(reports, 1);
const countWarnings = (reports: ProblemReport[]) => countProblems(reports, 2);

function ProblemCounts({
  documents,
  workspaceKey,
  color,
}: {
  documents: WorkspaceDocuments;
  workspaceKey: string;
  color: string;
}) {
  const errors = useStore(workspaceProblems(documents), countErrors);
  const warnings = useStore(workspaceProblems(documents), countWarnings);
  const open = useBottomPanel((state) => state.workspaceKey === workspaceKey);
  const toggle = useCallback(() => useBottomPanel.getState().toggle(workspaceKey), [workspaceKey]);
  const icon = useMemo(
    () => (
      <View style={styles.counts}>
        <View style={styles.pair}>
          <CircleX size={14} color={color} />
          <Text style={styles.count}>{errors}</Text>
        </View>
        <View style={styles.pair}>
          <TriangleAlert size={14} color={color} />
          <Text style={styles.count}>{warnings}</Text>
        </View>
      </View>
    ),
    [color, errors, warnings],
  );
  return (
    <StatusEntry
      label=""
      accessibilityLabel={`Problems: Errors ${errors}, Warnings ${warnings}`}
      expanded={open}
      color={color}
      icon={icon}
      onPress={toggle}
      testID="status-bar-problems"
    />
  );
}

const styles = StyleSheet.create((theme) => ({
  counts: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  pair: { flexDirection: "row", alignItems: "center", gap: theme.spacing[1] },
  count: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
}));
