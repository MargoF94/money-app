import { describe, expect, it } from 'vitest';
import { filterSuggestions, noteSuggestions, payeeSuggestions } from '../src/lib/suggest';
import type { Transaction } from '../src/lib/types';

// Made-up transactions.
let n = 0;
const tx = (extra: Partial<Transaction>): Transaction => ({
  id: `t${n++}`, createdAt: '', updatedAt: '', date: '2026-12-01', kind: 'expense', accountId: 'a', amount: 100, ...extra,
});
const cats: Record<string, { name: string; icon: string }> = { food: { name: 'Groceries', icon: 'cart' }, cafe: { name: 'Cafés', icon: 'cup' } };
const category = (id?: string) => (id ? cats[id] : undefined);

describe('payee drop-down', () => {
  const txs = [
    tx({ payee: 'ﾛｰｿﾝ', categoryId: 'food', date: '2026-11-01' }),
    tx({ payee: 'ローソン', categoryId: 'food', date: '2026-12-02' }), // same payee, other width: counted together
    tx({ payee: 'Starbucks', categoryId: 'cafe', date: '2026-12-03' }),
    tx({ payee: 'Lawson', categoryId: 'food', date: '2026-12-01' }),
    tx({ payee: 'Lawson', categoryId: 'food', date: '2026-12-04' }),
    tx({ payee: 'Lawson', deleted: true }),
    tx({ payee: 'Company', kind: 'income' }),
  ];

  it('lists payees of the same kind, most used first, with the category used last', () => {
    expect(payeeSuggestions(txs, 'expense', category)).toEqual([
      { value: 'Lawson', hint: 'Groceries', icon: 'cart' },
      { value: 'ローソン', hint: 'Groceries', icon: 'cart' },
      { value: 'Starbucks', hint: 'Cafés', icon: 'cup' },
    ]);
    expect(payeeSuggestions(txs, 'income', category).map((s) => s.value)).toEqual(['Company']);
  });

  it('narrows the list to what is typed, matching kana and width loosely', () => {
    const list = payeeSuggestions(txs, 'expense', category);
    expect(filterSuggestions(list, 'ろー').map((s) => s.value)).toEqual(['ローソン']);
    expect(filterSuggestions(list, 'BUCKS').map((s) => s.value)).toEqual(['Starbucks']);
    expect(filterSuggestions(list, 's').map((s) => s.value)).toEqual(['Starbucks', 'Lawson']); // starts with first
    expect(filterSuggestions(list, '')).toHaveLength(3);
  });
});

describe('note drop-down', () => {
  it('puts notes used with this payee first, then this kind of transaction', () => {
    const txs = [
      tx({ note: 'for mom', kind: 'transfer' }),
      tx({ note: 'for mom', kind: 'transfer' }),
      tx({ note: 'lunch', payee: 'Lawson' }),
      tx({ note: 'snacks', payee: 'Lawson' }),
      tx({ note: 'snacks', payee: 'Lawson' }),
      tx({ note: 'birthday', payee: 'Loft' }),
    ];
    expect(noteSuggestions(txs, 'expense', 'lawson').map((s) => s.value)).toEqual(['snacks', 'lunch', 'birthday', 'for mom']);
    expect(noteSuggestions(txs, 'transfer', '').map((s) => [s.value, s.hint])).toEqual([
      ['for mom', undefined],
      ['snacks', 'Lawson'],
      ['lunch', 'Lawson'],
      ['birthday', 'Loft'],
    ]);
  });
});
