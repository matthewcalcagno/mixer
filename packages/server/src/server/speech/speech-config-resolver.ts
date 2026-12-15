import { z } from "zod";

import type { PersistedConfig } from "../persisted-config.js";
import type { MixerOpenAIConfig, MixerSpeechConfig } from "../bootstrap.js";
import { resolveLocalSpeechConfig } from "./providers/local/config.js";
import { resolveOpenAiSpeechConfig } from "./providers/openai/config.js";
import { SpeechProviderIdSchema, type RequestedSpeechProviders } from "./speech-types.js";

const OptionalSpeechProviderSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(SpeechProviderIdSchema)
  .optional();

const OptionalBooleanFlagSchema = z
  .union([z.boolean(), z.string().trim().toLowerCase()])
  .optional()
  .transform((value) => {
    if (typeof value === "boolean") {
      return value;
    }
    if (value === undefined) {
      return undefined;
    }
    if (["1", "true", "yes", "y", "on"].includes(value)) {
      return true;
    }
    if (["0", "false", "no", "n", "off"].includes(value)) {
      return false;
    }
    return undefined;
  });

export const DICTATION_ENABLED_BY_DEFAULT = true;

export function resolveRequestedSpeechProviders({
  env,
  persisted,
}: {
  env: NodeJS.ProcessEnv;
  persisted: PersistedConfig;
}): RequestedSpeechProviders {
  const dictation = persisted.features?.dictation;
  const provider = env.MIXER_DICTATION_STT_PROVIDER ?? dictation?.stt?.provider;
  const enabled = OptionalBooleanFlagSchema.parse(
    env.MIXER_DICTATION_ENABLED ?? dictation?.enabled,
  );
  const disabled = { provider: "local", explicit: false, enabled: false } as const;
  return {
    dictationStt: {
      provider: OptionalSpeechProviderSchema.parse(provider) ?? "local",
      explicit: provider !== undefined,
      enabled: enabled ?? DICTATION_ENABLED_BY_DEFAULT,
    },
    voiceTurnDetection: disabled,
    voiceStt: disabled,
    voiceTts: disabled,
  };
}

export function resolveSpeechConfig(params: {
  mixerHome: string;
  env: NodeJS.ProcessEnv;
  persisted: PersistedConfig;
}): {
  openai: MixerOpenAIConfig | undefined;
  speech: MixerSpeechConfig;
} {
  const providers = resolveRequestedSpeechProviders({
    env: params.env,
    persisted: params.persisted,
  });

  const local = resolveLocalSpeechConfig({
    mixerHome: params.mixerHome,
    env: params.env,
    persisted: params.persisted,
    providers,
  });

  const openai = resolveOpenAiSpeechConfig({
    env: params.env,
    persisted: params.persisted,
    providers,
  });

  return {
    openai,
    speech: {
      providers,
      localModelsDir: local.modelsDir,
      sttLanguages: local.sttLanguages,
      ...(local.local ? { local: local.local } : {}),
    },
  };
}
