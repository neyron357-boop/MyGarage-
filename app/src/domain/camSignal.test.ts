import { describe, expect, it } from 'vitest';
import { newPress } from './camSignal';

const line = (id: string, time: number, event = 'message') => JSON.stringify({ id, time, event, topic: 'mgcam-test', message: 'triggered' });

describe('v1.121: the Lock Screen button’s press, off the relay’s answer', () => {
  it('takes the newest message', () => {
    expect(newPress(line('a', 10))).toBe('a');
    expect(newPress([line('a', 10), line('b', 12)].join('\n') + '\n')).toBe('b');
    expect(newPress([line('b', 12), line('a', 10)].join('\n'))).toBe('b');
    // two in one second: the later line
    expect(newPress([line('a', 10), line('b', 10)].join('\n'))).toBe('b');
  });
  it('answers a press once', () => {
    expect(newPress(line('a', 10), 'a')).toBeUndefined();
    expect(newPress([line('a', 10), line('b', 12)].join('\n'), 'b')).toBeUndefined();
    expect(newPress([line('a', 10), line('b', 12)].join('\n'), 'a')).toBe('b');
  });
  it('is quiet about everything else', () => {
    expect(newPress('')).toBeUndefined();
    expect(newPress('\n\n')).toBeUndefined();
    expect(newPress(line('o', 1, 'open') + '\n' + line('k', 2, 'keepalive'))).toBeUndefined();
    expect(newPress('<html>502 Bad Gateway</html>')).toBeUndefined();
    expect(newPress('null\n{"event":"message"}\n{"event":"message","id":7}')).toBeUndefined();
  });
});
