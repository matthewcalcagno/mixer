import path from "node:path";
import { Console } from "node:console";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import {
  createMessageConnection,
  StreamMessageReader,
  StreamMessageWriter,
} from "vscode-jsonrpc/node.js";
import { z } from "zod";

const connection = createMessageConnection(
  new StreamMessageReader(process.stdin),
  new StreamMessageWriter(process.stdout),
);
// Project config and plugins can log while loading. Keep stdout reserved for JSON-RPC.
globalThis.console = new Console({ stdout: process.stderr, stderr: process.stderr });

const document = z.object({ uri: z.string() });
const documentParams = z.object({ textDocument: document });
const openParams = z.object({ textDocument: document.extend({ text: z.string() }) });
const changeParams = documentParams.extend({
  contentChanges: z.tuple([z.object({ text: z.string() })]),
});
const buffers = new Map<string, string>();
const eslint = new ESLint({ flags: ["v10_config_lookup_from_file"] });

connection.onRequest("initialize", () => ({
  capabilities: {
    textDocumentSync: { openClose: true, change: 1 },
    diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
  },
}));
connection.onNotification("textDocument/didOpen", (params: unknown) => {
  const { textDocument } = openParams.parse(params);
  buffers.set(textDocument.uri, textDocument.text);
});
connection.onNotification("textDocument/didChange", (params: unknown) => {
  const { textDocument, contentChanges } = changeParams.parse(params);
  buffers.set(textDocument.uri, contentChanges[0].text);
});
connection.onNotification("textDocument/didClose", (params: unknown) => {
  buffers.delete(documentParams.parse(params).textDocument.uri);
});
connection.onRequest("textDocument/diagnostic", async (params: unknown) => {
  const { uri } = documentParams.parse(params).textDocument;
  const text = buffers.get(uri);
  if (text === undefined) return { kind: "full", items: [] };
  const filePath = fileURLToPath(uri);
  try {
    const config = await eslint.findConfigFile(filePath);
    if (!config) return { kind: "full", items: [] };
    const [result] = await eslint.lintText(text, { filePath });
    const items = (result?.messages ?? []).map((message) => {
      const line = Math.max(0, (message.line ?? 1) - 1);
      const character = Math.max(0, (message.column ?? 1) - 1);
      return {
        range: {
          start: { line, character },
          end: {
            line: (message.endLine ?? line + 1) - 1,
            character: message.endColumn === undefined ? character + 1 : message.endColumn - 1,
          },
        },
        severity: message.severity === 2 ? 1 : 2,
        source: "ESLint",
        code: message.ruleId ?? undefined,
        message: message.message,
      };
    });
    return { kind: "full", items };
  } catch (error) {
    return {
      kind: "full",
      items: [
        {
          range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
          severity: 2,
          source: "ESLint",
          message: `Could not lint ${path.basename(filePath)}: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
    };
  }
});
connection.onRequest("shutdown", () => null);
connection.onNotification("exit", () => connection.dispose());
connection.listen();
