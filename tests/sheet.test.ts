import { describe, expect, it } from 'vitest';
import { cardSpending } from '../src/lib/card';
import { defaultCategories } from '../src/lib/constants';
import {
  buildSheet,
  instalmentPlans,
  planFor,
  setPlan,
  spentBefore,
  spreadPurchases,
  starterGroups,
  type SheetData,
} from '../src/lib/sheet';
import type { Account, Bill, Group, Statement, Transaction } from '../src/lib/types';

// Synthetic data only.
const acct = (id: string, extra: Partial<Account> = {}): Account => ({
  id, createdAt: '', updatedAt: '', name: id, type: 'bank', currency: 'JPY', opening: 0, openingDate: '2026-09-01', order: 0, ...extra,
});
let n = 0;
const tx = (extra: Partial<Transaction>): Transaction => ({
  id: `t${n++}`, createdAt: '', updatedAt: '', date: '2026-12-05', kind: 'expense', accountId: 'smbc', amount: 0, ...extra,
});
const group = (id: string, extra: Partial<Group>): Group => ({
  id, createdAt: '', updatedAt: '', name: id, kind: 'spend', icon: 'grid', order: 0, amounts: [], ...extra,
});
const bill = (extra: Partial<Bill>): Bill => ({
  id: `b${n++}`, createdAt: '', updatedAt: '', name: 'x', amount: 0, accountId: 'smbc', repeat: 'monthly', start: '2026-09-01', auto: true, ...extra,
});
const statement = (billMonth: string, plans: Statement['plans']): Statement => ({
  id: `stmt-card-${billMonth}`, createdAt: '', updatedAt: '', accountId: 'card', billMonth, payDate: `${billMonth}-27`,
  total: 0, once: 0, instalments: 0, other: 0, plans,
});

const accounts = [
  acct('smbc'),
  acct('card', { type: 'card', paysFromId: 'smbc' }),
  acct('mufg', { type: 'savings' }),
  acct('case', { type: 'cash' }),
  acct('rebecca', { type: 'lent' }),
  acct('usd', { currency: 'USD' }),
];
const categories = defaultCategories('');

function data(extra: Partial<SheetData>): SheetData {
  const base = { accounts, categories, groups: [], bills: [], statements: [], transactions: [], ...extra };
  const { spread, unmatched } = spreadPurchases(base.transactions, instalmentPlans(base.statements));
  return { spread, unmatched, ...base };
}

describe('planned amounts', () => {
  it('apply from a month on, or to one month only', () => {
    let g = group('food', {});
    g = setPlan(g, '2026-11', 40000, false);
    g = setPlan(g, '2026-12', 55000, true); // Christmas month
    expect(['2026-10', '2026-11', '2026-12', '2027-01'].map((m) => planFor(g, m))).toEqual([undefined, 40000, 55000, 40000]);
    g = setPlan(g, '2027-03', 30000, false);
    g = setPlan(g, '2027-05', 70000, true);
    // From January on replaces the March change, but the one-month amount in May stays.
    g = setPlan(g, '2027-01', 45000, false);
    expect(['2026-12', '2027-01', '2027-04', '2027-05', '2027-06'].map((m) => planFor(g, m))).toEqual([55000, 45000, 45000, 70000, 45000]);
    // Changing December "from now on" drops its one-month amount.
    g = setPlan(g, '2026-12', 42000, false);
    expect(['2026-12', '2027-01'].map((m) => planFor(g, m))).toEqual([42000, 42000]);
  });
});

