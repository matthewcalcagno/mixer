import type { SurfaceBackdrop } from "@/styles/surface-backdrop";

/** The surface a tab rail paints: a pane header or the Explorer sidebar. */
export type WorkspaceTabRailSurface = "surface" | "sidebar";

/**
 * The fill of a tab chip, named as the surface token it paints so the chip style and everything
 * knocking out of it (the running-status ring, the trailing-action scrim) agree.
 *
 * The editor tab rail shares the editor background. The outline identifies the active tab.
 * Sidebar tabs use sidebar hover and selected tokens.
 */
export function resolveWorkspaceTabChipBackdrop({
  rail,
  isActiveFocused,
  isFilled,
}: {
  rail: WorkspaceTabRailSurface;
  isActiveFocused: boolean;
  isFilled: boolean;
}): SurfaceBackdrop {
  if (rail === "sidebar") {
    if (isActiveFocused) return "surfaceSidebarSelected";
    return isFilled ? "surfaceSidebarHover" : "surfaceSidebar";
  }
  return "surface0";
}
