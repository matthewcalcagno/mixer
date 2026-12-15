import * as monaco from "monaco-editor";
import {
  LEGACY_LANGUAGE_PROVIDERS,
  providerForDocument,
  providerForLanguage,
  type LanguageProvider,
} from "@mixer/protocol/language-services";
import { openIndentationPicker } from "./indentation-picker.js";
import { GitAnnotations } from "./git-annotations";
import { installErrorLens } from "./plugins/error-lens";
import { monacoThemeColors } from "./theme-colors";
import { monacoPreferences, applyModelPreferences } from "./preferences";
import { editorActiveLineColor, editorLineNumberColors } from "../preferences";
import { createTextMateHighlighter, registerTextMateLanguage } from "./textmate";
import { bundledLanguages, bundledLanguagesInfo } from "shiki/langs";
import { initVimMode, VimMode } from "monaco-vim";
import { connectJsonLanguageServer } from "./json-client";
import {
  connectProjectLanguageService,
  disableStandaloneTypeScriptServices,
} from "./project-language-client";
import {
  buildLanguageModes,
  resolveLanguageMode,
  languageServiceId,
  type LanguageMode,
} from "../language-modes";
import { isEditorCancellation } from "./errors";
import {
  editorCommandSchema,
  type EditorCommand,
  type EditorConfiguration,
  type EditorEvent,
  type MonacoTheme,
} from "./messages";

function emit(event: EditorEvent) {
  window.parent.postMessage(event, window.location.origin);
}

const MAX_TOKENIZATION_LINE_LENGTH = 20_000;

self.MonacoEnvironment = {
  getWorker(_moduleId, label) {
    let name = "editor";
    if (label === "typescript" || label === "javascript") name = "ts";
    else if (label === "json") name = "json";
    else if (["css", "scss", "less"].includes(label)) name = "css";
    else if (["html", "handlebars", "razor"].includes(label)) name = "html";
    return new Worker(new URL(`./${name}.worker.js`, window.location.href));
  },
};

let editor: monaco.editor.IStandaloneCodeEditor | null = null;
let textModel: monaco.editor.ITextModel | null = null;
let revision = 0;
let bufferVersion = 0;
let applyingUpdate = false;
let lineSeparator: EditorConfiguration["lineSeparator"] = "\n";
let vim: ReturnType<typeof initVimMode> | null = null;
let pendingConfiguration: EditorConfiguration | null = null;
let languageProviders: LanguageProvider[] = [];
let activeLanguageProvider = "";
let extendedLanguageFeatures = false;
let restartLanguageServices = false;
let configuring = false;
let disposed = false;
let jsonConnection: monaco.IDisposable | null = null;
let jsonConnectionAttempt = 0;
let jsonConnectionPending = false;
let projectConnection: monaco.IDisposable | null = null;
let eslintConnection: { key: string; controller: AbortController } | null = null;
let gitAnnotations: GitAnnotations | null = null;
let errorLens: monaco.IDisposable | null = null;
let diffEditor: monaco.editor.IStandaloneDiffEditor | null = null;
let diffModels: monaco.editor.ITextModel[] = [];
let diffViewModel: monaco.editor.IDiffEditorViewModel | null = null;
let stateTimer: ReturnType<typeof setTimeout> | null = null;
let layoutHighlightFrame: number | undefined;
type RevealLocation = NonNullable<EditorConfiguration["initialLocation"]>;
let pendingReveal: RevealLocation | null = null;

function saveViewState() {
  if (stateTimer) clearTimeout(stateTimer);
  stateTimer = null;
  const state = editor?.saveViewState();
  if (state) emit({ type: "view-state", state });
}

function scheduleViewStateSave() {
  if (stateTimer === null) stateTimer = setTimeout(saveViewState, 75);
}

function reveal(location: RevealLocation) {
  if (!editor || !textModel) {
    pendingReveal = location;
    return;
  }
  const start = Math.min(location.lineStart, textModel.getLineCount());
  const end = Math.max(start, Math.min(location.lineEnd ?? start, textModel.getLineCount()));
  const column = Math.min(location.columnStart ?? 1, textModel.getLineMaxColumn(start));
  editor.setSelection({
    startLineNumber: start,
    startColumn: column,
    endLineNumber: end,
    endColumn: end === start ? column : textModel.getLineMaxColumn(end),
  });
  editor.revealPositionInCenter({ lineNumber: start, column }, monaco.editor.ScrollType.Immediate);
}
let editorOwnsHistory = false;
let incrementalBufferChanges = false;
function changeHistory(redo: boolean) {
  if (!editorOwnsHistory) {
    emit({ type: "history", redo });
    return;
  }
  if (redo) void textModel?.redo();
  else void textModel?.undo();
}
VimMode.commands.undo = () => changeHistory(false);
VimMode.commands.redo = () => changeHistory(true);
let pendingContent: Pick<
  EditorConfiguration,
  "content" | "revision" | "lineSeparator" | "bufferVersion"
