import { useEffect, useState } from "react";
import { z } from "zod";
import { providerForDocument } from "@mixer/protocol/language-services";
import type { WorkspaceFileDiagnostics } from "@mixer/plugin/client/ui";
import { leaseLanguage } from "@/file-panels/source/editor/language-bridge.electron";
import { readLanguageProviders } from "@/file-panels/source/editor/language-provider-catalog.electron";
import { workspaceDocuments } from "@/file-panels/source/editor/workspace";
import { useHostRuntimeClient } from "@/runtime/host-runtime";
import { useWorkspaceFields } from "@/stores/session-store-hooks";

const position = z.object({
  line: z.number().int().nonnegative(),
  character: z.number().int().nonnegative(),
});
const report = z.object({
  diagnostics: z.array(
    z.object({
      range: z.object({ start: position, end: position }),
      severity: z.literal([1, 2, 3, 4]).optional(),
      message: z.string(),
      source: z.string().optional(),
      code: z.union([z.string(), z.number()]).optional(),
      tags: z.array(z.literal([1, 2])).optional(),
    }),
  ),
});
const markerSeverity = { 1: 8, 2: 4, 3: 2, 4: 1 } as const;

export function useWorkspaceFileDiagnostics({
  serverId,
  workspaceId,
  path,
  content,
}: {
  serverId: string;
  workspaceId: string | null;
  path: string;
  content: string;
}): WorkspaceFileDiagnostics | null {
  const client = useHostRuntimeClient(serverId);
  const root = useWorkspaceFields(
    serverId,
    workspaceId,
    (workspace) => workspace.workspaceDirectory,
  );
  const key = JSON.stringify([serverId, workspaceId, root, path]);
  const [result, setResult] = useState<{ key: string; value: WorkspaceFileDiagnostics } | null>(
    null,
  );
  useEffect(() => {
    setResult(null);
    if (
      !client ||
      !workspaceId ||
      !root ||
      client.getLastServerInfoMessage()?.features?.languageServers !== true
    )
      return;
    let disposed = false;
    let cleanup: (() => void) | undefined;
    async function subscribe() {
      if (!client || !workspaceId || !root) return;
      const providers = await readLanguageProviders(client);
      const provider = providerForDocument(path, providers);
      if (disposed || !provider || provider.status === "missing") return;
      const documents = workspaceDocuments(client, root);
      const document = documents.document(path);
      const lease = leaseLanguage({
        client,
        workspaceId,
        documents,
        language: provider.id,
        provider,
      });
      const releaseDocument = document.acquire();
      const { session } = lease;
      function update() {
        const snapshot = document.model.getSnapshot();
        const parsed = report.safeParse(
          session.diagnosticsFor(session.uri(document.path), snapshot.version),
        );
        setResult(
          parsed.success
            ? {
                key,
                value: {
                  content: snapshot.content,
                  markers: parsed.data.diagnostics.map(
                    ({ range, severity, message, source, code, tags }) => ({
                      startLineNumber: range.start.line + 1,
                      startColumn: range.start.character + 1,
                      endLineNumber: range.end.line + 1,
                      endColumn: range.end.character + 1,
                      severity: markerSeverity[severity ?? 1],
                      message,
                      source,
                      code: code === undefined ? undefined : String(code),
                      tags,
                    }),
                  ),
                },
              }
            : null,
        );
      }
      function notify(method: string, params: unknown) {
        if (
          method === "textDocument/publishDiagnostics" &&
          typeof params === "object" &&
          params &&
          "uri" in params &&
          params.uri === session.uri(document.path)
        )
          update();
      }
      session.frames.add(notify);
      const unsubscribe = document.model.subscribe(update);
      cleanup = () => {
        unsubscribe();
        session.frames.delete(notify);
        releaseDocument();
        lease.release();
      };
      await document.ready();
      if (disposed) return;
      await session.synchronize();
      if (!disposed) update();
    }
    void subscribe().catch(() => {
      if (!disposed) setResult(null);
    });
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [client, key, path, root, workspaceId]);
  const value = result?.key === key ? result.value : null;
  return value?.content === content ? value : null;
}
