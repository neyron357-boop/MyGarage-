import { describe, expect, it } from 'vitest';
import { isDbLost } from './dbLost';

describe('the database lost under the page (запись 08/12)', () => {
  it('knows WebKit’s lost connection, by name, by words and inside Dexie’s error', () => {
    const webkit = Object.assign(new Error('Connection to Indexed Database server lost. Refresh the page to try again'), { name: 'UnknownError' });
    expect(isDbLost(webkit)).toBe(true);
    expect(isDbLost({ name: 'DatabaseClosedError', message: 'Database has been closed' })).toBe(true);
    expect(isDbLost({ name: 'Error', message: 'x', inner: webkit })).toBe(true);
  });
  it('leaves the app’s own errors alone', () => {
    expect(isDbLost(new TypeError('a is undefined'))).toBe(false);
    expect(isDbLost({ name: 'AppError', message: 'err.groupsTold' })).toBe(false);
    expect(isDbLost(undefined)).toBe(false);
    expect(isDbLost(Object.assign(new Error('Importing a module script failed.'), { name: 'TypeError' }))).toBe(false);
  });
});
