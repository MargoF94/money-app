// Category budgets (kept for older data), the pace through a month, payday and goals. Pure functions over the data.
import type { Budget, Goal } from './types';
import { weekday } from './util';

const lastDay = (month: string) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
export const monthEnd = (month: string) => `${month}-${String(lastDay(month)).padStart(2, '0')}`;

/** The budget amount for a month: the latest change made on or before it. */
export function budgetFor(b: Budget, month: string): number | undefined {
  let out: number | undefined;
  for (const a of b.amounts) if (a.from <= month) out = a.amount;
  return out;
}

/** Sets the amount from a month on (replacing a change made for that same month). */
export function setBudget(b: Budget, month: string, amount: number): Budget {
  const amounts = [...b.amounts.filter((a) => a.from !== month), { from: month, amount }].sort((x, y) => x.from.localeCompare(y.from));
  return { ...b, amounts };
}

/** Where you'd expect to be on a day of the month: an even share of the budget (0..1). */
export function pace(month: string, today: string): number {
  if (today < `${month}-01`) return 0;
  if (today > monthEnd(month)) return 1;
  return +today.slice(8, 10) / lastDay(month);
}

/** Payday: the month's last business day (Friday when it ends on a weekend), as in your sheet. */
export function payday(month: string): string {
  let d = lastDay(month);
  let date = `${month}-${String(d).padStart(2, '0')}`;
  while (weekday(date) > 4) date = `${month}-${String(--d).padStart(2, '0')}`;
  return date;
}

export interface GoalProgress {
  saved: number;
  pct: number;
  perMonth?: number; // to reach the target by the date
  monthsLeft?: number;
}

export function goalProgress(g: Goal, balance: number | undefined, today: string): GoalProgress {
  const saved = g.accountId && balance !== undefined ? balance : (g.saved ?? 0);
  const pct = g.target > 0 ? Math.min(100, Math.max(0, (saved / g.target) * 100)) : 0;
  if (!g.by) return { saved, pct };
  const now = today.slice(0, 7);
  const monthsLeft = Math.max(0, (+g.by.slice(0, 4) - +now.slice(0, 4)) * 12 + (+g.by.slice(5, 7) - +now.slice(5, 7)));
  const rest = Math.max(0, g.target - saved);
  return { saved, pct, monthsLeft, perMonth: monthsLeft > 0 ? Math.ceil(rest / monthsLeft) : rest };
}

export interface GoalGroup {
  accountId?: string; // undefined: a goal you record yourself (a group of one)
  goals: { goal: Goal; progress: GoalProgress }[];
  target: number; // the targets added up
  saved: number; // the account's balance (or the amount recorded)
  pct: number;
}

/**
 * The order in which goals in one account are filled: the priority you set (arrows on the Goals
 * page), then the earliest target date, goals without a date last.
 */
export function orderGoals(list: Goal[]): Goal[] {
  return [...list].sort(
    (a, b) =>
      (a.priority ?? Infinity) - (b.priority ?? Infinity) ||
      (a.by ?? '9999-99').localeCompare(b.by ?? '9999-99') ||
      a.createdAt.localeCompare(b.createdAt),
  );
}

/** Moves a goal one place up or down among goals in the same account; returns every goal whose priority changes. */
export function moveGoal(goals: Goal[], goal: Goal, dir: -1 | 1): Goal[] {
  const list = orderGoals(goals.filter((g) => !g.deleted && !g.done && g.accountId && g.accountId === goal.accountId));
  const i = list.findIndex((g) => g.id === goal.id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return [];
  [list[i], list[j]] = [list[j], list[i]];
  return list.map((g, k) => ({ ...g, priority: k })).filter((g, k) => goals.find((x) => x.id === g.id)?.priority !== k);
}

/**
 * Goals saved in the same account share its balance: the group compares the balance with all
 * their targets added up, and each goal gets a share in order (see orderGoals).
 * Reached goals are left out, so their money isn't counted again.
 */
export function goalGroups(goals: Goal[], balanceOf: (accountId: string) => number, today: string): GoalGroup[] {
  const open = goals.filter((g) => !g.deleted && !g.done);
  const groups: GoalGroup[] = [];
  const byAccount = new Map<string, Goal[]>();
  for (const g of open) {
    if (!g.accountId) {
      const progress = goalProgress(g, undefined, today);
      groups.push({ goals: [{ goal: g, progress }], target: g.target, saved: progress.saved, pct: progress.pct });
    } else byAccount.set(g.accountId, [...(byAccount.get(g.accountId) ?? []), g]);
  }
  for (const [accountId, list] of byAccount) {
    const balance = balanceOf(accountId);
    const target = list.reduce((s, g) => s + g.target, 0);
    const ordered = orderGoals(list);
    let left = Math.max(0, balance);
    const items = ordered.map((g, i) => {
      // The last goal also gets anything beyond the targets, so the shares add up to the balance.
      const share = i === ordered.length - 1 ? left : Math.min(left, g.target);
      left -= share;
      return { goal: g, progress: goalProgress({ ...g, accountId: undefined, saved: share }, undefined, today) };
    });
    groups.push({ accountId, goals: items, target, saved: balance, pct: target > 0 ? Math.min(100, Math.max(0, (balance / target) * 100)) : 0 });
  }
  return groups;
}