> | null = null;

monaco.json.jsonDefaults.setModeConfiguration({
  completionItems: false,
  hovers: false,
  diagnostics: false,
  documentFormattingEdits: false,
  documentRangeFormattingEdits: false,
  documentSymbols: true,
  colors: true,
  foldingRanges: true,
  selectionRanges: true,
  tokens: false,
});
monaco.typescript.typescriptDefaults.setCompilerOptions({
  target: monaco.typescript.ScriptTarget.ESNext,
  module: monaco.typescript.ModuleKind.ESNext,
  jsx: monaco.typescript.JsxEmit.ReactJSX,
  allowNonTsExtensions: true,
  allowJs: true,
  strict: true,
});

// Shiki supplies the TextMate registry, embedded grammars, Oniguruma WASM, and
// Monaco's encoded token provider. All grammar chunks are bundled on this origin.
const highlighter = createTextMateHighlighter();
const tokenProviders = new Map<string, { grammar: string; provider: monaco.IDisposable }>();
let selectedLanguageMode: LanguageMode | null = null;
let appliedTheme: string | null = null;
const registeredLanguages = new Set(monaco.languages.getLanguages().map((language) => language.id));
for (const language of bundledLanguagesInfo) {
  if (!registeredLanguages.has(language.id))
    monaco.languages.register({ id: language.id, aliases: language.aliases });
}
const languageModes = buildLanguageModes(monaco.languages.getLanguages(), bundledLanguagesInfo);

async function configureTheme(theme: MonacoTheme) {
  const key = JSON.stringify([
    theme.colorScheme,
    theme.background,
    theme.foreground,
    theme.cursor,
    theme.foregroundMuted,
    theme.border,
    theme.selection,
  ]);
  // Reapplying Monaco's color map invalidates model tokens. Buffer/status updates and font
  // changes must not restart tokenization after the opening viewport has already been painted.
  if (key === appliedTheme) return;
  const syntax = await highlighter;
  const base = `github-turbo-${theme.colorScheme}`;
  const { colorMap } = syntax.setTheme(base);
  monaco.editor.defineTheme("mixer", {
    base: theme.colorScheme === "dark" ? "vs-dark" : "vs",
    inherit: true,
    rules: [],
    colors: monacoThemeColors({
      "editor.background": theme.background,
      "editor.foreground": theme.foreground,
      "editorUnnecessaryCode.opacity": theme.colorScheme === "dark" ? "#0000008c" : "#00000077",
      "editorCursor.foreground": theme.cursor,
      "editorLineNumber.foreground": editorLineNumberColors(theme.colorScheme).inactive,
      "editorLineNumber.activeForeground": editorLineNumberColors(theme.colorScheme).active,
      "editor.lineHighlightBorder": "#00000000",
      "editor.lineHighlightBackground": editorActiveLineColor(theme.colorScheme),
      "editor.selectionBackground": theme.selection,
      "editor.inactiveSelectionBackground": theme.selection,
      "editorWidget.background": theme.background,
      "editorWidget.border": theme.border,
      "editorSuggestWidget.background": theme.background,
      "editorSuggestWidget.foreground": theme.foreground,
      "editorSuggestWidget.border": theme.border,
    }),
  });
  monaco.editor.setTheme("mixer");
  monaco.languages.setColorMap(colorMap);
  appliedTheme = key;
}

