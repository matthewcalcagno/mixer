import type {
  LocalSpeechModel,
  SpeechSettings,
  SpeechSettingsPatch,
} from "@mixer/protocol/speech/rpc-schemas";

// What the Voice page needs to know about speech providers and models, kept free of React
// so the option lists and model states are testable on their own.

export type SpeechProvider = "local" | "openai";

export const SPEECH_PROVIDERS: readonly SpeechProvider[] = ["local", "openai"];

export type SpeechSiteId = "dictation.stt";

/** The config path the daemon names in `envOverrides` for a field of a site. */
export function speechSiteFieldPath(siteId: SpeechSiteId, field: string): string {
  return `features.${siteId}.${field}`;
}

/** One site's settings as the daemon reports them, narrowed to what the app can edit. */
export type SpeechSite =
  | { provider: "local"; model?: string; language?: string }
  | {
      provider: "openai";
      hasApiKey: boolean;
      baseUrl?: string;
      model?: string;
      language?: string;
    }
  | { provider: "unknown"; id: string };

type SpeechSiteSettings = SpeechSettings["dictation"]["stt"];

export function getDictationSpeechSite(settings: SpeechSiteSettings): SpeechSite {
  const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);
  if (settings.provider === "local")
    return { provider: "local", model: text(settings.model), language: text(settings.language) };
  if (settings.provider === "openai") {
    return {
      provider: "openai",
      hasApiKey: settings.hasApiKey === true,
      baseUrl: text(settings.baseUrl),
      model: text(settings.model),
      language: text(settings.language),
    };
  }
  return { provider: "unknown", id: settings.provider };
}

export type SpeechSitePatch = NonNullable<NonNullable<SpeechSettingsPatch["dictation"]>["stt"]>;

// OpenAI accepts free-form ids so self-hosted servers can use their own; these are the
// ones the page offers. A saved id outside the list is still shown as an option.
const OPENAI_MODELS = ["whisper-1", "gpt-4o-transcribe", "gpt-4o-mini-transcribe"];

export interface SpeechModelOption {
  value: string;
  label: string;
}

export function resolveOpenAiModel(model: string | undefined): string {
  return model ?? "whisper-1";
}

export function resolveLocalModel(input: {
  model: string | undefined;
  localModels: readonly LocalSpeechModel[];
}): LocalSpeechModel | undefined {
  const kindModels = input.localModels.filter((model) => model.kind === "stt");
  if (input.model) return kindModels.find((model) => model.id === input.model);
  return kindModels.find((model) => model.isDefault);
}

export function buildOpenAiModelOptions(selected: string): SpeechModelOption[] {
  return withSelected(
    OPENAI_MODELS.map((id) => ({ value: id, label: id })),
    selected,
  );
}

function withSelected(options: SpeechModelOption[], selected: string): SpeechModelOption[] {
  if (!selected || options.some((option) => option.value === selected)) return options;
  return [...options, { value: selected, label: selected }];
}

// What a page row says about a site before it is opened.
export type SpeechSiteSummary =
  | { kind: "local"; model: string | null }
  | { kind: "openai"; model: string; missingKey: boolean }
  | { kind: "unknown"; provider: string };

export function summarizeSpeechSite(input: {
  siteId: SpeechSiteId;
  site: SpeechSite;
  envOverrides: Record<string, string>;
  localModels: readonly LocalSpeechModel[];
}): SpeechSiteSummary {
  const { site, siteId } = input;
  switch (site.provider) {
    case "local": {
      const model = resolveLocalModel({ model: site.model, localModels: input.localModels });
      return { kind: "local", model: model?.label ?? site.model ?? null };
    }
    case "openai":
      return {
        kind: "openai",
        model: resolveOpenAiModel(site.model),
        missingKey: !site.hasApiKey && !input.envOverrides[speechSiteFieldPath(siteId, "apiKey")],
      };
    case "unknown":
      return { kind: "unknown", provider: site.id };
  }
}

export type LocalModelState =
  | { kind: "installed" }
  | { kind: "not_installed" }
  | { kind: "downloading"; percent: number | null }
  | { kind: "extracting" }
  | { kind: "failed"; error: string };

export function getLocalModelState(model: LocalSpeechModel): LocalModelState {
  switch (model.status) {
    case "installed":
      return { kind: "installed" };
    case "downloading": {
      const total = model.totalBytes ?? 0;
      const received = model.receivedBytes ?? 0;
      return {
        kind: "downloading",
        percent: total > 0 ? Math.min(100, Math.floor((received / total) * 100)) : null,
      };
    }
    case "extracting":
      return { kind: "extracting" };
    case "failed":
      return { kind: "failed", error: model.error ?? "" };
    default:
      return { kind: "not_installed" };
  }
}

export function isLocalModelBusy(model: LocalSpeechModel): boolean {
  return model.status === "downloading" || model.status === "extracting";
}

export function formatModelSize(bytes: number): string {
  const megabytes = bytes / 1_000_000;
  if (megabytes >= 1000) return `${(megabytes / 1000).toFixed(1)} GB`;
  return `${Math.round(megabytes)} MB`;
}

// Multilingual models list close to a hundred languages; past this many the tooltip names
// the first ones and counts the rest.
const MAX_LISTED_LANGUAGES = 10;

export function formatLanguages(input: {
  languages: readonly string[];
  locale: string;
  formatMore: (languages: string, count: number) => string;
}): string {
  const names = languageNames(input.locale);
  const listed = input.languages
    .slice(0, MAX_LISTED_LANGUAGES)
    .map((code) => names?.of(code) ?? code.toUpperCase())
    .join(", ");
  const hidden = input.languages.length - MAX_LISTED_LANGUAGES;
  return hidden > 0 ? input.formatMore(listed, hidden) : listed;
}

// Hermes ships without Intl.DisplayNames; the language code is the fallback label there.
function languageNames(locale: string): Intl.DisplayNames | null {
  if (typeof Intl.DisplayNames !== "function") return null;
  return new Intl.DisplayNames([locale], { type: "language" });
}
