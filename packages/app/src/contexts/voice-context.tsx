import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createAudioEngine, type AudioEngine } from "@/audio";

const VoiceAudioEngineContext = createContext<AudioEngine | null>(null);

export function useVoiceAudioEngineOptional(): AudioEngine | null {
  return useContext(VoiceAudioEngineContext);
}

export function VoiceProvider({ children }: { children: ReactNode }) {
  const [engine] = useState(() =>
    createAudioEngine({ onCaptureData: () => {}, onVolumeLevel: () => {} }),
  );
  useEffect(() => {
    return () => {
      void engine.destroy().catch((error) => {
        console.error("[Audio] Failed to destroy audio engine", error);
      });
    };
  }, [engine]);

  return (
    <VoiceAudioEngineContext.Provider value={engine}>{children}</VoiceAudioEngineContext.Provider>
  );
}