async function configureLanguage(filename: string, selection?: LanguageMode): Promise<string> {
  const mode =
    selection ??
    resolveLanguageMode({
      filename,
      content: "",
      override: null,
      associations: {},
      modes: languageModes,
      registrations: monaco.languages.getLanguages(),
    });
  const language = mode.monacoId;
  if (!monaco.languages.getLanguages().some((item) => item.id === language))
    monaco.languages.register({ id: language });
  const syntax = await highlighter;
  if (disposed) return language;
  const grammarLanguage = mode.grammar;
  if (Object.hasOwn(bundledLanguages, grammarLanguage)) {
    // Narrow through Shiki's exported registry rather than asserting language IDs.
    const registration = Object.entries(bundledLanguages).find(([id]) => id === grammarLanguage);
    if (registration) {
      await syntax.loadLanguage(registration[1]);
      if (tokenProviders.get(language)?.grammar !== grammarLanguage) {
        tokenProviders.get(language)?.provider.dispose();
        const provider = registerTextMateLanguage({
          monaco,
          highlighter: syntax,
          language,
          grammarLanguage,
        });
        tokenProviders.set(language, { grammar: grammarLanguage, provider });
      }
    }
  }
  return language;
}

async function configureProviderLanguage(configuration: EditorConfiguration): Promise<string> {
  for (const provider of languageProviders)
    for (const document of provider.documents) {
      if (languageModes.some((mode) => mode.id === document.languageId)) continue;
      monaco.languages.register({
        id: document.languageId,
        extensions: document.extensions,
        filenames: document.filenames,
      });
      languageModes.push({
        id: document.languageId,
        label: provider.label,
        monacoId: document.languageId,
        grammar: "",
        extensions: document.extensions,
        filenames: document.filenames ?? [],
      });
    }
  languageModes.sort((a, b) => a.label.localeCompare(b.label));
  selectedLanguageMode = resolveLanguageMode({
    filename: configuration.filename,
    content: configuration.content,
    override: configuration.languageMode ?? null,
    providers: languageProviders,
    associations: configuration.preferences.fileAssociations,
    modes: languageModes,
    registrations: monaco.languages.getLanguages(),
  });
  // COMPAT(workspaceLanguageServices): added in v0.14.0, remove after 2027-04-29 with the old-host worker path.
  if (
    configuration.projectLanguageServices &&
    ["typescript", "javascript"].includes(selectedLanguageMode.monacoId)
  )
    disableStandaloneTypeScriptServices();
  return configureLanguage(configuration.filename, selectedLanguageMode);
}

