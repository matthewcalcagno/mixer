import { useCallback, useMemo, useState, type ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { ContextMenu, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { WORKSPACE_SECONDARY_HEADER_HEIGHT, useIsCompactFormFactor } from "@/constants/layout";
import { ICON_SIZE } from "@/styles/theme";
import type { DraggableListDragHandleProps } from "@/components/draggable-list.types";

export const EXPLORER_ACTIVITY_TAB_GAP = 4;
export const explorerActivityTabWidth = (compact: boolean) => (compact ? 44 : 34);

export function ExplorerActivityRail({
  children,
  testID,
}: {
  children: ReactNode;
  testID?: string;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.rail}
      contentContainerStyle={styles.items}
      testID={testID}
    >
      {children}
    </ScrollView>
  );
}
export function ExplorerActivityTab({
  label,
  selected,
  hasPreviousTab,
  onPress,
  children,
  menu,
  dragHandleProps,
  testID,
}: {
  label: string;
  selected: boolean;
  hasPreviousTab: boolean;
  onPress(): void;
  children: ReactNode;
  menu?: ReactNode;
  dragHandleProps?: DraggableListDragHandleProps;
  testID: string;
}) {
  const compact = useIsCompactFormFactor();
  const [hovered, setHovered] = useState(false);
  const enter = useCallback(() => setHovered(true), []);
  const leave = useCallback(() => setHovered(false), []);
  const state = useMemo(() => ({ selected }), [selected]);
  const style = useMemo(
    () => [
      styles.button,
      hovered && styles.hovered,
      selected && styles.selected,
      { width: explorerActivityTabWidth(compact) },
    ],
    [compact, hovered, selected],
  );
  return (
    <View style={styles.slot}>
      <ContextMenu>
        <Tooltip delayDuration={400} enabledOnDesktop enabledOnMobile={false}>
          <TooltipTrigger asChild triggerRefProp="triggerRef">
            <ContextMenuTrigger
              {...dragHandleProps?.attributes}
              {...dragHandleProps?.listeners}
              triggerRef={dragHandleProps?.setActivatorNodeRef}
              style={style}
              onPress={onPress}
              onHoverIn={enter}
              onHoverOut={leave}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={state}
              aria-selected={selected}
              testID={testID}
            >
              <View style={styles.icon}>{children}</View>
            </ContextMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="center" offset={8}>
            <Text style={styles.tooltip}>{label}</Text>
          </TooltipContent>
        </Tooltip>
        {menu}
      </ContextMenu>
      {selected && (
        <>
          {hasPreviousTab && (
            <View pointerEvents="none" style={[styles.join, styles.joinLeft]}>
              <View style={[styles.curve, styles.curveLeft]} />
            </View>
          )}
          <View pointerEvents="none" style={[styles.join, styles.joinRight]}>
            <View style={[styles.curve, styles.curveRight]} />
          </View>
        </>
      )}
    </View>
  );
}
const styles = StyleSheet.create((theme) => ({
  rail: {
    height: WORKSPACE_SECONDARY_HEADER_HEIGHT,
    flexGrow: 0,
    backgroundColor: theme.colors.surfaceSidebar,
    boxShadow: `inset 0 -1px ${theme.colors.border}`,
  },
  items: {
    flexDirection: "row",
    alignItems: "center",
    paddingRight: EXPLORER_ACTIVITY_TAB_GAP,
    gap: EXPLORER_ACTIVITY_TAB_GAP,
  },
  slot: { position: "relative" },
  button: {
    height: WORKSPACE_SECONDARY_HEADER_HEIGHT,
    paddingHorizontal: theme.spacing[1],
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    userSelect: "none",
  },
  hovered: { backgroundColor: theme.colors.surfaceSidebarHover },
  selected: {
    backgroundColor: theme.colors.surfaceSidebar,
    borderTopLeftRadius: theme.borderRadius.lg,
    borderTopRightRadius: theme.borderRadius.lg,
    boxShadow: `inset 1px 0 ${theme.colors.border}, inset -1px 0 ${theme.colors.border}, inset 0 1px ${theme.colors.border}`,
  },
  join: {
    position: "absolute",
    bottom: 0,
    width: theme.borderRadius.base + 1,
    height: theme.borderRadius.base + 1,
    backgroundColor: theme.colors.surfaceSidebar,
    zIndex: 1,
  },
  joinLeft: { right: "100%", marginRight: -1 },
  joinRight: { left: "100%", marginLeft: -1 },
  curve: { flex: 1, borderColor: theme.colors.border, borderBottomWidth: 1 },
  curveLeft: { borderRightWidth: 1, borderBottomRightRadius: theme.borderRadius.base },
  curveRight: { borderLeftWidth: 1, borderBottomLeftRadius: theme.borderRadius.base },
  icon: {
    width: ICON_SIZE.md,
    height: ICON_SIZE.md,
    alignItems: "center",
    justifyContent: "center",
  },
  tooltip: { color: theme.colors.foreground, fontSize: theme.fontSize.sm },
}));