describe('the budget sheet', () => {
  const groups = [
    group('fixed', { name: '固定費', order: 0, categoryIds: ['cat-home', 'cat-phone'], fromBills: true }),
    group('food', { name: '食費など', order: 1, categoryIds: ['cat-groceries', 'cat-eating'], amounts: [{ month: '2026-11', amount: 40000 }] }),
    group('fun', { name: '遊び', order: 2, categoryIds: ['cat-fun'], amounts: [{ month: '2026-11', amount: 10000 }] }),
    group('save', { name: '貯金', kind: 'save', order: 0, accountId: 'mufg', amounts: [{ month: '2026-11', amount: 190000 }] }),
    group('mom', { name: 'For mom', kind: 'save', order: 1, accountId: 'mufg', amounts: [{ month: '2026-11', amount: 30000 }] }),
    group('xmas', { name: 'Christmas', kind: 'save', order: 2, accountId: 'case', amounts: [{ month: '2026-12', amount: 20000, once: true }] }),
  ];
  const bills = [
    bill({ id: 'rent', name: 'Rent', amount: 70000, categoryId: 'cat-home', start: '2026-09-01' }),
    bill({ id: 'phone', name: 'Phone', amount: 3000, categoryId: 'cat-phone', accountId: 'card', start: '2026-09-20' }),
    bill({ id: 'gym', name: 'Gym', amount: 8000, categoryId: 'cat-fun', start: '2026-09-10' }), // not a fixed-group category
  ];
  const transactions = [
    tx({ kind: 'income', categoryId: 'cat-salary', amount: 392000, date: '2026-11-30' }),
    tx({ kind: 'income', categoryId: 'cat-interest', amount: 120, date: '2026-12-02', payee: 'Points' }),
    tx({ kind: 'transfer', accountId: 'rebecca', toAccountId: 'smbc', amount: 20000, date: '2026-12-05' }),
    tx({ id: 'bill:rent:2026-12-01', categoryId: 'cat-home', amount: 70000, date: '2026-12-01', billId: 'rent', billDate: '2026-12-01' }),
    tx({ accountId: 'card', categoryId: 'cat-groceries', amount: 6000, date: '2026-12-03' }),
    tx({ accountId: 'case', categoryId: 'cat-eating', amount: 2000, date: '2026-12-04' }),
    tx({ accountId: 'card', amount: 3000, date: '2026-12-06', splits: [{ categoryId: 'cat-groceries', amount: 1000 }, { categoryId: 'cat-fun', amount: 2000 }] }),
    tx({ accountId: 'card', categoryId: 'cat-groceries', amount: 500, date: '2026-12-07', refund: true }),
    tx({ accountId: 'card', categoryId: 'cat-fun', amount: 11000, date: '2026-12-08' }),
    tx({ accountId: 'card', categoryId: 'cat-education', amount: 3200, date: '2026-12-09' }),
    tx({ accountId: 'usd', categoryId: 'cat-fun', amount: 999, date: '2026-12-09' }), // dollar account: not counted
    tx({ accountId: 'card', categoryId: 'cat-groceries', amount: 4000, date: '2026-11-28' }), // November
    tx({ kind: 'transfer', accountId: 'smbc', toAccountId: 'mufg', amount: 190000, date: '2026-12-01' }),
  ];
  const sheet = buildSheet('2026-12', data({ groups, bills, transactions }), '2026-12-10');

  it('takes the salary of the month before, other income and money paid back', () => {
    expect(sheet.income.map((l) => [l.label, l.date, l.amount, !!l.expected])).toEqual([
      ['Salary', '2026-11-30', 392000, false],
      ['Points', '2026-12-02', 120, false],
      ['rebecca paid back', '2026-12-05', 20000, false],
    ]);
    expect(sheet.totalIn).toBe(412120);
    // January: the December salary isn't in yet, so the last one is expected on payday.
    const jan = buildSheet('2027-01', data({ groups, transactions }), '2026-12-10');
    expect(jan.income).toEqual([{ label: 'Salary', date: '2026-12-31', amount: 392000, expected: true }]);
  });

  it('counts spending in its group however it was paid', () => {
    expect(sheet.spend.map((l) => [l.group.id, l.planned, l.spent, l.count])).toEqual([
      ['fixed', 73000, 70000, 1],
      ['food', 40000, 6000 + 2000 + 1000 - 500, 4],
      ['fun', 10000, 2000 + 11000, 2],
    ]);
    expect(sheet.spend[0].bills.map((b) => [b.bill.id, b.date, b.paid])).toEqual([
      ['rent', '2026-12-01', true],
      ['phone', '2026-12-20', false],
    ]);
    expect(sheet.notGrouped).toEqual({ amount: 3200, byCategory: [['cat-education', 3200]] });
  });

  it('shows money set aside per account, filled in order', () => {
    expect(sheet.save.map((b) => [b.accountId, b.planned, b.moved, b.lines.map((l) => [l.group.id, l.planned, l.done])])).toEqual([
      ['mufg', 220000, 190000, [['save', 190000, true], ['mom', 30000, false]]],
      ['case', 20000, 0, [['xmas', 20000, false]]],
    ]);
    // A one-month amount doesn't come back the month after.
    const jan = buildSheet('2027-01', data({ groups, transactions }), '2026-12-10');
    expect(jan.save.map((b) => b.accountId)).toEqual(['mufg']);
  });

  it('works out what is not planned yet, counting overspending', () => {
    // fun is over its 10,000 by 3,000; education isn't in a group.
    expect(sheet.spendTotal).toBe(73000 + 40000 + 13000 + 3200);
    expect(sheet.saveTotal).toBe(240000);
    expect(sheet.free).toBe(412120 - 129200 - 240000);
  });

  it('notes the card withdrawal of the month', () => {
    expect(sheet.cards.map((c) => [c.card.id, c.payDate, c.total, c.exact])).toEqual([['card', '2026-12-28', 4000, false]]);
  });

  it('lists how much a group took in the months before', () => {
    expect(spentBefore(groups[1], '2026-12', 2, data({ groups, transactions }))).toEqual([
      { month: '2026-10', spent: 0 },
      { month: '2026-11', spent: 4000 },
    ]);
  });

  it('keeps new groups visible until they have an amount, and hides empty ones in the past', () => {
    const fresh = [group('new', { categoryIds: ['cat-travel'] }), group('jar', { kind: 'save', accountId: 'case' })];
    const now = buildSheet('2026-12', data({ groups: fresh }), '2026-12-10');
    expect(now.spend.map((l) => [l.group.id, l.planned])).toEqual([['new', undefined]]);
    expect(now.save[0].lines.map((l) => [l.group.id, l.done, l.unset])).toEqual([['jar', false, true]]);
    const past = buildSheet('2026-10', data({ groups: fresh }), '2026-12-10');
    expect([past.spend.length, past.save.length]).toEqual([0, 0]);
  });
});

