// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DesktopWindowTitlebar } from "./window-titlebar";

const route = vi.hoisted(() => ({
  pathname: "/settings/about",
  title: "Mixer",
  workspaceName: "",
}));
const setCommandCenterOpen = vi.hoisted(() => vi.fn());
vi.mock("lucide-react-native", () => ({ Search: () => null, Settings: () => null }));
vi.mock("expo-router", () => ({ usePathname: () => route.pathname, router: { push: vi.fn() } }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("react-native-unistyles", () => ({
  StyleSheet: { create: () => ({}) },
  withUnistyles: () => () => null,
}));
vi.mock("@/constants/layout", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/constants/layout")>()),
  useIsCompactFormFactor: () => false,
}));
vi.mock("@/constants/platform", () => ({ getIsElectron: () => true }));
vi.mock("@/desktop/window-title", () => ({
  useDesktopWindowTitle: (select: (state: typeof route) => string) => select(route),
}));
vi.mock("@/stores/keyboard-shortcuts-store", () => ({
  useKeyboardShortcutsStore: (
    select: (state: { setCommandCenterOpen: typeof setCommandCenterOpen }) => unknown,
  ) => select({ setCommandCenterOpen }),
}));
vi.mock("./titlebar-drag-region", () => ({
  TitlebarDragRegion: () => <div data-testid="drag-region" />,
}));
vi.mock("@/components/ui/pane-content-toolbar", () => ({
  ToolbarButton: () => <button type="button">Settings</button>,
}));
vi.mock("@/components/sidebar/sidebar-help-menu", () => ({
  ApplicationHelpMenu: () => <div data-testid="application-help-menu" />,
}));
vi.mock("@/hooks/use-shortcut-keys", () => ({ useShortcutKeys: () => [] }));
vi.mock("@/utils/desktop-window", () => ({
  useCustomDesktopWindowControls: () => ({ visible: false, mode: null }),
}));
afterEach(cleanup);
beforeEach(() => {
  route.title = "Mixer";
  route.workspaceName = "";
});

it("hides an unavailable workspace's empty title without removing window controls", () => {
  route.pathname = "/h/server/workspace/missing";
  route.title = "";
  const view = render(<DesktopWindowTitlebar visible />);
  expect(view.queryByTestId("desktop-window-title")).toBeNull();
  expect(view.getByTestId("drag-region")).toBeTruthy();
  expect(view.getByRole("button", { name: "Settings" })).toBeTruthy();
});

it.each([
  "/",
  "/new",
  "/open-project",
  "/h/server",
  "/settings",
  "/settings/about",
  "/settings/host/server/agents",
  "/h/server/settings",
  "/sidebar/custom",
  "/h/server/plugin/custom/dashboard",
  "/h/server/plugin/custom/sidebar/main",
])("hides the centered title on %s without removing window chrome", (pathname) => {
  route.pathname = pathname;
  const view = render(<DesktopWindowTitlebar visible />);
  expect(view.queryByTestId("desktop-window-title")).toBeNull();
  expect(view.getByTestId("drag-region")).toBeTruthy();
  expect(view.getByRole("button", { name: "Settings" })).toBeTruthy();
});

it.each(["/h/server/workspace/one", "/h/server/agent/one"])(
  "keeps the title on project route %s",
  (pathname) => {
    route.pathname = pathname;
    const view = render(<DesktopWindowTitlebar visible />);
    expect(view.getByTestId("desktop-window-title").textContent).toBe("Mixer");
  },
);

it("keeps the native Help menu registered when the compact window hides its titlebar", () => {
  const view = render(<DesktopWindowTitlebar visible={false} />);
  expect(view.queryByTestId("desktop-window-titlebar")).toBeNull();
  expect(view.getByTestId("application-help-menu")).toBeTruthy();
});

it("opens Search from the centered workspace name", () => {
  route.pathname = "/h/server/workspace/one";
  route.title = "editor.ts — Store Customer";
  route.workspaceName = "Store Customer";
  const view = render(<DesktopWindowTitlebar visible />);

  expect(view.getByTestId("desktop-window-title").textContent).toBe("Store Customer");
  fireEvent.click(view.getByRole("button", { name: "sidebar.sections.search Store Customer" }));
  expect(setCommandCenterOpen).toHaveBeenCalledWith(true);
});
