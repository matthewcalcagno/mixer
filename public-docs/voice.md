---
title: Voice
description: Configure local or OpenAI speech-to-text for Dictation in Mixer.
nav: Voice
order: 41
category: Configuration
---

# Voice

Dictation puts what you say into the message composer. Use the microphone button to start recording. You can review the transcript before sending it.

## Local dictation

Dictation is on by default. Change its provider or turn it off in **Settings > Voice**. Mixer downloads the selected local model if it is missing. The same settings page lists local speech-to-text models and lets you download or delete them.

The default model, `parakeet-tdt-0.6b-v2-int8`, supports English. For other languages, choose a multilingual model, such as `parakeet-tdt-0.6b-v3-int8` or `whisper-base`. Local models detect the language. Setting `language` does not add languages to a model.

By default, Mixer stores models in `$MIXER_HOME/models/local-speech`. Set `providers.local.modelsDir` or `MIXER_LOCAL_MODELS_DIR` to use another directory.

## OpenAI dictation

In **Settings > Voice > Speech-to-text**, choose **OpenAI** and enter an API key. You can also configure it in `config.json`:

```json
{
  "version": 1,
  "features": {
    "dictation": {
      "stt": { "provider": "openai", "model": "gpt-4o-mini-transcribe", "language": "en" }
    }
  }
}
```

Mixer sends audio to the provider's transcription endpoint. To use an OpenAI-compatible server, set `features.dictation.stt.baseUrl`. An `apiKey` or `baseUrl` saved in the settings takes precedence over environment variables. Without a saved value, Mixer checks `OPENAI_STT_API_KEY` and `OPENAI_STT_BASE_URL`, then falls back to `OPENAI_API_KEY` and `OPENAI_BASE_URL`.

## Environment overrides

| Variable                          | Setting                                   |
| --------------------------------- | ----------------------------------------- |
| `MIXER_DICTATION_ENABLED`         | Turn Dictation on or off                  |
| `MIXER_DICTATION_STT_PROVIDER`    | `local` or `openai`                       |
| `MIXER_DICTATION_LOCAL_STT_MODEL` | Local model ID                            |
| `MIXER_DICTATION_LANGUAGE`        | Language passed to the provider           |
| `STT_MODEL`                       | OpenAI model ID                           |
| `STT_CONFIDENCE_THRESHOLD`        | OpenAI transcription confidence threshold |