describe('分割払い on the sheet', () => {
  // A 6-payment plan for a ¥29,700 purchase on 12 Oct (fee ¥1,200), seen on the November and December statements.
  const plan = (nth: number, pay: number, carry: number) => ({ date: '2026-10-12', shop: 'DYSON', count: 6, nth, purchase: 29700, fee: 1200, pay, carry });
  const statements = [statement('2026-11', [plan(1, 5150, 25750)]), statement('2026-12', [plan(2, 5150, 20600)])];
  // An older plan with no purchase in the app: 3 payments of ¥4,000, the last on the December bill.
  statements[1].plans.push({ date: '2026-08-02', shop: 'OLD SHOP', count: 3, nth: 3, purchase: 11700, fee: 300, pay: 4000, carry: 0 });
  const health = group('health', { categoryIds: ['cat-health'], amounts: [{ month: '2026-10', amount: 10000 }] });

  it('builds each plan’s payments from the statements', () => {
    const [old, dyson] = instalmentPlans(statements);
    expect(dyson.payments).toEqual([
      { billMonth: '2026-11', amount: 5150 },
      { billMonth: '2026-12', amount: 5150 },
      { billMonth: '2027-01', amount: 5150 },
      { billMonth: '2027-02', amount: 5150 },
      { billMonth: '2027-03', amount: 5150 },
      { billMonth: '2027-04', amount: 5150 },
    ]);
    // Payments before the first statement imported: what's left of the total, shared evenly.
    expect(old.payments).toEqual([
      { billMonth: '2026-10', amount: 4000 },
      { billMonth: '2026-11', amount: 4000 },
      { billMonth: '2026-12', amount: 4000 },
    ]);
  });

  it('counts one instalment a month in the purchase’s group, from the month it was bought', () => {
    const transactions = [tx({ id: 'dyson', accountId: 'card', categoryId: 'cat-health', amount: 29700, date: '2026-10-12' })];
    const d = data({ groups: [health], statements, transactions });
    expect([...d.spread.keys()]).toEqual(['dyson']);
    const months = ['2026-10', '2026-11', '2026-12', '2027-03', '2027-04'].map((m) => buildSheet(m, d, '2026-12-10').spend[0]?.spent ?? 0);
    expect(months).toEqual([5150, 5150, 5150, 5150, 0]);
  });

  it('puts plans without a purchase in the app on their own line, the month before Rakuten takes them', () => {
    const d = data({ statements });
    expect(d.unmatched.map((p) => p.shop)).toEqual(['OLD SHOP', 'DYSON']);
    const nov = buildSheet('2026-11', d, '2026-12-10');
    expect(nov.older).toEqual({ amount: 4000 + 5150, plans: 2, cardId: 'card', payDate: '2026-12-28' });
    expect(nov.spendTotal).toBe(9150);
  });

  it('spreads a purchase marked as 分割 before the statement comes', () => {
    const transactions = [tx({ id: 'coat', accountId: 'card', categoryId: 'cat-health', amount: 29800, date: '2026-12-03', instalments: 6 })];
    const d = data({ groups: [health], transactions });
    expect(d.spread.get('coat')!.slices.map((s) => [s.month, s.amount])).toEqual([
      ['2026-12', 4970], ['2027-01', 4966], ['2027-02', 4966], ['2027-03', 4966], ['2027-04', 4966], ['2027-05', 4966],
    ]);
    expect(buildSheet('2026-12', d, '2026-12-10').spend[0].spent).toBe(4970);
    // The card's next bill only has the first payment.
    expect(cardSpending('card', transactions, '2026-12-01', '2026-12-31')).toBe(4970);
  });

  it('matches a dollar purchase whose yen amount was an estimate', () => {
    const transactions = [
      tx({ id: 'usd', accountId: 'card', categoryId: 'cat-health', amount: 29000, date: '2026-10-13', foreign: { amount: 19500, currency: 'USD', estimated: true } }),
    ];
    expect([...data({ statements, transactions }).spread.keys()]).toEqual(['usd']);
  });

  it('shares an instalment over the parts of a split purchase', () => {
    const transactions = [
      tx({ id: 'split', accountId: 'card', amount: 29700, date: '2026-10-12', splits: [{ categoryId: 'cat-health', amount: 19800 }, { categoryId: 'cat-fun', amount: 9900 }] }),
    ];
    const fun = group('fun', { categoryIds: ['cat-fun'], order: 1 });
    const s = buildSheet('2026-11', data({ groups: [health, fun], statements, transactions }), '2026-12-10');
    expect(s.spend.map((l) => [l.group.id, l.spent])).toEqual([['health', 3434], ['fun', 1716]]);
  });
});

