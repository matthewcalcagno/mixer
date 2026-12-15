import { View } from "react-native";
import { useCallback, useLayoutEffect, useMemo } from "react";
import { router, usePathname } from "expo-router";
import { Search, Settings } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useIsCompactFormFactor } from "@/constants/layout";
import { getIsElectron, getIsElectronMac } from "@/constants/platform";
import { updateDesktopWindowChrome } from "@/desktop/electron/window";
import { useDesktopWindowTitle } from "@/desktop/window-title";
import { TitlebarDragRegion } from "./titlebar-drag-region";
import { ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { Button } from "@/components/ui/button";
import {
  buildSettingsRoute,
  parseHostWorkspaceRouteFromPathname,
  parseHostAgentRouteFromPathname,
} from "@/utils/host-routes";
import { useShortcutKeys } from "@/hooks/use-shortcut-keys";
import { useCustomDesktopWindowControls } from "@/utils/desktop-window";
import { getDesktopWindowControlsWidth } from "@/desktop/window-chrome-presentation";
import { smallIconButtonChromeFrameSize } from "@/components/ui/icon-button-chrome";
import { ICON_SIZE, SPACING } from "@/styles/theme";
import { ApplicationHelpMenu } from "@/components/sidebar/sidebar-help-menu";
import { useKeyboardShortcutsStore } from "@/stores/keyboard-shortcuts-store";

const SettingsIcon = withUnistyles(Settings, (theme) => ({ color: theme.colors.foregroundMuted }));

export function useHasDesktopTitlebar(): boolean {
  const isCompact = useIsCompactFormFactor();
  return !isCompact && getIsElectron();
}

export function useProjectTitlebarLabel(): string {
  const pathname = usePathname();
  const label = useDesktopWindowTitle((state) => state.workspaceName || state.title);
  const isProjectPage =
    parseHostWorkspaceRouteFromPathname(pathname) !== null ||
    parseHostAgentRouteFromPathname(pathname) !== null;
  return isProjectPage ? label : "";
}

export function DesktopWindowTitlebar({ visible }: { visible: boolean }) {
  const title = useProjectTitlebarLabel();
  const hasSearch = title.length > 0;
  useLayoutEffect(() => {
    if (!getIsElectronMac()) return;
    void updateDesktopWindowChrome({
      trafficLightOffsetY: visible && hasSearch ? SPACING[2] / 2 : 0,
    });
  }, [hasSearch, visible]);
  const setCommandCenterOpen = useKeyboardShortcutsStore((state) => state.setCommandCenterOpen);
  const openSearch = useCallback(() => setCommandCenterOpen(true), [setCommandCenterOpen]);
  const { t } = useTranslation();
  const shortcut = useShortcutKeys("toggle-settings");
  const controls = useCustomDesktopWindowControls();
  const controlsWidth =
    controls.visible && controls.mode ? getDesktopWindowControlsWidth(controls.mode) : 0;
  const actionStyle = useMemo(
    () => [
      styles.actions,
      {
        right: controlsWidth + SPACING[4] - (smallIconButtonChromeFrameSize() - ICON_SIZE.md) / 2,
      },
    ],
    [controlsWidth],
  );
  const openSettings = useCallback(() => router.push(buildSettingsRoute()), []);
  if (!visible) return <ApplicationHelpMenu />;
  return (
    <View style={[styles.bar, hasSearch && styles.barWithSearch]} testID="desktop-window-titlebar">
      <TitlebarDragRegion />
      {hasSearch && (
        <View pointerEvents="box-none" style={styles.titleFrame}>
          <Button
            variant="ghost"
            size="xs"
            accessibilityLabel={`${t("sidebar.sections.search")} ${title}`}
            leftIcon={Search}
            onPress={openSearch}
            style={styles.search}
            textStyle={styles.title}
            numberOfLines={1}
            testID="desktop-window-title"
          >
            {title}
          </Button>
        </View>
      )}
      <View style={actionStyle} testID="desktop-window-settings">
        <ApplicationHelpMenu />
        <ToolbarButton
          label={t("sidebar.actions.settings")}
          onPress={openSettings}
          shortcut={shortcut}
          testID="sidebar-settings"
        >
          <SettingsIcon size={ICON_SIZE.md} />
        </ToolbarButton>
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  bar: {
    position: "relative",
    height: theme.spacing[7],
    flexShrink: 0,
    backgroundColor: theme.colors.background,
    justifyContent: "center",
  },
  titleFrame: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 160,
    right: 160,
    alignItems: "center",
    justifyContent: "center",
  },
  barWithSearch: {
    height: theme.spacing[7] + theme.spacing[2],
  },
  title: {
    flexShrink: 1,
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
  },
  search: {
    width: "100%",
    maxWidth: 560,
    height: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[3],
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  actions: {
    position: "absolute",
    top: 0,
    bottom: 0,
    justifyContent: "center",
    alignItems: "center",
    flexDirection: "row",
    gap: theme.spacing[1],
  },
}));
