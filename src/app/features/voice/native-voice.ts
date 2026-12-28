import type { VoicePlugin } from '../../core/voice';
import type { VoiceRecognition } from './voice-log-state';

const loadVoice = async (): Promise<VoicePlugin> => {
  const { Voice } = await import('../../core/voice');
  // Not returned bare: a plugin answers to any name, `then` included, and would never resolve.
  return {
    available: () => Voice.available(),
    start: (o) => Voice.start(o),
    stop: () => Voice.stop(),
    cancel: () => Voice.cancel(),
    addListener: Voice.addListener.bind(Voice) as VoicePlugin['addListener'],
  };
};

export function phoneCanListen(load = loadVoice): Promise<boolean> {
  return load()
    .then((voice) => voice.available())
    .then(({ available }) => available)
    .catch(() => false);
}

/** The phone's speech recognition behind the browser's interface. One object, one sentence. */
export class NativeVoice implements VoiceRecognition {
  lang = 'ar-EG';
  continuous = false;
  interimResults = true;
  onresult: VoiceRecognition['onresult'] = null;
  onerror: VoiceRecognition['onerror'] = null;
  onend: VoiceRecognition['onend'] = null;

  private readonly voice: Promise<VoicePlugin>;
  private listeners: { remove(): Promise<void> }[] = [];
  private over = false;

  constructor(load = loadVoice) {
    this.voice = load();
  }

  start(): void {
    this.listen().catch((e: unknown) => {
      console.error('voice did not start', e);
      this.finish('failed');
    });
  }

  stop(): void {
    void this.voice.then((voice) => voice.stop()).catch(() => this.finish('failed'));
  }

  abort(): void {
    if (this.over) {
      return;
    }
    this.close();
    void this.voice.then((voice) => voice.cancel()).catch(() => undefined);
  }

  private async listen(): Promise<void> {
    const voice = await this.voice;
    this.listeners.push(
      await voice.addListener('heard', ({ text, last }) => {
        if (!this.over) {
          this.onresult?.({ resultIndex: 0, results: [{ isFinal: last, 0: { transcript: text } }] });
        }
      }),
      await voice.addListener('ended', ({ error }) => this.finish(error)),
    );
    if (this.over) {
      this.close();
      return;
    }
    await voice.start({ language: this.lang });
  }

  private finish(error?: string): void {
    if (this.over) {
      return;
    }
    this.close();
    if (error) {
      this.onerror?.({ error });
    }
    this.onend?.();
  }

  private close(): void {
    this.over = true;
    for (const listener of this.listeners.splice(0)) {
      void listener.remove();
    }
  }
}
