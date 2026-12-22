<script lang="ts">
  import { formatMoney } from '../lib/money';
  import { pace, payday } from '../lib/plan';
  import { buildSheet } from '../lib/sheet';
  import { store } from '../lib/store.svelte';
  import { toasts } from '../lib/toast.svelte';
  import type { AccountType } from '../lib/types';
  import { addMonths, formatDate, formatMonth, plural, today } from '../lib/util';
  import Icon from './Icon.svelte';

  // The budget sheet for a month: the salary, your groups with what's planned and spent,
  // money set aside, and what isn't planned yet.
  let { month }: { month: string } = $props();

  const now = today();
  const current = $derived(month === now.slice(0, 7));
  const monthName = $derived(formatMonth(month).split(' ')[0]);
  const sheet = $derived(
    buildSheet(
      month,
      {
        accounts: store.accounts,
        categories: store.categories,
        groups: store.groups,
        bills: store.bills,
        statements: store.statements,
        transactions: store.data.transactions,
        spread: store.instalments.spread,
        unmatched: store.instalments.unmatched,
      },
      now,
    ),
  );
  const money = (n: number) => formatMoney(n, 'JPY');
  const pct = (v: number, of: number) => (of > 0 ? Math.min(100, Math.max(0, (v / of) * 100)) : 0);
  const p = $derived(pace(month, now));

  // The bar: spending, saving and what's free, as shares of the money in (or of what's taken, when more).
  const base = $derived(Math.max(1, sheet.totalIn, sheet.spendTotal + sheet.saveTotal));
  const nextPay = $derived(payday(month));
  const daysToPay = $derived(Math.round((Date.parse(nextPay) - Date.parse(now)) / 86_400_000));

  const catNames = (ids: string[] | undefined) =>
    (ids ?? [])
      .map((id) => store.category(id)?.name)
      .filter(Boolean)
      .join(' · ');

  const ACCOUNT_ICON: Partial<Record<AccountType, string>> = { savings: 'safe', cash: 'cash', investment: 'invest', bank: 'bank', prepaid: 'ic' };

  // Savings now and after this month's plan (this month only), and money lent still owed.
  const savingIds = $derived(
    new Set([
      ...store.openAccounts.filter((a) => a.currency === 'JPY' && (a.type === 'savings' || a.type === 'investment')).map((a) => a.id),
      ...sheet.save.map((b) => b.accountId),
    ]),
  );
  const savingsNow = $derived([...savingIds].reduce((s, id) => s + store.balance(id), 0));
  const stillToMove = $derived(sheet.save.reduce((s, b) => s + Math.max(0, b.planned - b.moved), 0));
  const lent = $derived(store.openAccounts.filter((a) => a.type === 'lent' && store.balance(a.id) > 0));

  async function start() {
    await store.addStarterGroups(month);
    toasts.show('Groups added. Tap one to set its amount.');
  }
</script>

