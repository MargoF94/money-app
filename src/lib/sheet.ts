// The monthly budget sheet: your groups (bigger categories) with what is planned and what
// happened, the salary that pays for the month, and the money set aside. Card purchases count
// in the month you buy them; a 分割 purchase counts one instalment a month. Pure functions.
import { billTxId, dueDates } from './bills';
import { nextBill, payDateFor } from './card';
import { remainingPayments } from './import/rakuten';
import { spendingParts } from './ledger';
import { budgetFor, monthEnd, payday } from './plan';
import type { Account, Bill, Budget, Category, Group, PlanAmount, Statement, Transaction } from './types';
import { addMonths, collator } from './util';

// ---- planned amounts ---------------------------------------------------------------------------

/** The amount planned for a month: one set for that month only, else the latest set from a month on or before it. */
export function planFor(g: { amounts: PlanAmount[] }, month: string): number | undefined {
  const once = g.amounts.find((a) => a.once && a.month === month);
  if (once) return once.amount;
  let best: PlanAmount | undefined;
  for (const a of g.amounts) if (!a.once && a.month <= month && (!best || a.month > best.month)) best = a;
  return best?.amount;
}

/**
 * Sets the amount for a month. Only that month: earlier and later months keep theirs.
 * From that month on: it replaces later changes too (amounts set for one later month stay).
 */
export function setPlan<G extends { amounts: PlanAmount[] }>(g: G, month: string, amount: number, onlyThisMonth: boolean): G {
  const kept = g.amounts.filter((a) => (onlyThisMonth ? !(a.once && a.month === month) : a.once ? a.month !== month : a.month < month));
  const amounts = [...kept, onlyThisMonth ? { month, amount, once: true } : { month, amount }];
  amounts.sort((a, b) => a.month.localeCompare(b.month) || Number(!!a.once) - Number(!!b.once));
  return { ...g, amounts };
}

// ---- groups --------------------------------------------------------------------------------------

/** Groups in the order you set (spending and saving groups each have their own order). */
export function orderedGroups(groups: Group[]): Group[] {
  return groups.filter((g) => !g.deleted).sort((a, b) => a.order - b.order || collator.compare(a.name, b.name));
}

/** The spending group of each category. A category claimed by two groups (edits on two devices) goes to the first. */
export function groupOfCategory(groups: Group[]): Map<string, Group> {
  const map = new Map<string, Group>();
  for (const g of orderedGroups(groups)) {
    if (g.kind !== 'spend') continue;
    for (const c of g.categoryIds ?? []) if (!map.has(c)) map.set(c, g);
  }
  return map;
}

/** The group a purchase counts in: the one it was marked for (e.g. Christmas presents), else its category's group. */
export function groupForItem(it: SpendItem, byId: Map<string, Group>, byCategory: Map<string, Group>): Group | undefined {
  const marked = it.tx.groupId ? byId.get(it.tx.groupId) : undefined;
  return marked && !marked.deleted && marked.kind === 'spend' ? marked : byCategory.get(it.categoryId);
}

/** A plan for one month only, like Christmas presents in December: every amount it has is for a single month. */
export function isOneMonth(g: Group): boolean {
  return g.amounts.length > 0 && g.amounts.every((a) => a.once);
}

/** The plans a purchase in a month can be marked for: spending groups without categories that have an amount then. */
export function plansToMark(groups: Group[], month: string): Group[] {
  return orderedGroups(groups).filter((g) => g.kind === 'spend' && !g.categoryIds?.length && planFor(g, month) !== undefined);
}

// ---- 分割払い -------------------------------------------------------------------------------------

/** One 分割 plan from the card statements, with every payment (seen on a statement, or still to come). */
export interface PlanSchedule {
  cardId: string;
  date: string; // purchase date
  shop: string;
  purchase: number;
  fee: number;
  count: number;
  /** Payment k (index k − 1): the bill month it is withdrawn in and the amount. */
  payments: { billMonth: string; amount: number }[];
}

