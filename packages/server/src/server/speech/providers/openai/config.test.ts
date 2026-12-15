import { describe, expect, test } from "vitest";
import { PersistedConfigSchema } from "../../../persisted-config.js";
import { resolveOpenAiSpeechConfig } from "./config.js";
import type { RequestedSpeechProviders } from "../../speech-types.js";

const ALL_OPENAI: RequestedSpeechProviders = {
  dictationStt: { provider: "openai", explicit: true },
  voiceTurnDetection: { provider: "local", explicit: false },
  voiceStt: { provider: "openai", explicit: true },
  voiceTts: { provider: "openai", explicit: true },
};
function resolve(input: unknown, env: NodeJS.ProcessEnv = {}) {
  return resolveOpenAiSpeechConfig({
    persisted: PersistedConfigSchema.parse(input),
    env,
    providers: ALL_OPENAI,
  });
}

describe("resolveOpenAiSpeechConfig", () => {
  test("treats empty credentials as unset", () => {
    expect(resolve({}, { OPENAI_API_KEY: "", OPENAI_STT_API_KEY: " " })).toBeUndefined();
  });
  test("uses endpoint env before global env and ignores empty fallbacks", () => {
    const result = resolve(
      {},
      {
        OPENAI_API_KEY: " global ",
        OPENAI_BASE_URL: " https://global/v1 ",
        OPENAI_STT_API_KEY: " stt ",
        OPENAI_STT_BASE_URL: " https://stt/v1 ",
        OPENAI_TTS_API_KEY: " ",
        OPENAI_TTS_BASE_URL: "",
      },
    );
    expect(result?.dictationStt).toEqual({ apiKey: "stt", baseUrl: "https://stt/v1" });
  });
  test("the saved Dictation site wins over endpoint and global env credentials and URL", () => {
    const result = resolve(
      {
        features: {
          dictation: {
            stt: {
              provider: "openai",
              apiKey: "dictation",
              baseUrl: "https://dictation/v1",
              model: "dictation-model",
              confidenceThreshold: -1,
            },
          },
        },
      },
      {
        OPENAI_API_KEY: "global",
        OPENAI_BASE_URL: "https://global/v1",
        OPENAI_STT_API_KEY: "endpoint",
        OPENAI_STT_BASE_URL: "https://endpoint/v1",
        OPENAI_TTS_API_KEY: "endpoint",
        OPENAI_TTS_BASE_URL: "https://endpoint/v1",
      },
    );
    expect(result?.dictationStt).toEqual({
      apiKey: "dictation",
      baseUrl: "https://dictation/v1",
      model: "dictation-model",
      confidenceThreshold: -1,
    });
  });
  test("env overrides the Dictation model and threshold", () => {
    const result = resolve(
      {
        features: {
          dictation: { stt: { provider: "openai", model: "dictation", confidenceThreshold: -1 } },
        },
      },
      {
        OPENAI_API_KEY: "key",
        STT_MODEL: "override",
        TTS_MODEL: "tts-override",
        TTS_VOICE: "Nova",
        STT_CONFIDENCE_THRESHOLD: "-3",
      },
    );
    expect(result?.dictationStt).toEqual({
      apiKey: "key",
      model: "override",
      confidenceThreshold: -3,
    });
  });
  test("only configures endpoints with credentials and ignores unused TTS options", () => {
    const result = resolve(
      { features: { dictation: { stt: { provider: "openai", apiKey: "dictation" } } } },
      { TTS_VOICE: "arbitrary", TTS_MODEL: "arbitrary" },
    );
    expect(result).toEqual({ dictationStt: { apiKey: "dictation" } });
  });
});
