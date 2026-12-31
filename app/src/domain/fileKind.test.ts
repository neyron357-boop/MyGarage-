import { describe, expect, it } from 'vitest';
import { isPictureType, looksPdf, safeType, UNKNOWN_TYPE } from './fileKind';

/* v1.143.5 (the audit Б-05): a file from a chat never keeps a type that runs in the browser. */

const bytes = (s: string) => new TextEncoder().encode(s);

describe('the type of a file from outside', () => {
  it('nothing that runs in a browser is kept', () => {
    for (const m of ['text/html', 'TEXT/HTML; charset=utf-8', 'application/xhtml+xml', 'image/svg+xml', 'text/xml', 'application/xml', 'text/javascript', 'application/vnd.wap.xhtml+xml', 'multipart/related', '', undefined]) expect(safeType(m)).toBe(UNKNOWN_TYPE);
  });
  it('pictures, films, sounds and documents stay what they are', () => {
    expect(safeType('image/jpeg')).toBe('image/jpeg');
    expect(safeType('application/pdf; name=x')).toBe('application/pdf');
    expect(safeType('audio/ogg; codecs=opus')).toBe('audio/ogg; codecs=opus');
    expect(safeType('image/png; x, text/html')).toBe('image/png');
    expect(safeType('audio/x; a=b, text/html')).toBe('audio/x');
    expect(safeType('audio/ogg; codecs=opus, text/html')).toBe('audio/ogg');
    expect(safeType('video/quicktime')).toBe('video/quicktime');
    expect(safeType('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
  it('an SVG is not a picture to open by its address', () => {
    expect(isPictureType('image/png')).toBe(true);
    expect(isPictureType('image/svg+xml')).toBe(false);
    expect(isPictureType('text/html')).toBe(false);
    expect(isPictureType('image/png, text/html')).toBe(false);
    expect(isPictureType('image/png' + ' '.repeat(91))).toBe(false);
  });
  it('a PDF is told by its bytes', () => {
    expect(looksPdf(bytes('%PDF-1.7\n…'))).toBe(true);
    expect(looksPdf(bytes('\n\n%PDF-1.4'))).toBe(true);
    expect(looksPdf(bytes('<html><script>1</script></html>'))).toBe(false);
    expect(looksPdf(bytes(''))).toBe(false);
    expect(looksPdf(bytes('x'.repeat(3000) + '%PDF-'))).toBe(false);
  });
});
