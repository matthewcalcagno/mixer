import { useCallback, useMemo, useRef, useState } from "react";
import {
  SectionList,
  Text,
  View,
  type PressableStateCallbackType,
  type SectionListRenderItem,
} from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import {
  ChevronDown,
  ChevronRight,
  CircleX,
  CopyMinus,
  CopyPlus,
  Info,
  Search,
  TriangleAlert,
  X,
} from "lucide-react-native";
import { useStore } from "zustand";
import { PressHighlight } from "@/components/ui/press-highlight";
import { EditingTextInput, type EditingTextInputHandle } from "@/components/ui/text-input";
import { ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { MaterialFileIcon } from "@/components/material-file-icon";
import {
  workspaceProblems,
  type WorkspaceProblem,
} from "@/file-panels/source/editor/workspace-problems";
import type { WorkspaceDocuments } from "@/file-panels/source/editor/documents";
import { resolveWorkspaceFilePaths, type WorkspaceFileLocation } from "@/workspace/file-open";

interface ProblemSection {
  path: string;
  count: number;
  expanded: boolean;
}

function ProblemFile({
  section: { path, count, expanded },
  onToggle,
}: {
  section: ProblemSection;
  onToggle(path: string): void;
}) {
  const slash = path.lastIndexOf("/");
  const filename = path.slice(slash + 1);
  const directory = path.slice(0, Math.max(0, slash));
  const toggle = useCallback(() => onToggle(path), [onToggle, path]);
  const accessibilityState = useMemo(() => ({ expanded }), [expanded]);
  const Chevron = expanded ? DownIcon : RightIcon;
  return (
    <PressHighlight
      accessibilityRole="button"
      accessibilityLabel={`${path}, ${count} problems`}
      accessibilityState={accessibilityState}
      onPress={toggle}
      style={fileStyle}
    >
      <Chevron size={14} style={styles.fixedIcon} />
      <View style={styles.fixedIcon}>
        <MaterialFileIcon fileName={filename} size={16} />
      </View>
      <Text numberOfLines={1} style={styles.filename}>
        {filename}
      </Text>
      {!!directory && (
        <Text numberOfLines={1} style={styles.directory}>
          {directory}
        </Text>
      )}
      <ProblemCount count={count} />
    </PressHighlight>
  );
}

function ProblemCount({ count }: { count: number }) {
  return <Text style={styles.count}>{count}</Text>;
}

const problemKey = (problem: WorkspaceProblem, index: number) =>
  JSON.stringify([problem.range.start, problem.source, problem.code, problem.message, index]);
const rowStyle = ({ pressed, hovered }: PressableStateCallbackType) => [
  styles.row,
  hovered && styles.hovered,
  pressed && styles.pressed,
];
const fileStyle = ({ pressed, hovered }: PressableStateCallbackType) => [
  styles.file,
  hovered && styles.hovered,
  pressed && styles.pressed,
];

export function WorkspaceProblemsPanel({
  documents,
  onOpenFile,
  onClose,
}: {
  documents: WorkspaceDocuments;
  onOpenFile(location: WorkspaceFileLocation): void;
  onClose(): void;
}) {
  const reports = useStore(workspaceProblems(documents));
  const filterInput = useRef<EditingTextInputHandle>(null);
  const [filter, setFilter] = useState("");
  const [expansion, setExpansion] = useState({ expanded: true, overrides: new Set<string>() });
  const toggleFile = useCallback((path: string) => {
    setExpansion((previous) => {
      const overrides = new Set(previous.overrides);
      if (!overrides.delete(path)) overrides.add(path);
      return { ...previous, overrides };
    });
  }, []);
  const sections = useMemo(() => {
    const query = filter.trim().toLowerCase();
    const files = new Map<string, WorkspaceProblem[]>();
    for (const { path, problems } of reports) {
      const location = resolveWorkspaceFilePaths({ path, workspaceRoot: documents.root });
      if (!location?.relativePath) continue;
      const matching = problems.filter((problem) =>
        [location.relativePath, problem.message, problem.source, problem.code].some((value) =>
          String(value ?? "")
            .toLowerCase()
            .includes(query),
        ),
      );
      if (!matching.length) continue;
      const file = files.get(location.relativePath) ?? [];
      file.push(...matching);
      files.set(location.relativePath, file);
    }
    return [...files]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([path, data]) => {
        const expanded = expansion.expanded !== expansion.overrides.has(path);
        return {
          key: path,
          path,
          count: data.length,
          expanded,
          data: expanded ? data.sort(compareProblems) : [],
        };
      });
  }, [documents.root, expansion, filter, reports]);
  const renderFileHeader = useCallback(
    ({ section }: { section: ProblemSection }) => (
      <ProblemFile section={section} onToggle={toggleFile} />
    ),
    [toggleFile],
  );
  const count = reports.reduce((total, report) => total + report.problems.length, 0);
  const anyExpanded = sections.some((section) => section.expanded);
  const toggleGroups = useCallback(() => {
    setExpansion({ expanded: !anyExpanded, overrides: new Set() });
  }, [anyExpanded]);
  const clearFilter = useCallback(() => {
    filterInput.current?.replaceText("");
    setFilter("");
    filterInput.current?.focus();
  }, []);
  const empty = useMemo(
    () => (
      <Text style={styles.empty}>
        {filter.trim()
          ? "No matching problems."
          : "No problems have been reported in this workspace."}
      </Text>
    ),
    [filter],
  );
  const renderProblem = useCallback<SectionListRenderItem<WorkspaceProblem, ProblemSection>>(
    ({ item, section }) => (
      <ProblemRow problem={item} path={section.path} onOpenFile={onOpenFile} />
    ),
    [onOpenFile],
  );
  return (
    <>
      <View style={styles.header}>
        <View style={styles.tab}>
          <Text accessibilityRole="header" style={styles.title}>
            Problems
          </Text>
          {count > 0 && <ProblemCount count={count} />}
        </View>
        <View style={styles.actions}>
          <View style={styles.filterBox}>
            <SearchIcon size={13} />
            <FilterInput
              style={styles.filter}
              accessibilityLabel="Filter problems"
              placeholder="Filter problems"
              ref={filterInput}
              onChangeText={setFilter}
            />
            {filter.length > 0 && (
              <ToolbarButton compact label="Clear filter" tooltipSide="top" onPress={clearFilter}>
                <CloseIcon size={12} />
              </ToolbarButton>
            )}
          </View>
          <ToolbarButton
            compact
            label={anyExpanded ? "Collapse all files" : "Expand all files"}
            tooltipSide="top"
            disabled={sections.length === 0}
            onPress={toggleGroups}
          >
            {anyExpanded ? <CollapseIcon size={14} /> : <ExpandIcon size={14} />}
          </ToolbarButton>
          <View style={styles.toolbarDivider} />
          <ToolbarButton compact label="Close" tooltipSide="top" onPress={onClose}>
            <CloseIcon size={15} />
          </ToolbarButton>
        </View>
      </View>
      <SectionList
        testID="workspace-problems-panel"
        style={styles.list}
        contentContainerStyle={styles.listContent}
        sections={sections}
        stickySectionHeadersEnabled={false}
        keyExtractor={problemKey}
        ListEmptyComponent={empty}
        renderSectionHeader={renderFileHeader}
        renderItem={renderProblem}
      />
    </>
  );
}