export function instalmentPlans(statements: Statement[]): PlanSchedule[] {
  const byPlan = new Map<string, { st: Statement; row: Statement['plans'][number] }[]>();
  for (const st of [...statements].sort((a, b) => a.billMonth.localeCompare(b.billMonth))) {
    if (st.deleted) continue;
    for (const row of st.plans) {
      // The shop name is printed differently in the PDF and the CSV, so a plan is its date, amount and count.
      const key = `${st.accountId}|${row.date}|${row.purchase}|${row.count}`;
      byPlan.set(key, [...(byPlan.get(key) ?? []), { st, row }]);
    }
  }
  const out: PlanSchedule[] = [];
  for (const seen of byPlan.values()) {
    const { st: last, row } = seen.at(-1)!;
    const known = new Map<number, { billMonth: string; amount: number }>();
    for (const { st, row: r } of seen) known.set(r.nth, { billMonth: st.billMonth, amount: r.pay });
    remainingPayments(row.carry, row.count - row.nth).forEach((amount, i) =>
      known.set(row.nth + i + 1, { billMonth: addMonths(last.billMonth, i + 1), amount }),
    );
    // Earlier payments not on an imported statement: what's left of the total, shared evenly.
    const missing = Array.from({ length: row.count }, (_, i) => i + 1).filter((k) => !known.has(k));
    const paid = [...known.values()].reduce((s, p) => s + p.amount, 0);
    remainingPayments(Math.max(0, row.purchase + row.fee - paid), missing.length).forEach((amount, i) =>
      known.set(missing[i], { billMonth: addMonths(last.billMonth, missing[i] - row.nth), amount }),
    );
    out.push({
      cardId: last.accountId,
      date: row.date,
      shop: row.shop,
      purchase: row.purchase,
      fee: row.fee,
      count: row.count,
      payments: Array.from({ length: row.count }, (_, i) => known.get(i + 1) ?? { billMonth: addMonths(last.billMonth, i + 1 - row.nth), amount: 0 }),
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** A purchase paid in instalments: which payment counts in which month (the first in the month you buy). */
export interface Spread {
  count: number;
  plan?: PlanSchedule; // undefined: estimated from the number of payments you chose
  slices: { month: string; amount: number; nth: number }[];
}

const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/**
 * Card purchases paid in instalments: matched with a 分割 plan on a statement (same card, same
 * amount, bought within 3 days), or marked as 分割 when added. Plans without a purchase in the app
 * (e.g. bought before you started) are returned as `unmatched`.
 */
export function spreadPurchases(txs: Transaction[], plans: PlanSchedule[]): { spread: Map<string, Spread>; unmatched: PlanSchedule[] } {
  const spread = new Map<string, Spread>();
  const unmatched: PlanSchedule[] = [];
  const candidates = txs.filter((t) => !t.deleted && t.kind === 'expense' && !t.refund && !t.statementId);
  for (const plan of plans) {
    let best: Transaction | undefined;
    let bestScore = Infinity;
    for (const t of candidates) {
      if (t.accountId !== plan.cardId || spread.has(t.id)) continue;
      const near = days(t.date, plan.date);
      // A dollar purchase's yen amount is an estimate until the statement.
      const off = Math.abs(t.amount - plan.purchase) / Math.max(1, plan.purchase);
      if (near > 3 || (t.foreign?.estimated ? off > 0.1 : t.amount !== plan.purchase)) continue;
      const score = near + (t.instalments === plan.count ? 0 : 0.5) + off;
      if (score < bestScore) (best = t), (bestScore = score);
    }
    if (!best) {
      unmatched.push(plan);
      continue;
    }
    const first = best.date.slice(0, 7);
    spread.set(best.id, {
      count: plan.count,
      plan,
      slices: plan.payments.map((p, i) => ({ month: addMonths(first, i), amount: p.amount, nth: i + 1 })),
    });
  }
  for (const t of candidates) {
    const n = t.instalments ?? 0;
    if (n < 2 || spread.has(t.id)) continue;
    const first = t.date.slice(0, 7);
    spread.set(t.id, { count: n, slices: remainingPayments(t.amount, n).map((amount, i) => ({ month: addMonths(first, i), amount, nth: i + 1 })) });
  }
  return { spread, unmatched };
}

// ---- spending in a month -----------------------------------------------------------------------

export interface SpendItem {
  tx: Transaction;
  categoryId: string; // '' = no category
  amount: number; // refunds are negative
  slice?: { nth: number; count: number };
}

/** A split purchase's instalment, shared over its parts in proportion. */
function shareOut(t: Transaction, amount: number): [string, number][] {
  if (!t.splits?.length) return [[t.categoryId ?? '', amount]];
  const total = t.splits.reduce((s, p) => s + p.amount, 0) || 1;
  const parts: [string, number][] = t.splits.map((p) => [p.categoryId, Math.floor((amount * p.amount) / total)]);
  parts[0][1] += amount - parts.reduce((s, [, v]) => s + v, 0);
  return parts;
}

/** What counts as spending in a month: purchases made in it and, for 分割 purchases, the instalment that falls in it. */
export function monthSpending(month: string, txs: Transaction[], spread: Map<string, Spread>, yenAccountIds: Set<string>): SpendItem[] {
  const from = `${month}-01`;
  const to = monthEnd(month);
  const items: SpendItem[] = [];
  for (const t of txs) {
    if (t.deleted || t.kind !== 'expense' || !yenAccountIds.has(t.accountId)) continue;
    const sp = spread.get(t.id);
    if (sp) {
      const slice = sp.slices.find((s) => s.month === month);
      if (slice) for (const [categoryId, amount] of shareOut(t, slice.amount)) items.push({ tx: t, categoryId, amount, slice: { nth: slice.nth, count: sp.count } });
      continue;
    }
    if (t.date < from || t.date > to) continue;
    for (const [categoryId, amount] of spendingParts(t)) items.push({ tx: t, categoryId: categoryId ?? '', amount });
  }
  return items;
}

// ---- the sheet ------------------------------------------------------------------------------------

export interface IncomeLine {
  label: string;
  date?: string;
  amount: number;
  expected?: boolean; // the salary isn't in yet: the last one is used
}

export interface BillDue {
  bill: Bill;
  date: string;
  paid: boolean;
}

export interface SpendLine {
  group: Group;
  planned?: number; // undefined: no amount for this month
  spent: number;
  count: number; // purchases that counted in it
  bills: BillDue[]; // groups that take their amount from bills
}

export interface SaveLine {
  group: Group;
  planned: number;
  done: boolean; // the money moved into the account this month covers it (filled in order)
  unset?: boolean; // a new group without an amount yet
}

export interface SaveBlock {
  accountId: string;
  planned: number;
  moved: number;
  lines: SaveLine[];
}

export interface CardNote {
  card: Account;
  payDate: string;
  total: number;
  exact: boolean; // from the 明細 (else an estimate)
}

export interface Sheet {
  month: string;
  income: IncomeLine[];
  totalIn: number;
  spend: SpendLine[];
  /** 分割 payments of plans without a purchase in the app (e.g. bought before you started). */
  older: { amount: number; plans: number; cardId?: string; payDate: string };
  notGrouped: { amount: number; byCategory: [string, number][] };
  save: SaveBlock[];
  /** What each side takes: the plans, or what already happened when it's more. */
  spendTotal: number;
  saveTotal: number;
  free: number;
  cards: CardNote[];
}

export interface SheetData {
  accounts: Account[];
  categories: Category[];
  groups: Group[];
  bills: Bill[];
  statements: Statement[];
  transactions: Transaction[];
  spread: Map<string, Spread>;
  unmatched: PlanSchedule[];
}

const SALARY = /salary|bonus|給料|給与|賞与|ボーナス/i;
const SALARY_ONLY = /salary|給料|給与/i;

/**
 * The money for a month: the salary paid at the end of the month before (anything in salary or
 * bonus categories from the 20th of the month before to the 19th), other income in the month, and
 * money lent that was paid back.
 */
export function sheetIncome(month: string, data: Pick<SheetData, 'accounts' | 'categories' | 'transactions'>): IncomeLine[] {
  const prev = addMonths(month, -1);
  const cats = new Map(data.categories.map((c) => [c.id, c]));
  const yen = new Set(data.accounts.filter((a) => a.currency === 'JPY').map((a) => a.id));
  const lent = new Map(data.accounts.filter((a) => a.type === 'lent').map((a) => [a.id, a]));
  const isSalary = (t: Transaction, re = SALARY) => {
    const c = t.categoryId ? cats.get(t.categoryId) : undefined;
    return !!c && c.kind === 'income' && re.test(`${c.name} ${c.id}`);
  };
  const income = data.transactions.filter((t) => !t.deleted && t.kind === 'income' && yen.has(t.accountId)).sort((a, b) => a.date.localeCompare(b.date));
  const out: IncomeLine[] = [];
  const salaries = income.filter((t) => isSalary(t) && t.date >= `${prev}-20` && t.date <= `${month}-19`);
  for (const t of salaries) out.push({ label: cats.get(t.categoryId!)?.name ?? 'Salary', date: t.date, amount: t.amount });
  if (!salaries.length) {
    const last = income.filter((t) => isSalary(t, SALARY_ONLY) && t.date < `${month}-20`).at(-1);
    if (last) out.push({ label: cats.get(last.categoryId!)?.name ?? 'Salary', date: payday(prev), amount: last.amount, expected: true });
  }
  for (const t of income) {
    if (isSalary(t) || t.date.slice(0, 7) !== month) continue;
    out.push({ label: t.payee || cats.get(t.categoryId ?? '')?.name || 'Income', date: t.date, amount: t.amount });
  }
  for (const t of data.transactions) {
    if (t.deleted || t.kind !== 'transfer' || t.date.slice(0, 7) !== month || !lent.has(t.accountId) || !t.toAccountId || lent.has(t.toAccountId)) continue;
    out.push({ label: `${lent.get(t.accountId)!.name} paid back`, date: t.date, amount: t.amount });
  }
  return out;
}

/** Card withdrawals in a month: exact when the 明細 is in, else the estimate for the next one. */
export function cardNotes(month: string, data: Pick<SheetData, 'accounts' | 'statements' | 'transactions'>, today: string): CardNote[] {
  const out: CardNote[] = [];
  for (const card of data.accounts.filter((a) => a.type === 'card' && !a.closed && !a.deleted)) {
    const st = data.statements.find((s) => !s.deleted && s.accountId === card.id && s.billMonth === month);
    if (st) {
      out.push({ card, payDate: st.payDate, total: st.total, exact: true });
      continue;
    }
    const next = nextBill(card, data.statements, data.transactions, today);
    if (next.billMonth === month && next.total > 0) out.push({ card, payDate: next.payDate, total: next.total, exact: false });
  }
  return out;
}

export function buildSheet(month: string, data: SheetData, today: string): Sheet {
  const from = `${month}-01`;
  const to = monthEnd(month);
  const yen = new Set(data.accounts.filter((a) => a.currency === 'JPY').map((a) => a.id));
  const groups = orderedGroups(data.groups);
  const owner = groupOfCategory(groups);
  const byId = new Map(groups.map((g) => [g.id, g]));
  // A group you haven't given an amount yet still shows this month and later, so you can set it.
  const unset = (g: Group) => g.amounts.length === 0 && !g.fromBills && month >= today.slice(0, 7);

  const items = monthSpending(month, data.transactions, data.spread, yen);
  const byGroup = new Map<string, number>();
  const counted = new Map<string, Set<string>>();
  const loose = new Map<string, number>();
  for (const it of items) {
    const g = groupForItem(it, byId, owner);
    if (g) {
      byGroup.set(g.id, (byGroup.get(g.id) ?? 0) + it.amount);
      counted.set(g.id, (counted.get(g.id) ?? new Set()).add(it.tx.id));
    } else loose.set(it.categoryId, (loose.get(it.categoryId) ?? 0) + it.amount);
  }

  const paid = new Set(data.transactions.filter((t) => !t.deleted && t.billId).map((t) => `${t.billId}|${t.billDate}`));
  const ids = new Set(data.transactions.map((t) => t.id));
  const spend: SpendLine[] = [];
  for (const g of groups) {
    if (g.kind !== 'spend') continue;
    const cats = new Set(g.categoryIds ?? []);
    const bills: BillDue[] = g.fromBills
      ? data.bills
          .filter((b) => !b.deleted && b.categoryId && cats.has(b.categoryId) && yen.has(b.accountId))
          .flatMap((b) => dueDates(b, from, to).map((date) => ({ bill: b, date, paid: ids.has(billTxId(b.id, date)) || paid.has(`${b.id}|${date}`) })))
          .sort((a, b) => a.date.localeCompare(b.date))
      : [];
    const planned = g.fromBills ? bills.reduce((s, b) => s + b.bill.amount, 0) : planFor(g, month);
    const spent = byGroup.get(g.id) ?? 0;
    if (!planned && !spent && !unset(g)) continue;
    spend.push({ group: g, planned, spent, count: counted.get(g.id)?.size ?? 0, bills });
  }

  // Older 分割: Rakuten takes each payment the month after it counts, like any card purchase.
  const olderPlans = data.unmatched.filter((p) => p.payments.some((x) => addMonths(x.billMonth, -1) === month));
  const older = {
    amount: olderPlans.reduce((s, p) => s + p.payments.filter((x) => addMonths(x.billMonth, -1) === month).reduce((a, x) => a + x.amount, 0), 0),
    plans: olderPlans.length,
    cardId: olderPlans[0]?.cardId,
    payDate: payDateFor(addMonths(month, 1)),
  };

  const byCategory = [...loose].filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1]);
  const notGrouped = { amount: byCategory.reduce((s, [, v]) => s + v, 0), byCategory };

  const save: SaveBlock[] = [];
  for (const g of groups) {
    if (g.kind !== 'save' || !g.accountId) continue;
    const planned = planFor(g, month) ?? 0;
    if (planned <= 0 && !unset(g)) continue;
    let block = save.find((b) => b.accountId === g.accountId);
    if (!block) {
      const moved = data.transactions
        .filter((t) => !t.deleted && t.kind === 'transfer' && t.toAccountId === g.accountId && t.accountId !== g.accountId && t.date >= from && t.date <= to)
        .reduce((s, t) => s + (t.toAmount ?? t.amount), 0);
      block = { accountId: g.accountId, planned: 0, moved, lines: [] };
      save.push(block);
    }
    block.planned += planned;
    block.lines.push({ group: g, planned, done: planned > 0 && block.moved >= block.planned, unset: unset(g) || undefined });
  }

  const income = sheetIncome(month, data);
  const totalIn = income.reduce((s, l) => s + l.amount, 0);
  const spendTotal = spend.reduce((s, l) => s + Math.max(l.planned ?? 0, l.spent), 0) + older.amount + Math.max(0, notGrouped.amount);
  const saveTotal = save.reduce((s, b) => s + Math.max(b.planned, b.moved), 0);
  return {
    month,
    income,
    totalIn,
    spend,
    older,
    notGrouped,
    save,
    spendTotal,
    saveTotal,
    free: totalIn - spendTotal - saveTotal,
    cards: cardNotes(month, data, today),
  };
}

/** What a group's categories took in each of the months before (for setting its amount). */
export function spentBefore(
  group: Group,
  month: string,
  n: number,
  data: Pick<SheetData, 'accounts' | 'transactions' | 'spread' | 'groups'>,
): { month: string; spent: number }[] {
  const yen = new Set(data.accounts.filter((a) => a.currency === 'JPY').map((a) => a.id));
  const groups = orderedGroups(data.groups);
  const byId = new Map(groups.map((g) => [g.id, g]));
  const owner = groupOfCategory(groups);
  return Array.from({ length: n }, (_, i) => addMonths(month, i - n)).map((m) => ({
    month: m,
    spent: monthSpending(m, data.transactions, data.spread, yen)
      .filter((it) => groupForItem(it, byId, owner)?.id === group.id)
      .reduce((s, it) => s + it.amount, 0),
  }));
}

// ---- getting started ---------------------------------------------------------------------------

const STARTERS: { id: string; name: string; icon: string; categoryIds: string[]; fromBills?: boolean }[] = [
  { id: 'group-fixed', name: '固定費', icon: 'home', categoryIds: ['cat-home', 'cat-utilities', 'cat-phone', 'cat-subs', 'cat-taxes'], fromBills: true },
  { id: 'group-food', name: '食費など', icon: 'cart', categoryIds: ['cat-groceries', 'cat-eating', 'cat-cafe', 'cat-health'] },
  { id: 'group-fun', name: '遊び', icon: 'ticket', categoryIds: ['cat-fun', 'cat-shopping'] },
  { id: 'group-transport', name: '交通', icon: 'train', categoryIds: ['cat-transport'] },
];

/**
 * Suggested groups from the default categories (fixed ids, so two devices make the same ones).
 * A category budget set before becomes the group's amount, added up.
 */
export function starterGroups(categories: Category[], accounts: Account[], budgets: Budget[], month: string, now: string): Group[] {
  const exists = new Set(categories.filter((c) => !c.deleted && c.kind === 'expense').map((c) => c.id));
  const out: Group[] = [];
  for (const s of STARTERS) {
    const categoryIds = s.categoryIds.filter((id) => exists.has(id));
    if (!categoryIds.length) continue;
    const old = budgets.filter((b) => !b.deleted && categoryIds.includes(b.categoryId)).reduce((sum, b) => sum + (budgetFor(b, month) ?? 0), 0);
    out.push({
      id: s.id, createdAt: now, updatedAt: now, name: s.name, kind: 'spend', icon: s.icon, order: out.length, categoryIds,
      fromBills: s.fromBills, amounts: !s.fromBills && old > 0 ? [{ month, amount: old }] : [],
    });
  }
  const savings = accounts.find((a) => a.type === 'savings' && a.currency === 'JPY' && !a.closed && !a.deleted);
  if (savings) {
    out.push({ id: 'group-savings', createdAt: now, updatedAt: now, name: '貯金', kind: 'save', icon: 'safe', order: 0, accountId: savings.id, amounts: [] });
  }
  return out;
}