{#if store.groups.length === 0}
  <section class="card stack intro">
    <h2>Make your budget sheet</h2>
    <p class="m0">
      Groups are your bigger categories, like 食費など = Groceries + Eating out + Cafés. Every purchase goes into its group by itself,
      whether you pay with the card, cash, PayPay or the bank.
    </p>
    <div class="row">
      <button type="button" class="btn primary" onclick={start}>Start with suggested groups</button>
      <a class="btn" href="#/group/new?m={month}">Make my own</a>
    </div>
    <p class="xs muted m0">
      Suggested: 固定費 (rent, utilities, phone, subscriptions and taxes, with the amount from your bills), 食費など, 遊び, 交通, and 貯金
      for your savings account. You can rename, change or delete them.
    </p>
  </section>
{:else}
  <div class="stack sheet">
  <section class="card stack summary">
    {#each sheet.income as l, i (i)}
      <div class="row between nowrap">
        <span class="muted ellipsis">{l.label}{l.date ? ` · ${formatDate(l.date)}` : ''}{l.expected ? ' (expected)' : ''}</span>
        <span class="amt in">{formatMoney(l.amount, 'JPY', true)}</span>
      </div>
    {:else}
      <p class="small muted m0">Add your salary as Income → Salary when it comes, and it shows here.</p>
    {/each}
    {#if sheet.income.some((l) => l.expected)}<p class="xs muted m0">Expected: your last salary, until this one is added.</p>{/if}
    <div class="divider"></div>
    <div class="row between nowrap"><span class="lab"><span class="sw spend"></span>Spending</span><span class="num">{money(-sheet.spendTotal)}</span></div>
    <div class="row between nowrap"><span class="lab"><span class="sw save"></span>Saving &amp; setting aside</span><span class="num">{money(-sheet.saveTotal)}</span></div>
    <div class="divider"></div>
    <div class="row between nowrap">
      <span class="lab strong"><span class="sw free"></span>{sheet.free < 0 ? 'Over by' : 'Not planned yet'}</span>
      <span class="big num" class:over-amt={sheet.free < 0}>{money(Math.abs(sheet.free))}</span>
    </div>
    <div
      class="segbar"
      role="img"
      aria-label="Spending {money(sheet.spendTotal)}, saving {money(sheet.saveTotal)}, {sheet.free < 0 ? `over by ${money(-sheet.free)}` : `not planned ${money(sheet.free)}`}"
    >
      {#if sheet.spendTotal > 0}<span class="spend" style:width="{(sheet.spendTotal / base) * 100}%"></span>{/if}
      {#if sheet.saveTotal > 0}<span class="save" style:width="{(sheet.saveTotal / base) * 100}%"></span>{/if}
      {#if sheet.free > 0}<span class="free"></span>{/if}
    </div>
    {#if current && daysToPay >= 0}
      <p class="xs muted row m0"><Icon name="calendar" size={14} />{daysToPay === 0 ? 'Payday today' : `Payday in ${plural(daysToPay, 'day')}`} · {formatDate(nextPay)}</p>
    {/if}
  </section>

  <div class="sec-head"><h2 class="sec-title"><span class="sw spend"></span>Spending</h2><a class="link" href="#/groups?m={month}">Groups<Icon name="fwd" size={16} /></a></div>
  {#if sheet.spend.length === 0 && !sheet.older.amount && !sheet.notGrouped.amount}
    <p class="small muted m0">Nothing planned or spent in {monthName} yet.</p>
  {:else}
    <div class="card flush">
      {#each sheet.spend as l (l.group.id)}
        <a class="grp" href="#/group/{l.group.id}?m={month}">
          <span class="grp-head">
            <span class="grp-name"><Icon name={l.group.icon} size={18} /><span class="ellipsis">{l.group.name}</span>{#if l.group.fromBills}<span class="badge">from bills</span>{/if}</span>
            <span class="grp-amt"><strong>{money(l.spent)}</strong>{#if l.planned !== undefined}{' '}<span class="muted">of {money(l.planned)}</span>{/if}</span>
          </span>
          {#if l.planned}
            <span class="track">
              <span class="fill" class:over={l.spent > l.planned} style:width="{pct(l.spent, l.planned)}%"></span>
              {#if current && !l.group.fromBills && l.group.categoryIds?.length && p > 0 && p < 1}<span class="pace" style:left="{p * 100}%"></span>{/if}
            </span>
          {/if}
          <span class="grp-foot">
            {#if l.group.fromBills && l.bills.length}
              <span class="ellipsis">
                {#each l.bills as b, i (b.bill.id + b.date)}{i ? ' · ' : ''}{b.bill.name}{#if b.paid}<span class="paid"><Icon name="check" size={13} />paid</span>{:else}
                    {formatDate(b.date).replace(/^\w+ /, '')}{/if}{/each}
              </span>
            {:else}
              <span class="ellipsis"
                >{l.group.amounts.some((a) => a.once && a.month === month) ? `${monthName} only · ` : ''}{catNames(l.group.categoryIds) ||
                  (l.count ? plural(l.count, 'purchase') : 'Mark purchases for it when you add them')}</span
              >
            {/if}
            {#if l.planned === undefined}
              <span class="link-text">Set an amount</span>
            {:else if l.spent > l.planned}
              <span class="over-note"><Icon name="alert" size={14} />Over by {money(l.spent - l.planned)}</span>
            {:else if l.planned}
              <span class="nowrap">{money(l.planned - l.spent)} left</span>
            {/if}
          </span>
        </a>
      {/each}
      {#if sheet.older.amount}
        <a class="grp" href={sheet.older.cardId ? `#/account/${sheet.older.cardId}` : '#/accounts'}>
          <span class="grp-head">
            <span class="grp-name"><Icon name="card" size={18} />分割払い<span class="badge">older plans</span></span>
            <span class="grp-amt"><strong>{money(sheet.older.amount)}</strong></span>
          </span>
          <span class="grp-foot"><span class="ellipsis">{plural(sheet.older.plans, 'plan')} without a purchase in the app · taken {formatDate(sheet.older.payDate)}</span></span>
        </a>
      {/if}
      {#if sheet.notGrouped.amount}
        <a class="grp" href="#/groups?m={month}">
          <span class="grp-head">
            <span class="grp-name"><Icon name="grid" size={18} />Not in a group</span>
            <span class="grp-amt"><strong>{money(sheet.notGrouped.amount)}</strong></span>
          </span>
          <span class="grp-foot">
            <span class="ellipsis">{sheet.notGrouped.byCategory.map(([id, v]) => `${store.category(id)?.name ?? 'No category'} ${money(v)}`).join(' · ')}</span>
            <span class="link-text nowrap">Add to a group</span>
          </span>
        </a>
      {/if}
    </div>
  {/if}
  {#each sheet.cards as c (c.card.id)}
    <p class="note-box">
      <Icon name="card" size={18} />
      <span>
        Card purchases count in the month you buy them. {c.card.name} takes the money the month after: {c.exact ? '' : 'about '}<strong
          >{money(c.total)}</strong
        >
        on {formatDate(c.payDate)} for {formatMonth(addMonths(month, -1)).split(' ')[0]}.
      </span>
    </p>
  {/each}

  {#if sheet.save.length}
    <div class="sec-head"><h2 class="sec-title"><span class="sw save"></span>Saving &amp; setting aside</h2></div>
    <div class="card save">
      {#each sheet.save as b (b.accountId)}
        {@const a = store.account(b.accountId)}
        <div class="save-block">
          <div class="acct-head">
            <a class="grp-name plain" href="#/account/{b.accountId}"><Icon name={ACCOUNT_ICON[a?.type ?? 'savings'] ?? 'safe'} size={18} /><span class="ellipsis">{a?.name ?? '?'}</span></a>
            <span class="grp-amt"><strong>{money(b.moved)}</strong> <span class="muted">of {money(b.planned)}</span></span>
          </div>
          {#each b.lines as l (l.group.id)}
            <a class="save-line" href="#/group/{l.group.id}?m={month}">
              <span class="col">
                <span class="ellipsis">{l.group.name}</span>
                {#if l.unset}<span class="xs link-text">Set an amount</span>
                {:else if l.done}<span class="xs paid"><Icon name="check" size={13} />Moved</span>
                {:else}<span class="xs muted">Not moved yet</span>{/if}
              </span>
              <span class="amt">{l.unset ? '—' : money(l.planned)}</span>
            </a>
          {/each}
        </div>
      {/each}
    </div>
  {/if}

  {#if current && (savingIds.size || lent.length)}
    <section class="card stack money">
      {#if savingIds.size}
        <div class="row between nowrap"><span class="muted">Savings now</span><span class="num">{money(savingsNow)}</span></div>
        {#if stillToMove}
          <div class="row between nowrap"><span class="strong">After {monthName}’s plan</span><span class="big num">{money(savingsNow + stillToMove)}</span></div>
        {/if}
      {/if}
      {#if savingIds.size && lent.length}<div class="divider"></div>{/if}
      {#each lent as a (a.id)}
        <a class="row between nowrap plain" href="#/account/{a.id}"><span class="muted">{a.name} still owes</span><span class="num">{money(store.balance(a.id))}</span></a>
      {/each}
    </section>
  {/if}

  {#if month >= now.slice(0, 7)}
    <a class="btn full" href="#/group/new?m={month}&once=1"><Icon name="plus" size={18} />Add something just for {monthName}</a>
  {/if}
  </div>
{/if}

<style>
  .m0 {
    margin: 0;
  }

  .intro h2 {
    margin: 0;
  }

  .summary,
  .money {
    gap: 8px;
  }

  .nowrap {
    flex-wrap: nowrap;
    white-space: nowrap;
  }

  .ellipsis {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lab {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .over-amt {
    color: var(--danger);
  }

  .segbar {
    display: flex;
    gap: 2px;
    height: 8px;
  }

  .segbar span {
    display: block;
    height: 8px;
    border-radius: 999px;
    min-width: 4px;
  }

  .segbar .spend {
    background: var(--series-2);
  }

  .segbar .save {
    background: var(--series-1);
  }

  .segbar .free {
    flex: 1;
    background: var(--accent-soft);
  }

  .sec-head {
    margin: 0.5rem 0 -6px;
  }

  .sec-title {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .grp {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 12px 0;
    color: var(--text);
    text-decoration: none;
  }

  .grp + .grp {
    border-top: 1px solid var(--border);
  }

  .grp-head,
  .acct-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 8px;
  }

  .grp-name {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-weight: 600;
    min-width: 0;
  }

  .grp-name :global(svg) {
    align-self: center;
  }

  .grp-amt {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    font-size: 0.9rem;
  }

  .grp-foot {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-size: 0.8rem;
    color: var(--text-2);
    min-width: 0;
  }

  .paid {
    color: var(--ok);
    display: inline-flex;
    align-items: center;
    gap: 2px;
    margin-left: 3px;
  }

  .link-text {
    color: var(--accent);
    font-weight: 500;
    white-space: nowrap;
  }

  .save {
    padding-top: 4px;
  }

  .save-block + .save-block {
    border-top: 1px solid var(--border);
    margin-top: 12px;
  }

  .acct-head {
    padding-top: 12px;
    margin-bottom: 6px;
  }

  .save-line {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    padding: 7px 0 7px 12px;
    border-left: 2px solid var(--border);
    color: var(--text);
    text-decoration: none;
  }

  .col {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .plain {
    color: var(--text);
    text-decoration: none;
  }

  .full {
    width: 100%;
  }
</style>