function compareProblems(left: WorkspaceProblem, right: WorkspaceProblem) {
  return (
    left.severity - right.severity ||
    left.range.start.line - right.range.start.line ||
    left.range.start.character - right.range.start.character
  );
}

function ProblemRow({
  problem,
  path,
  onOpenFile,
}: {
  problem: WorkspaceProblem;
  path: string;
  onOpenFile(location: WorkspaceFileLocation): void;
}) {
  const { line, character } = problem.range.start;
  const severity = severities[problem.severity];
  const Icon = severity.icon;
  const [wrap, setWrap] = useState(false);
  const toggleWrap = useCallback(() => setWrap((current) => !current), []);
  const wrapState = useMemo(() => ({ expanded: wrap }), [wrap]);
  const lines = problem.message.split(/\r?\n/);
  const source =
    problem.code === undefined ? problem.source : `${problem.source ?? ""}(${problem.code})`;
  const open = useCallback(
    () => onOpenFile({ path, lineStart: line + 1, columnStart: character + 1 }),
    [onOpenFile, path, line, character],
  );
  return (
    <View style={styles.problem}>
      <PressHighlight
        accessibilityRole="button"
        accessibilityLabel={`${severity.label}: ${problem.message}. ${path}, line ${line + 1}, column ${character + 1}`}
        onPress={open}
        style={rowStyle}
      >
        <View style={styles.problemLine}>
          <Icon size={14} style={styles.fixedIcon} />
          <Text style={styles.message} selectable={wrap} numberOfLines={wrap ? undefined : 1}>
            {lines[0]}
          </Text>
          {!!source && (
            <Text style={styles.source} numberOfLines={1}>
              {source}
            </Text>
          )}
          <Text
            style={styles.metadata}
            numberOfLines={1}
          >{`[Ln ${line + 1}, Col ${character + 1}]`}</Text>
        </View>
        {wrap &&
          lines.slice(1).map((text, index) => (
            <Text
              // oxlint-disable-next-line react/no-array-index-key -- These are fixed line positions within a single message; duplicate lines are valid.
              key={index}
              selectable
              style={styles.detail}
            >
              {text}
            </Text>
          ))}
      </PressHighlight>
      <PressHighlight
        accessibilityRole="button"
        accessibilityLabel={wrap ? "Show compact message" : "Show full message"}
        accessibilityState={wrapState}
        onPress={toggleWrap}
        style={styles.disclosure}
      >
        {wrap ? <DownIcon size={13} /> : <RightIcon size={13} />}
      </PressHighlight>
    </View>
  );
}

