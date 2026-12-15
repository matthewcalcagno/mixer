import type { SpeechSettings, SpeechSettingsPatch } from "@mixer/protocol/speech/rpc-schemas";

import {
  PersistedConfigSchema,
  SpeechSttConfigSchema,
  type PersistedConfig,
} from "../persisted-config.js";
import { resolveRequestedSpeechProviders, resolveSpeechConfig } from "./speech-config-resolver.js";
import type { SpeechService } from "./speech-runtime.js";
import { LocalSttModelIdSchema } from "./providers/local/models.js";

interface SpeechRead {
  features: SpeechSettings;
  envOverrides: Record<string, string>;
}

// Owns the per-site wire boundary: credential redaction, env provenance and patch
// semantics. The store never assembles or merges provider objects itself.
export interface SpeechSettingsOwner {
  read(persisted: PersistedConfig): SpeechRead;
  apply(persisted: PersistedConfig): void;
}

export function createSpeechSettingsOwner(params: {
  mixerHome: string;
  env: NodeJS.ProcessEnv;
  speechService: Pick<SpeechService, "reconfigure">;
}): SpeechSettingsOwner {
  const { mixerHome, env, speechService } = params;
  return {
    read: (persisted) => readSpeechSettings(persisted, env),
    apply: (persisted) => {
      const resolved = resolveSpeechConfig({ mixerHome, env, persisted });
      speechService.reconfigure({ openaiConfig: resolved.openai, speechConfig: resolved.speech });
    },
  };
}

export function readSpeechSettings(persisted: PersistedConfig, env: NodeJS.ProcessEnv): SpeechRead {
  const dictation = persisted.features?.dictation;
  const providers = resolveRequestedSpeechProviders({ persisted, env });
  const envOverrides: Record<string, string> = {};
  const recordOverride = (path: string, names: string[], fallback?: unknown) => {
    if (fallback !== undefined) return;
    const name = names.find((candidate) => env[candidate]?.trim());
    if (name) envOverrides[path] = name;
  };
  recordOverride("features.dictation.enabled", ["MIXER_DICTATION_ENABLED"]);
  function readSite(
    site: Record<string, unknown> | undefined,
    provider: string,
    path: string,
    providerEnv: string,
    localModelEnv: string,
  ) {
    recordOverride(`${path}.provider`, [providerEnv]);
    const configured = site?.provider === provider ? site : undefined;
    const { apiKey, ...fields } = configured ?? {};
    recordOverride(`${path}.model`, [provider === "openai" ? "STT_MODEL" : localModelEnv]);
    recordOverride(`${path}.language`, ["MIXER_DICTATION_LANGUAGE"]);
    if (provider === "openai") {
      for (const [field, suffix] of [
        ["apiKey", "API_KEY"],
        ["baseUrl", "BASE_URL"],
      ] as const) {
        recordOverride(
          `${path}.${field}`,
          [`OPENAI_STT_${suffix}`, `OPENAI_${suffix}`],
          configured?.[field],
        );
      }
      recordOverride(`${path}.confidenceThreshold`, ["STT_CONFIDENCE_THRESHOLD"]);
    }
    return {
      ...fields,
      provider,
      ...(provider === "openai"
        ? { hasApiKey: typeof apiKey === "string" && apiKey.trim().length > 0 }
        : {}),
    };
  }

  return {
    features: {
      dictation: {
        enabled: providers.dictationStt.enabled !== false,
        stt: readSite(
          dictation?.stt,
          providers.dictationStt.provider,
          "features.dictation.stt",
          "MIXER_DICTATION_STT_PROVIDER",
          "MIXER_DICTATION_LOCAL_STT_MODEL",
        ),
      },
      // COMPAT(removed-voice-mode): older clients require these settings fields.
      voiceMode: { enabled: false, stt: { provider: "local" }, tts: { provider: "local" } },
    },
    envOverrides,
  };
}

function mergeFields(current: Record<string, unknown> | undefined, patch: Record<string, unknown>) {
  const next = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value === null || (typeof value === "string" && !value.trim())) delete next[key];
    else next[key] = typeof value === "string" ? value.trim() : value;
  }
  return next;
}

function mergeSite(current: Record<string, unknown> | undefined, patch: Record<string, unknown>) {
  const providerChanged =
    patch.provider !== undefined && patch.provider !== (current?.provider ?? "local");
  const next = mergeFields(providerChanged ? undefined : current, patch);
  next.provider ??= "local";
  const site = SpeechSttConfigSchema.parse(next);
  if (site.provider === "local" && site.model !== undefined) {
    if (!LocalSttModelIdSchema.safeParse(site.model).success) {
      throw new Error(`Unknown local speech-to-text model: ${site.model}`);
    }
  }
  return site;
}

export function mergeSpeechSettingsPatch(
  persisted: PersistedConfig,
  patch: SpeechSettingsPatch,
): PersistedConfig {
  const features = { ...persisted.features };
  if (patch.dictation) {
    const { stt, ...rest } = patch.dictation;
    const next = mergeFields(features.dictation, rest);
    if (stt) next.stt = mergeSite(features.dictation?.stt, stt);
    features.dictation = PersistedConfigSchema.shape.features.unwrap().shape.dictation.parse(next);
  }
  return { ...persisted, features };
}
