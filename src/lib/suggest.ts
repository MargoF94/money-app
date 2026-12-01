// Earlier payees and notes, offered in a list when adding a transaction so they needn't be typed again.
import type { Transaction, TxKind } from './types';
import { normalize } from './util';

export interface Suggestion {
  value: string;
  hint?: string;
  icon?: string;
}

interface Tally {
  value: string;
  count: number;
  last: string; // date last used
  boost: number; // used with what's already on the form
  tx: Transaction; // the latest use
}

/** Counts each value once per spelling (full/half-width, kana and case don't matter), keeping the latest spelling. */
function tally(txs: Transaction[], pick: (t: Transaction) => string | undefined, boost: (t: Transaction) => number): Tally[] {
  const map = new Map<string, Tally>();
  for (const t of txs) {
    const value = pick(t)?.trim();
    if (t.deleted || !value) continue;
    const key = normalize(value);
    const e = map.get(key);
    if (!e) map.set(key, { value, count: 1, last: t.date, boost: boost(t), tx: t });
    else {
      e.count++;
      e.boost += boost(t);
      if (t.date > e.last) Object.assign(e, { value, last: t.date, tx: t });
    }
  }
  return [...map.values()].sort((a, b) => b.boost - a.boost || b.count - a.count || b.last.localeCompare(a.last));
}

/** Payees used before with this kind of transaction (expense or income), most used first, with the category used last time. */
export function payeeSuggestions(txs: Transaction[], kind: TxKind, category: (id?: string) => { name: string; icon: string } | undefined): Suggestion[] {
  return tally(
    txs.filter((t) => t.kind === kind),
    (t) => t.payee,
    () => 0,
  ).map((e) => {
    const c = e.tx.splits?.length ? undefined : category(e.tx.categoryId);
    return { value: e.value, hint: c?.name, icon: c?.icon };
  });
}

/** Notes used before: first those used with this payee, then with this kind of transaction, then the rest. */
export function noteSuggestions(txs: Transaction[], kind: TxKind, payee: string): Suggestion[] {
  const p = normalize(payee);
  return tally(
    txs,
    (t) => t.note,
    (t) => (p && normalize(t.payee ?? '') === p ? 100 : 0) + (t.kind === kind ? 1 : 0),
  ).map((e) => ({ value: e.value, hint: e.tx.payee?.trim() || undefined }));
}

/** The suggestions matching what's typed: those starting with it first, then those containing it. */
export function filterSuggestions(options: Suggestion[], query: string, max = 50): Suggestion[] {
  const q = normalize(query);
  if (!q) return options.slice(0, max);
  const starts: Suggestion[] = [];
  const contains: Suggestion[] = [];
  for (const o of options) {
    const v = normalize(o.value);
    if (v.startsWith(q)) starts.push(o);
    else if (v.includes(q)) contains.push(o);
  }
  return [...starts, ...contains].slice(0, max);
}