async function configure(configuration: EditorConfiguration) {
  editorOwnsHistory = configuration.historyOwner === "editor";
  incrementalBufferChanges = configuration.incrementalBufferChanges === true;
  extendedLanguageFeatures = configuration.extendedLanguageFeatures === true;
  const providers = configuration.projectLanguageServices
    ? (configuration.languageProviders ?? LEGACY_LANGUAGE_PROVIDERS)
    : [];
  languageProviders = providers.filter(({ id }) => id !== "eslint");
  const language = await configureProviderLanguage(configuration);
  await configureTheme(configuration.theme);
  if (disposed) return;
  const { tabSize, insertSpaces, detectIndentation } = configuration.preferences;
  const indentationDefaults = { tabSize, insertSpaces, detectIndentation };
  if (!editor) {
    lineSeparator = configuration.lineSeparator;
    const host = document.getElementById("editor");
    if (!host) throw new Error("Source editor container is missing.");
    const path = configuration.filename.replace(/\\/g, "/");
    const uri = monaco.Uri.from({ scheme: "file", path: path.startsWith("/") ? path : `/${path}` });
    textModel = monaco.editor.createModel(configuration.content, language, uri);
    textModel.onDidChangeOptions(() => publishEditorStatus(configuration.filename));
    offsetsMatchSharedBuffer = readEditorContent(textModel) === configuration.content;
    editor = monaco.editor.create(host, {
      ...indentationDefaults,
      model: textModel,
      maxTokenizationLineLength: MAX_TOKENIZATION_LINE_LENGTH,
      automaticLayout: true,
      fontWeight: "400",
      lineNumbersMinChars: 3,
      lineDecorationsWidth: 12,
      renderLineHighlightOnlyWhenFocus: false,
      padding: { top: 16, bottom: 16 },
      overviewRulerBorder: false,
      scrollbar: {
        verticalScrollbarSize: 10,
        horizontalScrollbarSize: 10,
        useShadows: false,
      },
      "semanticHighlighting.enabled": false,
      fixedOverflowWidgets: true,
      ...monacoPreferences(configuration.preferences, configuration.theme, configuration.filename),
      readOnly: configuration.readOnly === true,
    });
    if (configuration.viewState) {
      try {
        editor.restoreViewState(configuration.viewState);
      } catch {
        emit({
          type: "view-state-error",
          message: "The saved editor position could not be restored.",
        });
      }
    }
    const location = pendingReveal ?? configuration.initialLocation;
    pendingReveal = null;
    if (location) reveal(location);
    editor.onDidChangeCursorSelection(scheduleViewStateSave);
    editor.onDidLayoutChange(() => {
      if (layoutHighlightFrame !== undefined) return;
      layoutHighlightFrame = requestAnimationFrame(() => {
        layoutHighlightFrame = undefined;
        if (!disposed && editor) renderHighlightedViewport(editor);
      });
    });
    editor.onDidChangeHiddenAreas(saveViewState);
    editor.onDidBlurEditorWidget(saveViewState);
    editor.onDidScrollChange(scheduleViewStateSave);
    revision = configuration.revision;
    bufferVersion = configuration.bufferVersion;
    if (pendingContent) {
      updateContent(pendingContent);
      pendingContent = null;
    }
    editor.onDidChangeModelContent((event) => {
      if (applyingUpdate || !textModel) return;
      if (!event.changes.length && !event.isEolChange) return;
      revision += 1;
      const baseVersion = bufferVersion++;
      const useOffsets =
        incrementalBufferChanges &&
        offsetsMatchSharedBuffer &&
        event.eol.length === lineSeparator.length &&
        !event.isFlush &&
        !event.isEolChange;
      if (useOffsets) {
        emit({
          type: "buffer-edits",
          edits: event.changes.map(({ rangeOffset, rangeLength, text }) => ({
            offset: rangeOffset,
            length: rangeLength,
            text: normalizeEditorLineEndings(text),
          })),
          revision,
          baseVersion,
        });
      } else {
        emit({ type: "change", content: readEditorContent(textModel), revision, baseVersion });
      }
      offsetsMatchSharedBuffer = true;
    });
    registerEditingActions(editor);
    errorLens = installErrorLens(editor);
    gitAnnotations = new GitAnnotations({
      editor,
      model: textModel,
      configuration,
      emit,
      prepareDiffSyntax: async () => {
        await configureLanguage("git-history.diff");
      },
    });
  } else {
    if (textModel) monaco.editor.setModelLanguage(textModel, language);
    editor.updateOptions({
      ...indentationDefaults,
      ...monacoPreferences(configuration.preferences, configuration.theme, configuration.filename),
      readOnly: configuration.readOnly === true,
    });
    updateContent(configuration);
  }
  applyModelPreferences(textModel, configuration.preferences);
  if (textModel) updateJsonLanguageService(textModel);
  if (textModel)
    startProjectLanguageService({
      codeEditor: editor,
      model: textModel,
      filename: configuration.filename,
      restart: restartLanguageServices,
    });
  updateESLint(eslintKey(configuration, providers), restartLanguageServices);
  restartLanguageServices = false;
  gitAnnotations?.configure(configuration);
  configureVim(editor, configuration.vimEnabled);
  publishEditorStatus(configuration.filename);
  renderHighlightedViewport(editor);
  emit({ type: "ready" });
}

function publishEditorStatus(filename: string) {
  if (!selectedLanguageMode || !textModel) return;
  const { insertSpaces, tabSize, indentSize } = textModel.getOptions();
  emit({
    type: "language-state",
    filename,
    id: selectedLanguageMode.id,
    modes: languageModes,
    indentation: { insertSpaces, tabSize, indentSize },
  });
}

function configureVim(codeEditor: monaco.editor.IStandaloneCodeEditor, enabled: boolean) {
  const status = document.getElementById("vim-status");
  if (enabled && !vim && status) {
    vim = initVimMode(codeEditor, status);
    vim.on("vim-mode-change", (event: unknown) => {
      if (
        typeof event === "object" &&
        event !== null &&
        "mode" in event &&
        typeof event.mode === "string"
      ) {
        emit({ type: "vim", mode: event.mode.toUpperCase() });
      }
    });
    emit({ type: "vim", mode: "NORMAL" });
  } else if (!enabled && vim) {
    vim.dispose();
    vim = null;
    emit({ type: "vim", mode: null });
  }
}

