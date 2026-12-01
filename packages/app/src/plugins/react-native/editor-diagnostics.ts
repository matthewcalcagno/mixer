import type { WorkspaceFileDiagnostics } from "@mixer/plugin/client/ui";

export function useWorkspaceFileDiagnostics(_input: {
  serverId: string;
  workspaceId: string | null;
  path: string;
  content: string;
}): WorkspaceFileDiagnostics | null {
  return null;
}
