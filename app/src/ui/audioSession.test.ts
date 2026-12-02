import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * v1.26.2 («голосовая запись и обработка не работает»): v1.19.7 set the page's audio session to «ambient» at the first touch,
 * and on the iPhone WebKit puts that override before the microphone's PlayAndRecord — every recording was silence. The
 * interface's sounds never set it again; the microphone frees a type set by anything else before it records.
 */

class FakeContext {
  state = 'suspended';
  resume() {
    return Promise.resolve();
  }
}

function stubPhone(type = 'auto') {
  const session = { type };
  const handlers = new Map<string, () => void>();
  vi.stubGlobal('window', {
    AudioContext: FakeContext,
    addEventListener: (e: string, f: () => void) => handlers.set(e, f),
    removeEventListener: (e: string) => handlers.delete(e),
  });
  vi.stubGlobal('navigator', { audioSession: session });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
  return { session, handlers };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('the audio session and the microphone', () => {
  it('the interface sounds leave the page audio session as it is', async () => {
    const { session, handlers } = stubPhone();
    const sound = await import('./sound');
    sound.armSound();
    handlers.get('pointerdown')?.();
    sound.uiSound('tap');
    sound.setUiSoundEnabled(true);
    expect(session.type).toBe('auto');
  });

  it('the microphone frees a type that blocks recording', async () => {
    const { session } = stubPhone('ambient');
    const { letMicIn } = await import('./recorder');
    letMicIn();
    expect(session.type).toBe('auto');
  });

  it('a type that records is left as it is', async () => {
    const { session } = stubPhone('play-and-record');
    const { letMicIn } = await import('./recorder');
    letMicIn();
    expect(session.type).toBe('play-and-record');
  });
});