function renderHighlightedViewport(codeEditor: monaco.editor.ICodeEditor) {
  const model = codeEditor.getModel();
  if (!model) return;
  let end = 1;
  for (const range of codeEditor.getVisibleRanges()) end = Math.max(end, range.endLineNumber);
  end = Math.min(end, model.getLineCount());
  const maximum = MAX_TOKENIZATION_LINE_LENGTH;
  // Keep Monaco's long-line limit. The colorizer also builds HTML, so never use a giant
  // minified line merely to prime the cache for the otherwise visible short lines.
  while (end > 1 && model.getLineLength(end) > maximum) end -= 1;
  // This public API forces accurate TextMate state through the viewport, unlike idle/heuristic
  // tokenization. Discard its HTML; Monaco renders the model's now-populated token cache.
  if (model.getLineLength(end) <= maximum)
    monaco.editor.colorizeModelLine(model, end, model.getOptions().tabSize);
  codeEditor.render(true);
}

function updateJsonLanguageService(model: monaco.editor.ITextModel) {
  const local =
    selectedLanguageMode?.id === "json" && !providerForLanguage("json", languageProviders);
  if (!local) {
    jsonConnectionAttempt++;
    jsonConnectionPending = false;
    jsonConnection?.dispose();
    jsonConnection = null;
    return;
  }
  if (!jsonConnection && !jsonConnectionPending) startJsonLanguageService(model);
}

function startJsonLanguageService(model: monaco.editor.ITextModel) {
  const attempt = ++jsonConnectionAttempt;
  jsonConnectionPending = true;
  void connectJsonLanguageServer(model)
    .then((connection) => {
      if (disposed || attempt !== jsonConnectionAttempt) connection.dispose();
      else jsonConnection = connection;
      return undefined;
    })
    .catch((error: unknown) => {
      if (!disposed && attempt === jsonConnectionAttempt)
        emit({
          type: "language-error",
          message: error instanceof Error ? error.message : String(error),
        });
    })
    .finally(() => {
      if (attempt === jsonConnectionAttempt) jsonConnectionPending = false;
    });
}

function registerEditingActions(codeEditor: monaco.editor.IStandaloneCodeEditor) {
  codeEditor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyF, () => {
    // Run Monaco's Find action, which opens the widget and focuses its search input.
    codeEditor.trigger("keyboard", "actions.find", null);
  });
  codeEditor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => emit({ type: "save" }));
  for (const [id, redo] of [
    ["undo", false],
    ["redo", true],
  ] as const) {
    monaco.editor.registerCommand(id, () => changeHistory(redo));
    codeEditor.addAction({
      id: `mixer.${id}`,
      label: redo ? "Redo" : "Undo",
      keybindings: [monaco.KeyMod.CtrlCmd | (redo ? monaco.KeyMod.Shift : 0) | monaco.KeyCode.KeyZ],
      run: () => changeHistory(redo),
    });
  }
}

async function showReview(
  command: Extract<import("./messages").EditorCommand, { type: "review" }>,
) {
  const language = await configureLanguage(command.filename);
  await configureTheme(command.theme);
  if (disposed) return;
  const host = document.getElementById("editor");
  if (!host) throw new Error("Diff editor container is missing");
  diffEditor ??= monaco.editor.createDiffEditor(host, {
    automaticLayout: true,
    readOnly: true,
    originalEditable: false,
    fontFamily: command.theme.monoFont,
    fontSize: command.theme.codeFontSize,
    minimap: { enabled: false },
    renderSideBySide: true,
  });
  diffEditor.updateOptions(monacoPreferences(command.preferences, command.theme, command.filename));
  const before = monaco.editor.createModel(command.before, language);
  const after = monaco.editor.createModel(command.after, language);
  applyModelPreferences(before, command.preferences);
  applyModelPreferences(after, command.preferences);
  const previous = diffViewModel;
  const viewModel = diffEditor.createViewModel({ original: before, modified: after });
  diffViewModel = viewModel;
  diffEditor.setModel(viewModel);
  previous?.dispose();
  for (const model of diffModels) model.dispose();
  diffModels = [before, after];
  renderHighlightedViewport(diffEditor.getOriginalEditor());
  renderHighlightedViewport(diffEditor.getModifiedEditor());
  await viewModel.waitForDiff();
  if (!disposed && diffViewModel === viewModel) emit({ type: "ready" });
}

function eslintKey(configuration: EditorConfiguration, providers: readonly LanguageProvider[]) {
  if (!configuration.eslintEnabled || !selectedLanguageMode) return null;
  const eslint = providers.find(({ id }) => id === "eslint");
  const mode = languageServiceId(selectedLanguageMode.id);
  if (
    eslint?.status !== "available" ||
    !eslint.documents.some(({ languageId }) => languageId === mode)
  )
    return null;
  return JSON.stringify([eslint.revision, mode]);
}

