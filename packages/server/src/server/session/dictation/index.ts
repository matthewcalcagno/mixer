import type { SessionInboundMessage, SessionOutboundMessage } from "../../messages.js";
import type { OwnedOperation, SessionDelivery } from "../owned-subscriptions/index.js";
import { DictationStreamManager } from "../../dictation/dictation-stream-manager.js";
import type { SpeechReadinessSnapshot } from "../../speech/speech-runtime.js";

type DictationSessionOptions = Omit<
  ConstructorParameters<typeof DictationStreamManager>[0],
  "emit" | "onIdle" | "stt"
> & {
  stt?: ConstructorParameters<typeof DictationStreamManager>[0]["stt"];
  getSpeechReadiness?: () => SpeechReadinessSnapshot;
};

type DictationMessage = Extract<
  SessionInboundMessage,
  {
    type:
      | "dictation_stream_start"
      | "dictation_stream_chunk"
      | "dictation_stream_finish"
      | "dictation_stream_cancel";
  }
>;

interface ActiveDictationSource {
  dictation: DictationStreamManager;
  owner: OwnedOperation;
  pending: Set<Promise<void>>;
  closing: boolean;
}

/** Dictation streams belong to their requesting socket. */
export class DictationSessions {
  private readonly sources = new Map<object, ActiveDictationSource>();

  constructor(
    private readonly options: DictationSessionOptions,
    private readonly delivery: SessionDelivery,
    private readonly demandChanged: () => void,
  ) {}

  get hasDemand(): boolean {
    return [...this.sources.values()].some((source) => !source.closing);
  }

  handleMessage(message: DictationMessage): Promise<void> {
    const source = this.delivery.currentSource;
    if (!source) throw new Error("Dictation request has no source");
    const existing = this.sources.get(source);
    if (existing?.closing) return existing.owner.release().then(() => this.handleMessage(message));
    const active = existing ?? this.startSource(source);
    const pending = Promise.resolve().then(() => {
      return active.closing ? undefined : this.dispatch(active, message);
    });
    active.pending.add(pending);
    const finished = () => {
      active.pending.delete(pending);
      this.releaseIdle(active);
      return undefined;
    };
    void pending.then(finished, finished);
    return pending;
  }

  private startSource(source: object): ActiveDictationSource {
    const owner = this.delivery.operation(isDictationOutput, async () => {
      active.closing = true;
      this.demandChanged();
      try {
        active.dictation.cleanupAll();
      } finally {
        await Promise.allSettled(active.pending);
        if (this.sources.get(source) === active) this.sources.delete(source);
      }
    });
    const active: ActiveDictationSource = {
      owner,
      pending: new Set(),
      closing: false,
      dictation: new DictationStreamManager({
        ...this.options,
        stt: this.options.stt ?? null,
        emit: (message) => owner.emit(message),
        onIdle: () => this.releaseIdle(active),
      }),
    };
    this.sources.set(source, active);
    this.demandChanged();
    return active;
  }

  private releaseIdle(source: ActiveDictationSource): void {
    if (source.closing || source.pending.size > 0 || source.dictation.hasDemand) return;
    void source.owner
      .release()
      .catch((error) =>
        this.options.logger.error({ err: error }, "Failed to release dictation source"),
      );
  }

  private async dispatch(
    { dictation, owner }: ActiveDictationSource,
    message: DictationMessage,
  ): Promise<void> {
    switch (message.type) {
      case "dictation_stream_start": {
        const readiness = this.options.getSpeechReadiness?.();
        const state =
          readiness &&
          (!readiness.dictation.enabled || readiness.voiceFeature.available
            ? readiness.dictation
            : readiness.voiceFeature);
        if (state && !state.available) {
          owner.emit({
            type: "dictation_stream_error",
            payload: {
              dictationId: message.dictationId,
              error: state.message,
              retryable: state.retryable,
              reasonCode: state.reasonCode,
              missingModelIds: [...state.missingModelIds],
            },
          });
          return;
        }
        return dictation.handleStart(message.dictationId, message.format);
      }
      case "dictation_stream_chunk":
        return dictation.handleChunk({
          dictationId: message.dictationId,
          seq: message.seq,
          audioBase64: message.audio,
          format: message.format,
        });
      case "dictation_stream_finish":
        return dictation.handleFinish(message.dictationId, message.finalSeq);
      case "dictation_stream_cancel":
        return dictation.handleCancel(message.dictationId);
    }
  }
}

function isDictationOutput(message: SessionOutboundMessage): boolean {
  switch (message.type) {
    case "dictation_stream_ack":
    case "dictation_stream_partial":
    case "dictation_stream_final":
    case "dictation_stream_error":
    case "dictation_stream_finish_accepted":
    case "activity_log":
      return true;
    default:
      return false;
  }
}