const mutedIcon = (theme: import("@/styles/theme").Theme) => ({
  color: theme.colors.foregroundMuted,
});
const CloseIcon = withUnistyles(X, mutedIcon);
const SearchIcon = withUnistyles(Search, mutedIcon);
const CollapseIcon = withUnistyles(CopyMinus, mutedIcon);
const ExpandIcon = withUnistyles(CopyPlus, mutedIcon);
const FilterInput = withUnistyles(EditingTextInput, (theme) => ({
  placeholderTextColor: theme.colors.foregroundMuted,
}));
const DownIcon = withUnistyles(ChevronDown, (theme) => ({ color: theme.colors.foregroundMuted }));
const RightIcon = withUnistyles(ChevronRight, (theme) => ({ color: theme.colors.foregroundMuted }));
const ErrorIcon = withUnistyles(CircleX, (theme) => ({ color: theme.colors.statusDanger }));
const WarningIcon = withUnistyles(TriangleAlert, (theme) => ({
  color: theme.colors.statusWarning,
}));
const InfoIcon = withUnistyles(Info, (theme) => ({ color: theme.colors.foregroundMuted }));
const severities = {
  1: { label: "Error", icon: ErrorIcon },
  2: { label: "Warning", icon: WarningIcon },
  3: { label: "Information", icon: InfoIcon },
  4: { label: "Hint", icon: InfoIcon },
} as const;

const styles = StyleSheet.create((theme) => ({
  header: {
    minHeight: 32,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    paddingHorizontal: theme.spacing[2],
  },
  tab: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    paddingRight: theme.spacing[1],
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.foreground,
  },
  title: { color: theme.colors.foreground, fontSize: theme.fontSize.chrome },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    minWidth: 0,
    flexShrink: 1,
    marginLeft: theme.spacing[2],
  },
  filterBox: {
    flexDirection: "row",
    alignItems: "center",
    width: 220,
    minWidth: 0,
    flexShrink: 1,
    height: 24,
    gap: theme.spacing[1],
    paddingHorizontal: theme.spacing[1.5],
    backgroundColor: theme.colors.surface1,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.sm,
  },
  filter: {
    flex: 1,
    minWidth: 0,
    padding: 0,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.chrome,
  },
  toolbarDivider: { width: 1, height: 14, backgroundColor: theme.colors.border },
  list: { flex: 1, minHeight: 0 },
  listContent: { paddingTop: 2, paddingBottom: 4, paddingHorizontal: theme.spacing[1] },
  problem: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginLeft: theme.spacing[2] + 3,
    borderLeftWidth: 1,
    borderLeftColor: theme.colors.border,
    paddingLeft: theme.spacing[6],
  },
  row: { flex: 1, minWidth: 0, borderRadius: theme.borderRadius.sm },
  problemLine: { minHeight: 22, flexDirection: "row", alignItems: "center", gap: theme.spacing[1] },
  fixedIcon: { flexShrink: 0 },
  disclosure: {
    width: 22,
    height: 22,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  hovered: { backgroundColor: theme.colors.surface1 },
  pressed: { backgroundColor: theme.colors.surface2 },
  file: {
    minHeight: 22,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    borderRadius: theme.borderRadius.sm,
    paddingHorizontal: theme.spacing[1],
  },
  filename: {
    flexShrink: 1,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.chrome,
    fontWeight: theme.fontWeight.medium,
  },
  directory: { flexShrink: 1, color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  count: {
    flexShrink: 0,
    minWidth: 16,
    marginLeft: 2,
    paddingHorizontal: 4,
    borderRadius: theme.borderRadius.full,
    textAlign: "center",
    color: theme.colors.accentForeground,
    backgroundColor: theme.colors.accent,
    fontSize: theme.fontSize.sm,
    lineHeight: 16,
  },
  message: {
    flexShrink: 1,
    minWidth: 0,
    marginLeft: theme.spacing[1],
    color: theme.colors.foreground,
    fontSize: theme.fontSize.chrome,
  },
  detail: {
    marginLeft: 14 + theme.spacing[1] * 2,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.chrome,
    lineHeight: 18,
  },
  source: {
    marginLeft: theme.spacing[1],
    flexShrink: 0,
    maxWidth: "26%",
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  empty: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.chrome,
    padding: theme.spacing[2],
  },
  metadata: { flexShrink: 0, color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
}));
