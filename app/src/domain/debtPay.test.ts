import { describe, expect, it } from 'vitest';
import { creditorOfPick, debtSplit } from './debtPay';
import { groupCredits, owedIndex } from './debts';

/* Whose card in «Мы должны» a pick is, and how a sum given back is split (v1.61). Invented names. */

const lenders = [
  { id: 'l1', name: 'Ahmed Ali', phone: '+971501112233' },
  { id: 'l2', name: 'Omar', phone: '' },
];
const suppliers = [{ id: 's1', name: 'Al Noor Auto Spare Parts LLC', phone: '+97142223344' }];
const credit = (id: string, e: { vendor?: string; supplierId?: string; lenderId?: string }, leftFils: number) => ({ expense: { id, date: '2026-11-01', ...e }, leftFils });
const { creditors } = groupCredits(
  [credit('a', { lenderId: 'l1' }, 50_000), credit('b', { supplierId: 's1' }, 20_000), credit('c', { vendor: 'Quick Tyres' }, 7_000), credit('d', { lenderId: 'l2' }, 0)],
  suppliers,
  lenders,
);
const idx = owedIndex(suppliers, lenders);
const of = (p: Parameters<typeof creditorOfPick>[0]) => creditorOfPick(p, creditors, lenders, idx)?.key;

describe('creditorOfPick', () => {
  it('a person or a supplier of the base — his own card', () => {
    expect(of({ kind: 'lender', id: 'l1', name: 'Ahmed Ali' })).toBe('l:l1');
    expect(of({ kind: 'supplier', id: 's1', name: 'Al Noor' })).toBe('s:s1');
  });
  it('a seller by name — the supplier of that name, else the name', () => {
    expect(of({ kind: 'seller', name: 'AL NOOR AUTO SPARE PARTS' })).toBe('s:s1');
    expect(of({ kind: 'seller', name: 'quick tyres' })).toBe('v:quicktyres');
  });
  it('a person typed anew — the one with that phone or that name', () => {
    expect(of({ kind: 'new', name: 'Someone', phone: '050 111 2233' })).toBe('l:l1');
    expect(of({ kind: 'new', name: '  ahmed   ali ' })).toBe('l:l1');
    expect(of({ kind: 'new', name: 'Khalid' })).toBeUndefined();
  });
  it('one owed nothing any more — no card to pay', () => {
    expect(of({ kind: 'lender', id: 'l2', name: 'Omar' })).toBeUndefined();
  });
});

describe('debtSplit', () => {
  it('the debt kept is paid first, what is over it is a debt not written down', () => {
    expect(debtSplit(30_000, 50_000)).toEqual({ toCreditsFils: 30_000, restFils: 0 });
    expect(debtSplit(50_000, 50_000)).toEqual({ toCreditsFils: 50_000, restFils: 0 });
    expect(debtSplit(80_000, 50_000)).toEqual({ toCreditsFils: 50_000, restFils: 30_000 });
    expect(debtSplit(10_000, 0)).toEqual({ toCreditsFils: 0, restFils: 10_000 });
  });
});