describe('starter groups', () => {
  it('suggests groups from the default categories, with fixed ids and old budgets as amounts', () => {
    const budgets = [
      { id: 'b1', createdAt: '', updatedAt: '', categoryId: 'cat-groceries', amounts: [{ from: '2026-10', amount: 30000 }] },
      { id: 'b2', createdAt: '', updatedAt: '', categoryId: 'cat-eating', amounts: [{ from: '2026-10', amount: 8000 }] },
    ];
    const gs = starterGroups(categories, accounts, budgets, '2026-12', 'now');
    expect(gs.map((g) => [g.id, g.kind, g.amounts])).toEqual([
      ['group-fixed', 'spend', []],
      ['group-food', 'spend', [{ month: '2026-12', amount: 38000 }]],
      ['group-fun', 'spend', []],
      ['group-transport', 'spend', []],
      ['group-savings', 'save', []],
    ]);
    expect(gs[4].accountId).toBe('mufg');
    expect(gs[0].fromBills).toBe(true);
  });
});

describe('plans for one month', () => {
  const xmas = group('xmas', { name: 'Christmas presents', order: 5, amounts: [{ month: '2026-12', amount: 30000, once: true }] });
  const airpods = group('airpods', { name: 'AirPods case', order: 6, amounts: [{ month: '2027-01', amount: 5000, once: true }] });
  const fun = group('fun', { name: '遊び', order: 1, categoryIds: ['cat-gifts', 'cat-shopping'], amounts: [{ month: '2026-11', amount: 10000 }] });
  const groups = [fun, xmas, airpods];
  const transactions = [
    tx({ id: 'p1', accountId: 'card', categoryId: 'cat-gifts', amount: 8000, date: '2026-12-12', groupId: 'xmas' }),
    tx({ id: 'p2', accountId: 'card', categoryId: 'cat-gifts', amount: 6500, date: '2026-12-15', groupId: 'xmas' }),
    tx({ id: 'p3', accountId: 'card', categoryId: 'cat-gifts', amount: 2000, date: '2026-12-16' }), // not marked: its category's group
    tx({ id: 'p4', accountId: 'card', categoryId: 'cat-shopping', amount: 5200, date: '2027-01-08', groupId: 'airpods' }),
  ];

  it('count the purchases marked for them, not in their category’s group', () => {
    const dec = buildSheet('2026-12', data({ groups, transactions }), '2026-12-22');
    expect(dec.spend.map((l) => [l.group.id, l.planned, l.spent, l.count])).toEqual([
      ['fun', 10000, 2000, 1],
      ['xmas', 30000, 14500, 2],
    ]);
    const jan = buildSheet('2027-01', data({ groups, transactions }), '2026-12-22');
    expect(jan.spend.map((l) => [l.group.id, l.planned, l.spent])).toEqual([
      ['fun', 10000, 0],
      ['airpods', 5000, 5200],
    ]);
    // Only in their month.
    expect(buildSheet('2027-02', data({ groups, transactions }), '2026-12-22').spend.map((l) => l.group.id)).toEqual(['fun']);
  });

  it('are offered for marking a purchase in their month only', async () => {
    const { isOneMonth, plansToMark } = await import('../src/lib/sheet');
    expect(plansToMark(groups, '2026-12').map((g) => g.id)).toEqual(['xmas']);
    expect(plansToMark(groups, '2027-01').map((g) => g.id)).toEqual(['airpods']);
    expect([isOneMonth(xmas), isOneMonth(fun)]).toEqual([true, false]);
    expect(spentBefore(xmas, '2027-01', 1, data({ groups, transactions }))).toEqual([{ month: '2026-12', spent: 14500 }]);
  });

  it('ignore a mark for a group that was deleted', () => {
    const s = buildSheet('2026-12', data({ groups: [fun, { ...xmas, deleted: true }], transactions }), '2026-12-22');
    expect(s.spend.map((l) => [l.group.id, l.spent])).toEqual([['fun', 16500]]);
  });
});
