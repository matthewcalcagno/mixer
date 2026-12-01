import * as monaco from "monaco-editor/esm/vs/editor/editor.api.js";
import "./error-lens.css";

const severityClasses = {
  [monaco.MarkerSeverity.Error]: "error",
  [monaco.MarkerSeverity.Warning]: "warning",
  [monaco.MarkerSeverity.Info]: "info",
  [monaco.MarkerSeverity.Hint]: "hint",
} as const;
const MAX_MESSAGE_LENGTH = 500;
const MAX_INLINE_MESSAGES = 1_000;
const VIEWPORT_BUFFER = 20;

function displaySeverity(marker: monaco.editor.IMarker): monaco.MarkerSeverity {
  if (
    marker.severity < monaco.MarkerSeverity.Warning &&
    marker.tags?.includes(monaco.MarkerTag.Unnecessary)
  )
    return monaco.MarkerSeverity.Warning;
  return marker.severity;
}

function lineMarkers(model: monaco.editor.ITextModel) {
  const byLine = new Map<number, monaco.editor.IMarker>();
  const version = model.getVersionId();
  for (const marker of monaco.editor.getModelMarkers({ resource: model.uri })) {
    if (marker.modelVersionId !== undefined && marker.modelVersionId !== version) continue;
    const line = marker.startLineNumber;
    if (line < 1 || line > model.getLineCount()) continue;
    const current = byLine.get(line);
    if (!current || marker.severity > current.severity) byLine.set(line, marker);
  }
  return byLine;
}

function messageDecorations(
  editor: monaco.editor.ICodeEditor,
  model: monaco.editor.ITextModel,
  byLine: Map<number, monaco.editor.IMarker>,
): monaco.editor.IModelDeltaDecoration[] {
  const viewport = byLine.size > MAX_INLINE_MESSAGES ? editor.getVisibleRanges() : null;
  const result: monaco.editor.IModelDeltaDecoration[] = [];
  for (const [line, marker] of byLine) {
    const kind = severityClasses[displaySeverity(marker)];
    if (
      viewport &&
      !viewport.some(
        (range) =>
          line >= range.startLineNumber - VIEWPORT_BUFFER &&
          line <= range.endLineNumber + VIEWPORT_BUFFER,
      )
    )
      continue;
    const column = model.getLineMaxColumn(line);
    result.push({
      range: new monaco.Range(line, column, line, column),
      options: {
        showIfCollapsed: true,
        // Move the entire empty range past text inserted at the end of the line.
        stickiness: monaco.editor.TrackedRangeStickiness.GrowsOnlyWhenTypingAfter,
        // Monaco orders `before` injections ahead of Git's `after` at the same column.
        before: {
          content: `    ${inlineMessage(marker.message)}`,
          inlineClassName: `mixer-error-lens mixer-error-lens-${kind}`,
          cursorStops: monaco.editor.InjectedTextCursorStops.None,
        },
      },
    });
  }
  return result;
}

function lineHighlights(
  model: monaco.editor.ITextModel,
  byLine: Map<number, monaco.editor.IMarker>,
): monaco.editor.IModelDeltaDecoration[] {
  const result: monaco.editor.IModelDeltaDecoration[] = [];
  for (const [line, marker] of byLine) {
    const severity = displaySeverity(marker);
    if (severity < monaco.MarkerSeverity.Warning) continue;
    result.push({
      range: new monaco.Range(
        line,
        model.getLineMaxColumn(line),
        line,
        model.getLineMaxColumn(line),
      ),
      options: {
        isWholeLine: true,
        className: `mixer-error-lens-line-${severityClasses[severity]}`,
        showIfCollapsed: true,
      },
    });
  }
  return result;
}

function inlineMessage(message: string) {
  const singleLine = message.trim().replace(/\r\n|\n|\r/g, " ⏎ ");
  return singleLine.length > MAX_MESSAGE_LENGTH
    ? singleLine.slice(0, MAX_MESSAGE_LENGTH - 1) + "…"
    : singleLine;
}

/** Bundled editor plugin. Markers are shared by Monaco workers and all host language providers. */
export function installErrorLens(editor: monaco.editor.ICodeEditor): monaco.IDisposable {
  const messages = editor.createDecorationsCollection();
  const highlights = editor.createDecorationsCollection();
  let byLine = new Map<number, monaco.editor.IMarker>();
  let renderedVersion: number | undefined;
  let markersChanged = true;
  let frame: number | undefined;
  const schedule = (refreshMarkers: boolean) => {
    markersChanged ||= refreshMarkers;
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      const model = editor.getModel();
      if (!model || model.isDisposed()) {
        byLine.clear();
        messages.clear();
        highlights.clear();
        return;
      }
      if (markersChanged) {
        byLine = lineMarkers(model);
        highlights.set(lineHighlights(model, byLine));
        renderedVersion = model.getVersionId();
        markersChanged = false;
      }
      // On an edit, Monaco moves existing decorations with the text. Do not recalculate
      // their positions from old marker ranges until the language server publishes again.
      if (model.getVersionId() === renderedVersion)
        messages.set(messageDecorations(editor, model, byLine));
    });
  };
  const markerListener = monaco.editor.onDidChangeMarkers((resources) => {
    const uri = editor.getModel()?.uri.toString();
    if (uri && resources.some((resource) => resource.toString() === uri)) schedule(true);
  });
  const modelListener = editor.onDidChangeModel(() => schedule(true));
  const scrollListener = editor.onDidScrollChange((event) => {
    if (event.scrollTopChanged && byLine.size > MAX_INLINE_MESSAGES) schedule(false);
  });
  schedule(true);

  return {
    dispose() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      markerListener.dispose();
      modelListener.dispose();
      scrollListener.dispose();
      messages.clear();
      highlights.clear();
    },
  };
}