function updateESLint(key: string | null, restart: boolean) {
  if (!restart && key === (eslintConnection?.key ?? null)) return;
  eslintConnection?.controller.abort();
  eslintConnection = null;
  const model = textModel;
  if (!model || !editor) return;
  monaco.editor.setModelMarkers(model, "eslint-status", []);
  if (!key) return;
  const controller = new AbortController();
  eslintConnection = { key, controller };
  const onError = (message: string) => {
    if (controller.signal.aborted || model.isDisposed()) return;
    monaco.editor.setModelMarkers(
      model,
      "eslint-status",
      message
        ? [
            {
              startLineNumber: 1,
              startColumn: 1,
              endLineNumber: 1,
              endColumn: 2,
              source: "ESLint",
              severity: monaco.MarkerSeverity.Warning,
              message,
            },
          ]
        : [],
    );
  };
  void connectProjectLanguageService({
    editor,
    model,
    language: "eslint",
    diagnosticsOnly: true,
    signal: controller.signal,
    restart,
    onError,
    onProgress: () => {},
    openLocation: () => {},
  }).catch((error: unknown) => onError(error instanceof Error ? error.message : String(error)));
}

let projectConnectionAttempt = 0;
function startProjectLanguageService({
  codeEditor,
  model,
  filename,
  restart = false,
}: {
  codeEditor: monaco.editor.IStandaloneCodeEditor;
  model: monaco.editor.ITextModel;
  filename: string;
  restart?: boolean;
}) {
  const mode = selectedLanguageMode?.id;
  const provider = mode
    ? providerForLanguage(languageServiceId(mode), languageProviders)
    : providerForDocument(filename, languageProviders);
  const key = JSON.stringify([mode, provider]);
  if (!restart && key === activeLanguageProvider) return;
  activeLanguageProvider = key;
  projectConnection?.dispose();
  projectConnection = null;
  const attempt = ++projectConnectionAttempt;
  if (!provider) return;
  jsonConnection?.dispose();
  jsonConnection = null;
  if (provider.status === "missing") {
    emit({
      type: "language-error",
      message: provider.message ?? `${provider.label} is not installed on the workspace host.`,
    });
    return;
  }
  void connectProjectLanguageService({
    editor: codeEditor,
    model,
    language: provider.id,
    extendedFeatures: extendedLanguageFeatures,
    restart,
    onError: (message) => emit({ type: "language-error", message }),
    onProgress: (message, cancel) => {
      cancelLanguageProgress = cancel;
      emit({ type: "language-progress", message, cancellable: !!cancel });
    },
    openLocation: (targetUri, lineStart, lineEnd) =>
      emit({ type: "open-location", uri: targetUri, lineStart, lineEnd }),
  })
    .then((connection) => {
      if (disposed || attempt !== projectConnectionAttempt) connection.dispose();
      else projectConnection = connection;
      return undefined;
    })
    .catch((error: unknown) => {
      if (disposed || attempt !== projectConnectionAttempt) return;
      emit({
        type: "language-error",
        message: error instanceof Error ? error.message : String(error),
      });
    });
}

let offsetsMatchSharedBuffer = false;
let recoveringDraft = false;

function normalizeEditorLineEndings(text: string): string {
  return text.replace(/\r\n|\r|\n/g, lineSeparator);
}

function readEditorContent(model: monaco.editor.ITextModel): string {
  if (lineSeparator === "\r\n") return model.getValue(monaco.editor.EndOfLinePreference.CRLF);
  const content = model.getValue(monaco.editor.EndOfLinePreference.LF);
  return lineSeparator === "\r" ? content.replaceAll("\n", "\r") : content;
}

function updateContent(
  update: Pick<EditorConfiguration, "content" | "revision" | "lineSeparator" | "bufferVersion">,
) {
  if (!textModel) {
    pendingContent = update;
    return;
  }
  if (recoveringDraft || update.revision < revision || update.bufferVersion < bufferVersion) return;
  bufferVersion = update.bufferVersion;
  lineSeparator = update.lineSeparator;
  offsetsMatchSharedBuffer = readEditorContent(textModel) === update.content;
  if (offsetsMatchSharedBuffer) return;
  applyingUpdate = true;
  const position = editor?.getPosition();
  const state = editor?.saveViewState();
  // A disk reload establishes a new undo baseline, as in the existing editor.
  textModel.setValue(update.content);
  offsetsMatchSharedBuffer = readEditorContent(textModel) === update.content;
  if (state) editor?.restoreViewState(state);
  else if (position) editor?.setPosition(position);
  applyingUpdate = false;
  if (editor) renderHighlightedViewport(editor);
}

