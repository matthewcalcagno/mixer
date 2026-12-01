import { create } from "zustand";

export const useBottomPanel = create<{
  workspaceKey: string | null;
  toggle(workspaceKey: string): void;
  close(workspaceKey: string): void;
}>((set) => ({
  workspaceKey: null,
  toggle: (workspaceKey) =>
    set((state) => ({
      workspaceKey: state.workspaceKey === workspaceKey ? null : workspaceKey,
    })),
  close: (workspaceKey) =>
    set((state) => (state.workspaceKey === workspaceKey ? { workspaceKey: null } : state)),
}));
