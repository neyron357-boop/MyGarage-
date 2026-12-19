import { describe, expect, it } from 'vitest';
import { aiPlateReads, pickPlateRead, type AiPlateRead, type PhonePlate } from './platePick';

// Invented plates (v1.99): the cases the garage's photos showed, none of them a customer's.
const read = (code: string, number: string, more: Partial<AiPlateRead> = {}): AiPlateRead => ({ emirate: 'DXB', code, number, unsure: [], confidence: 0.95, ...more });
const phone = (code: string, number: string, sure = true, codeSure = true): PhonePlate => ({ code, number, sure, codeSure });

describe('pickPlateRead (v1.99)', () => {
  it('the two models agreeing — sure, the phone wrong or right', () => {
    expect(pickPlateRead(phone('Z', '13846'), [read('Z', '73846'), read('Z', '73846')])).toEqual({ emirate: 'DXB', code: 'Z', number: '73846', sure: true, codeSure: true, by: 'ai' });
    expect(pickPlateRead(phone('K', '61537'), [read('K', '61537'), read('K', '61537')])?.by).toBe('both');
    // the phone «sure» of a code read off the plate's word (the D of DUBAI) does not move them
    expect(pickPlateRead(phone('D', '35729'), [read('J', '35729'), read('J', '35729')])).toMatchObject({ code: 'J', sure: true, codeSure: true });
  });

  it('a code no model could read — the number sure, the code to be checked', () => {
    expect(pickPlateRead(undefined, [read('', '40362', { emirate: 'AUH' }), read('', '40362', { emirate: 'AUH' })])).toEqual({ emirate: 'AUH', code: '', number: '40362', sure: true, codeSure: false, by: 'ai' });
    // one model read it: its code, to be checked — unless the phone read the same
    expect(pickPlateRead(undefined, [read('Y', '28154'), read('', '28154')])).toMatchObject({ code: 'Y', sure: true, codeSure: false });
    expect(pickPlateRead(phone('Y', '28154', true, false), [read('', '28154'), read('Y', '28154')])).toMatchObject({ code: 'Y', codeSure: true, by: 'both' });
    // the codes differ: the one the phone read too
    expect(pickPlateRead(phone('Q', '90417'), [read('G', '90417'), read('Q', '90417')])).toMatchObject({ code: 'Q', codeSure: true, by: 'both' });
    expect(pickPlateRead(phone('W', '90417'), [read('G', '90417', { confidence: 0.6 }), read('Q', '90417', { confidence: 0.9 })])).toMatchObject({ code: 'Q', codeSure: false });
  });

  it('the models differing on the number — the phone tells them apart, else to be checked', () => {
    expect(pickPlateRead(phone('', '61850', false, false), [read('14', '61820', { emirate: 'AUH' }), read('14', '61850', { emirate: 'AUH' })])).toMatchObject({ number: '61850', sure: true, by: 'both' });
    expect(pickPlateRead(phone('E', '1'), [read('14', '61820', { unsure: [5] }), read('14', '61850')])).toMatchObject({ number: '61850', sure: false, codeSure: false, by: 'ai' });
  });

  it('one model (v1.99.1: the button asks one) — sure with the phone beside it, or alone when it doubts nothing and is sure', () => {
    expect(pickPlateRead(phone('T', '83605'), [read('T', '83605')])).toMatchObject({ sure: true, codeSure: true, by: 'both' });
    // the phone took another code: the model's, sure of itself
    expect(pickPlateRead(phone('D', '47219'), [read('Z', '47219')])).toMatchObject({ code: 'Z', sure: true, codeSure: true, by: 'both' });
    expect(pickPlateRead(phone('D', '47219'), [read('Z', '47219', { unsure: [1] })])).toMatchObject({ code: 'Z', sure: true, codeSure: false, by: 'both' });
    // another number than the phone's: the model's — sure only as sure as the model is
    expect(pickPlateRead(phone('', '21907'), [read('16', '86043', { emirate: 'AUH' })])).toMatchObject({ number: '86043', sure: true, codeSure: true, by: 'ai' });
    expect(pickPlateRead(phone('', '21907'), [read('16', '86043', { unsure: [5] })])).toMatchObject({ number: '86043', sure: false, codeSure: false, by: 'ai' });
    expect(pickPlateRead(undefined, [read('16', '86043', { unsure: [2] })])).toMatchObject({ sure: true, codeSure: false });
    expect(pickPlateRead(undefined, [read('16', '86043', { confidence: 0.6 })])).toMatchObject({ sure: false, codeSure: false });
    expect(pickPlateRead(undefined, [read('', '86043')])).toMatchObject({ sure: true, codeSure: false });
  });

  it('no AI (v1.99.1: asked only by its button) — the phone as sure as it says; the AI saw no plate — what the phone read, to be checked', () => {
    expect(pickPlateRead(phone('V', '30572'), undefined)).toEqual({ emirate: undefined, code: 'V', number: '30572', sure: true, codeSure: true, by: 'phone' });
    expect(pickPlateRead(phone('', '30572'), undefined)).toMatchObject({ sure: true, codeSure: false });
    expect(pickPlateRead(phone('', '4', false, false), undefined)).toMatchObject({ sure: false, codeSure: false });
    expect(pickPlateRead(undefined, undefined)).toBeUndefined();
    expect(pickPlateRead(phone('CI', '2', false, false), [])).toMatchObject({ number: '2', sure: false, codeSure: false, by: 'phone' });
    expect(pickPlateRead(undefined, [])).toBeUndefined();
    expect(pickPlateRead(phone('B', '71946'), [])).toMatchObject({ number: '71946', sure: false, codeSure: false, by: 'phone' });
  });

  it('the emirate: the models’ when they agree, else one of them, else the phone’s', () => {
    expect(pickPlateRead(undefined, [read('1', '2715', { emirate: 'AUH' }), read('1', '2715', { emirate: 'AUH' })])?.emirate).toBe('AUH');
    expect(pickPlateRead({ ...phone('A', '12345'), emirate: 'SHJ' }, [read('A', '12345', { emirate: '' }), read('A', '12345', { emirate: '' })])?.emirate).toBe('SHJ');
  });
});

describe('aiPlateReads', () => {
  it('takes only what a plate can be', () => {
    expect(aiPlateReads({ reads: [{ emirate: 'dxb', code: 'z ', number: '73 846', unsure: [2, 'x'], confidence: 2, model: 'm' }, { number: '' }, { number: '123456' }, { number: '000' }] })).toEqual([
      { emirate: 'DXB', code: 'Z', number: '73846', unsure: [2], confidence: 1, model: 'm' },
    ]);
    expect(aiPlateReads({ reads: [{ emirate: 'XYZ', code: 'ABCD', number: '5' }] })).toEqual([{ emirate: '', code: '', number: '5', unsure: [], confidence: 0 }]);
    expect(aiPlateReads(undefined)).toEqual([]);
    expect(aiPlateReads({ reads: 'x' })).toEqual([]);
  });
});
