import { StandaloneServices } from "monaco-editor/esm/vs/editor/standalone/browser/standaloneServices.js";
import { IQuickInputService } from "monaco-editor/esm/vs/platform/quickinput/common/quickInput.js";

const groups = [
  {
    label: "change view",
    commands: [
      "editor.action.indentUsingSpaces",
      "editor.action.indentUsingTabs",
      "editor.action.changeTabDisplaySize",
    ],
  },
  {
    label: "convert file",
    commands: [
      "editor.action.detectIndentation",
      "editor.action.indentationToSpaces",
      "editor.action.indentationToTabs",
      "editor.action.trimTrailingWhitespace",
    ],
  },
];

// Standalone Monaco ships the actions and quick input, but no workbench status-bar command.
export async function openIndentationPicker(editor) {
  const items = [];
  for (const { label, commands } of groups) {
    const actions = commands
      .map((id) => editor.getAction(id))
      .filter((action) => action?.isSupported());
    if (!actions.length) continue;
    items.push({ type: "separator", label });
    for (const action of actions) items.push({ label: action.label, action });
  }
  if (!items.length) return;
  editor.focus();
  const quickInput = StandaloneServices.get(IQuickInputService);
  const picked = await quickInput.pick(items, { placeHolder: "Select Action" });
  if (picked) await picked.action.run();
}