async function drainConfiguration() {
  if (configuring) return;
  configuring = true;
  try {
    while (pendingConfiguration) {
      const next = pendingConfiguration;
      pendingConfiguration = null;
      await configure(next);
    }
  } catch (error) {
    emit({
      type: "error",
      message: error instanceof Error ? error.message : "Unable to load source editor.",
    });
  } finally {
    configuring = false;
  }
}

let cancelLanguageProgress: (() => void) | undefined;

function applyBufferEdits(command: Extract<EditorCommand, { type: "apply-buffer-edits" }>) {
  if (recoveringDraft || command.revision < revision || command.bufferVersion <= bufferVersion)
    return;
  const model = textModel;
  if (
    !model ||
    editorOwnsHistory ||
    !offsetsMatchSharedBuffer ||
    model.getEOL().length !== lineSeparator.length ||
    command.bufferVersion !== bufferVersion + 1
  ) {
    emit({ type: "request-buffer-snapshot" });
    return;
  }
  applyingUpdate = true;
  try {
    model.applyEdits(
      command.edits.map(({ offset, length, text }) => ({
        range: monaco.Range.fromPositions(
          model.getPositionAt(offset),
          model.getPositionAt(offset + length),
        ),
        text,
      })),
    );
    bufferVersion = command.bufferVersion;
  } finally {
    applyingUpdate = false;
  }
}

function retryLanguageServices() {
  if (!editor || !textModel) return;
  projectConnection?.dispose();
  projectConnection = null;
  startProjectLanguageService({
    codeEditor: editor,
    model: textModel,
    filename: textModel.uri.path,
    restart: true,
  });
}

function handleCommand(command: EditorCommand) {
  switch (command.type) {
    case "cancel-language-progress":
      cancelLanguageProgress?.();
      cancelLanguageProgress = undefined;
      break;
    case "focus":
      editor?.focus();
      break;
    case "git-response":
      gitAnnotations?.accept(command);
      break;
    case "retry-language-services":
      retryLanguageServices();
      break;
    case "review":
      void showReview(command);
      break;
    case "configure":
      if (command.restartLanguageServices) restartLanguageServices = true;
      pendingConfiguration = command.configuration;
      void drainConfiguration();
      break;
    case "content":
      updateContent(command);
      break;
    case "apply-buffer-edits": {
      applyBufferEdits(command);
      break;
    }
    case "acknowledge-change":
      if (command.revision === revision) bufferVersion = command.bufferVersion;
      break;
    case "recover-draft":
      recoveringDraft = true;
      if (textModel) emit({ type: "rejected-draft", content: readEditorContent(textModel) });
      break;
    case "reveal": {
      reveal(command);
      break;
    }
  }
}

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  if (event.source !== window.parent || event.origin !== window.location.origin) return;
  const parsed = editorCommandSchema.safeParse(event.data);
  if (!parsed.success) return;
  if (parsed.data.type === "open-indentation-picker") {
    if (editor) void openIndentationPicker(editor);
    return;
  }
  handleCommand(parsed.data);
});

window.addEventListener("pagehide", () => {
  saveViewState();
  disposed = true;
  if (layoutHighlightFrame !== undefined) cancelAnimationFrame(layoutHighlightFrame);
  jsonConnection?.dispose();
  projectConnection?.dispose();
  gitAnnotations?.dispose();
  eslintConnection?.controller.abort();
  errorLens?.dispose();
  vim?.dispose();
  editor?.dispose();
  textModel?.dispose();
  diffEditor?.dispose();
  diffViewModel?.dispose();
  for (const model of diffModels) model.dispose();
  for (const { provider } of tokenProviders.values()) provider.dispose();
  void highlighter.then((syntax) => syntax.dispose());
});

window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
  const reason: unknown = event.reason;
  if (isEditorCancellation(reason)) {
    event.preventDefault();
    return;
  }
  emit({
    type: "error",
    message: reason instanceof Error ? reason.message : "Source editor language service failed.",
  });
});

emit({ type: "booted" });
