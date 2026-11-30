import { describe, expect, it } from 'vitest';
import { budgetFor, goalProgress, pace, payday, setBudget } from '../src/lib/plan';
import type { Budget } from '../src/lib/types';

describe('budgets', () => {
  it('keep older months when the amount changes', () => {
    let b: Budget = { id: 'x', createdAt: '', updatedAt: '', categoryId: 'food', amounts: [] };
    b = setBudget(b, '2026-09', 40000);
    b = setBudget(b, '2026-11', 45000);
    expect([budgetFor(b, '2026-08'), budgetFor(b, '2026-10'), budgetFor(b, '2026-12')]).toEqual([undefined, 40000, 45000]);
    b = setBudget(b, '2026-11', 50000);
    expect(b.amounts).toHaveLength(2);
  });

  it('pace through the month', () => {
    expect(pace('2026-10', '2026-10-31')).toBe(1);
    expect(pace('2026-10', '2026-09-30')).toBe(0);
    expect(pace('2026-10', '2026-10-15')).toBeCloseTo(15 / 31);
  });
});

describe('payday month', () => {
  it('pays on the last business day of the month before', () => {
    expect(payday('2026-09')).toBe('2026-09-30'); // Wednesday
    expect(payday('2026-10')).toBe('2026-10-30'); // 31st is a Saturday
    expect(payday('2026-05')).toBe('2026-05-29'); // 31st is a Sunday
  });
});

describe('goals', () => {
  it('shows progress and what to save each month', () => {
    const g = { id: 'g', createdAt: '', updatedAt: '', name: 'Trip', target: 300000, by: '2027-02' };
    expect(goalProgress({ ...g, saved: 180000 }, undefined, '2026-09-30')).toEqual({ saved: 180000, pct: 60, monthsLeft: 5, perMonth: 24000 });
    expect(goalProgress({ ...g, accountId: 'sav', by: undefined }, 150000, '2026-09-30')).toEqual({ saved: 150000, pct: 50 });
  });
});

describe('goals sharing an account', () => {
  const g = (id: string, target: number, extra = {}) => ({ id, createdAt: id, updatedAt: '', name: id, target, accountId: 'mufg', ...extra });
  it('compare the balance with the targets added up, and share it earliest date first', async () => {
    const { goalGroups } = await import('../src/lib/plan');
    const groups = goalGroups(
      [g('trip', 300000, { by: '2027-02' }), g('tattoo', 60000, { by: '2026-12' }), g('fund', 500000), g('old', 1, { done: true }), { ...g('cash', 100000), accountId: undefined, saved: 20000 }],
      () => 400000,
      '2026-09-30',
    );
    expect(groups).toHaveLength(2);
    const mufg = groups.find((x) => x.accountId === 'mufg')!;
    expect([mufg.saved, mufg.target, Math.round(mufg.pct)]).toEqual([400000, 860000, 47]);
    expect(mufg.goals.map((x) => [x.goal.id, x.progress.saved])).toEqual([['tattoo', 60000], ['trip', 300000], ['fund', 40000]]);
    const own = groups.find((x) => !x.accountId)!;
    expect([own.saved, own.target]).toEqual([20000, 100000]);
  });
});

describe('goal priority', () => {
  const g = (id: string, extra = {}) => ({ id, createdAt: id, updatedAt: '', name: id, target: 100, accountId: 'mufg', ...extra });
  it('fills goals in the order you set, before dates', async () => {
    const { goalGroups, moveGoal, orderGoals } = await import('../src/lib/plan');
    const goals = [g('a', { by: '2026-10' }), g('b', { by: '2027-01' }), g('c')];
    expect(orderGoals(goals).map((x) => x.id)).toEqual(['a', 'b', 'c']);
    const changed = moveGoal(goals, goals[2], -1); // c up one
    const next = goals.map((x) => changed.find((c) => c.id === x.id) ?? x);
    expect(orderGoals(next).map((x) => x.id)).toEqual(['a', 'c', 'b']);
    expect(moveGoal(next, next[0], -1)).toEqual([]); // already first
    expect(goalGroups(next, () => 150, '2026-09-30')[0].goals.map((x) => [x.goal.id, x.progress.saved])).toEqual([['a', 100], ['c', 50], ['b', 0]]);
  });
});
