---
title: 语音
description: 为 Mixer 的听写功能配置本地或 OpenAI 语音转文字。
nav: 语音
---

# 语音 {#voice}

听写会把你说的话转成 Composer 中的文字。点击麦克风按钮开始录音。发送前可以检查转写内容。

## 本地听写 {#local-dictation}

听写默认开启。在 **设置 → 语音** 中可以更换 Provider 或关闭听写。如果所选本地模型尚未安装，Mixer 会下载它。你也可以在同一页面下载或删除本地语音转文字模型。

默认模型 `parakeet-tdt-0.6b-v2-int8` 支持英语。使用其他语言时，请选择多语言模型，例如 `parakeet-tdt-0.6b-v3-int8` 或 `whisper-base`。本地模型会自动识别语言。设置 `language` 不会增加模型支持的语言。

Mixer 默认将模型保存在 `$MIXER_HOME/models/local-speech`。要使用其他目录，请设置 `providers.local.modelsDir` 或 `MIXER_LOCAL_MODELS_DIR`。

## OpenAI 听写 {#openai-dictation}

在 **设置 → 语音 → 语音转文字** 中选择 **OpenAI**，然后输入 API 密钥。也可以在 `config.json` 中配置：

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

Mixer 会将音频发送到 Provider 的转写端点。要使用兼容 OpenAI 的服务器，请设置 `features.dictation.stt.baseUrl`。设置中保存的 `apiKey` 或 `baseUrl` 优先于环境变量。未保存时，Mixer 先读取 `OPENAI_STT_API_KEY` 和 `OPENAI_STT_BASE_URL`，再读取 `OPENAI_API_KEY` 和 `OPENAI_BASE_URL`。

## 环境变量覆盖项 {#environment-overrides}

| 变量                              | 设置                  |
| --------------------------------- | --------------------- |
| `MIXER_DICTATION_ENABLED`         | 开启或关闭听写        |
| `MIXER_DICTATION_STT_PROVIDER`    | `local` 或 `openai`   |
| `MIXER_DICTATION_LOCAL_STT_MODEL` | 本地模型 ID           |
| `MIXER_DICTATION_LANGUAGE`        | 传给 Provider 的语言  |
| `STT_MODEL`                       | OpenAI 模型 ID        |
| `STT_CONFIDENCE_THRESHOLD`        | OpenAI 转写置信度阈值 |
