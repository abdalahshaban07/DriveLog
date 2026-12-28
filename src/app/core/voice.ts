import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/** android/app/src/main/java/.../VoicePlugin.java. Import it lazily: Android only. */
export interface VoicePlugin {
  /** False on a phone without any speech service. */
  available(): Promise<{ available: boolean }>;
  /** Asks for the microphone the first time, then listens to one sentence. */
  start(options: { language: string }): Promise<void>;
  stop(): Promise<void>;
  cancel(): Promise<void>;
  addListener(
    event: 'heard',
    listener: (data: { text: string; last: boolean }) => void,
  ): Promise<PluginListenerHandle>;
  /** Always the last event of a start(). `error` has the name a browser gives the same problem. */
  addListener(
    event: 'ended',
    listener: (data: { error?: string }) => void,
  ): Promise<PluginListenerHandle>;
}

export const Voice = registerPlugin<VoicePlugin>('Voice');
