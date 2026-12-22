<script lang="ts">
  import { untrack } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import TxRow from '../components/TxRow.svelte';
  import { formatMoney, parseAmount, toInput } from '../lib/money';
  import { monthEnd, pace } from '../lib/plan';
  import { router } from '../lib/router.svelte';
  import { buildSheet, groupForItem, monthSpending, planFor, setPlan, spentBefore, type SpendItem } from '../lib/sheet';
  import { store } from '../lib/store.svelte';
  import { toasts } from '../lib/toast.svelte';
  import { formatDate, formatMonth, MONTHS, plural, today } from '../lib/util';

  // One group of the budget sheet: its amount for the month, and what counted in it.
  let { id }: { id: string } = $props();

  const now = today();
  const q = router.route.query;
  const month = /^\d{4}-\d{2}$/.test(q.get('m') ?? '') ? q.get('m')! : now.slice(0, 7);
  const monthName = formatMonth(month).split(' ')[0];
  const g = $derived(store.groups.find((x) => x.id === id));

  const data = $derived({
    accounts: store.accounts,
    categories: store.categories,
    groups: store.groups,
    bills: store.bills,
    statements: store.statements,
    transactions: store.data.transactions,
    spread: store.instalments.spread,
    unmatched: store.instalments.unmatched,
  });
  const sheet = $derived(buildSheet(month, data, now));
  const line = $derived(sheet.spend.find((l) => l.group.id === id));
  const block = $derived(g?.kind === 'save' ? sheet.save.find((b) => b.accountId === g.accountId) : undefined);
  const saveLine = $derived(block?.lines.find((l) => l.group.id === id));
  const planned = $derived(g ? (g.fromBills ? line?.planned : planFor(g, month)) : undefined);
  const spent = $derived(line?.spent ?? 0);
  const money = (n: number) => formatMoney(n, 'JPY');

  const p = pace(month, now);
  // A plan without categories (Christmas presents) is one purchase or a few, so no pace line.
  const showPace = $derived(month === now.slice(0, 7) && !g?.fromBills && !!g?.categoryIds?.length && !!planned && p > 0 && p < 1);
  const pct = $derived(planned ? Math.min(100, Math.max(0, (spent / planned) * 100)) : 0);
  const catNames = $derived(
    (g?.categoryIds ?? [])
      .map((c) => store.category(c)?.name)
      .filter(Boolean)
      .join(' · '),
  );

  // What counted this month: purchases by day, then 分割 instalments.
  const yen = $derived(new Set(store.accounts.filter((a) => a.currency === 'JPY').map((a) => a.id)));
  const items = $derived<SpendItem[]>(
    g?.kind === 'spend'
      ? monthSpending(month, store.data.transactions, store.instalments.spread, yen).filter(
          (it) => groupForItem(it, store.groupsById, store.groupOf)?.id === id,
        )
      : [],
  );
  const days = $derived.by(() => {
    const map = new Map<string, SpendItem[]>();
    for (const it of items.filter((x) => !x.slice).sort((a, b) => b.tx.date.localeCompare(a.tx.date))) map.set(it.tx.date, [...(map.get(it.tx.date) ?? []), it]);
    return [...map];
  });
  const slices = $derived(items.filter((x) => x.slice));
  const before = $derived(g?.kind === 'spend' && !g.fromBills ? spentBefore(g, month, 3, data) : []);
  const moves = $derived(
    g?.kind === 'save'
      ? store.transactions.filter((t) => t.kind === 'transfer' && t.toAccountId === g.accountId && t.accountId !== g.accountId && t.date >= `${month}-01` && t.date <= monthEnd(month))
      : [],
  );

  // ---- the amount for this month ----------------------------------------------------------
  let amountText = $state(untrack(() => toInput(g ? planFor(g, month) : undefined, 'JPY')));
  let only = $state(false);

  async function save() {
    if (!g) return;
    const amount = amountText.trim() === '' ? 0 : parseAmount(amountText, 'JPY');
    if (amount === undefined || amount < 0) return toasts.show(`“${amountText}” isn't an amount.`, 'error');
    await store.saveGroup(setPlan(g, month, amount, only));
    toasts.show(only ? `Saved for ${monthName} only.` : `Saved from ${monthName} on.`);
  }

  const short = (m: string) => MONTHS[+m.slice(5, 7) - 1];
</script>

{#if !g}
  <div class="card empty"><p>This group was deleted.</p><a href="#/plan">Back to the budget</a></div>
{:else}
  <a class="link backlink" href="#/plan?m={month}"><Icon name="back" size={18} />{formatMonth(month)}</a>
  <div class="row between nowrap head">
    <h1>{g.name}</h1>
    <a class="btn ghost icon" href="#/group/{g.id}/edit?m={month}" aria-label="Edit the group"><Icon name="edit" /></a>
  </div>

  <div class="stack">
    {#if g.kind === 'spend'}
      <section class="card stack meter">
        <div class="row between nowrap"><span class="big num">{money(spent)}</span>{#if planned !== undefined}<span class="small muted num">of {money(planned)}</span>{/if}</div>
        {#if planned}
          <div class="track" role="progressbar" aria-label="Spent of the plan" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
            <span class="fill" class:over={spent > planned} style:width="{pct}%"></span>
            {#if showPace}<span class="pace" style:left="{p * 100}%"></span>{/if}
          </div>
          <div class="row between nowrap xs">
            {#if spent > planned}<span class="over-note"><Icon name="alert" size={14} />Over by {money(spent - planned)}</span>
            {:else}<span class="num">{money(planned - spent)} left</span>{/if}
            {#if showPace && spent <= planned}
              {#if spent <= planned * p}<span class="ok-note"><Icon name="check" size={14} />On pace</span>
              {:else}<span class="muted row"><Icon name="alert" size={14} />Ahead of pace</span>{/if}
            {/if}
          </div>
        {/if}
        <p class="xs muted m0">
          {catNames ? `${catNames}, and purchases you mark for it.` : 'Counts the purchases you mark for it when you add them.'}{showPace
            ? ' The line marks an even share for today.'
            : ''}
        </p>
      </section>

      {#if g.fromBills}
        <section class="card stack">
          <h2 class="m0">Bills in {monthName}</h2>
          {#if line?.bills.length}
            <div class="bills">
              {#each line.bills as b (b.bill.id + b.date)}
                <a class="row between nowrap plain bill" href="#/bill/{b.bill.id}">
                  <span class="col"><span>{b.bill.name}</span><span class="xs muted">{formatDate(b.date)}{b.paid ? '' : ' · due'}</span></span>
                  <span class="row nowrap">{#if b.paid}<span class="ok-note xs"><Icon name="check" size={14} />Paid</span>{/if}<span class="amt">{money(b.bill.amount)}</span></span>
                </a>
              {/each}
            </div>
          {:else}
            <p class="small muted m0">No bills in these categories in {monthName}.</p>
          {/if}
          <p class="xs muted m0">The amount is your bills in these categories. Change them under <a href="#/plan?s=bills">Plan › Bills</a>.</p>
        </section>
      {/if}
    {:else}
      {@const a = store.account(g.accountId)}
      <section class="card stack meter">
        <div class="row between nowrap"><span class="big num">{money(planned ?? 0)}</span><span class="small muted">into {a?.name ?? '?'}</span></div>
        {#if saveLine && !saveLine.unset}
          {#if saveLine.done}<span class="ok-note small"><Icon name="check" size={14} />Moved</span>
          {:else}<span class="small muted">Not moved yet</span>{/if}
        {/if}
        {#if block}
          <p class="xs muted m0">
            Moved into {a?.name ?? '?'} in {monthName}: {money(block.moved)}{block.lines.length > 1
              ? `, for ${block.lines.map((l) => l.group.name).join(', ')} together (filled in that order).`
              : '.'}
          </p>
        {/if}
      </section>
    {/if}

    {#if !g.fromBills}
      <form class="card stack" onsubmit={(e) => (e.preventDefault(), save())}>
        <label class="field"><span>Amount for {monthName} (¥)</span><input inputmode="numeric" placeholder="0" bind:value={amountText} /></label>
        <div class="radios" role="radiogroup" aria-label="When the amount applies">
          <label class="check"><input type="radio" name="scope" checked={!only} onchange={() => (only = false)} /> From {monthName} on</label>
          <label class="check"><input type="radio" name="scope" checked={only} onchange={() => (only = true)} /> Only {monthName}</label>
        </div>
        {#if before.some((b) => b.spent)}
          <p class="xs muted m0">Spent before: {before.filter((b) => b.spent).map((b) => `${short(b.month)} ${money(b.spent)}`).join(' · ')}</p>
        {/if}
        <div><button class="btn primary">Save</button></div>
      </form>
    {/if}

    {#if g.kind === 'spend'}
      <div class="sec-head">
        <h2>In {monthName}</h2>
        <span class="small muted">{plural(items.length - slices.length, 'purchase')}{slices.length ? ` · ${plural(slices.length, 'instalment')}` : ''}</span>
      </div>
      {#if items.length === 0}
        <p class="small muted m0">Nothing in {monthName} yet.</p>
      {/if}
      {#if !g.categoryIds?.length}
        <a class="btn" href="#/add?for={g.id}"><Icon name="plus" size={18} />Add a purchase for {g.name}</a>
      {/if}
      {#each days as [date, list] (date)}
        <div class="day-head">{formatDate(date)}</div>
        <div class="card flush">
          {#each list as it, i (it.tx.id + i)}
            {@render row(it)}
          {/each}
        </div>
      {/each}
      {#if slices.length}
        <div class="day-head">分割払い this month</div>
        <div class="card flush">
          {#each slices as it, i (it.tx.id + i)}
            {@render row(it)}
          {/each}
        </div>
      {/if}
      <p class="note-box"><Icon name="info" size={18} /><span>A purchase you split into 分割払い counts one instalment a month here, fee included, from the month you buy it.</span></p>
    {:else if moves.length}
      <div class="sec-head"><h2>Moved in {monthName}</h2></div>
      <div class="card flush">{#each moves as t (t.id)}<TxRow tx={t} showDate />{/each}</div>
    {/if}
  </div>
{/if}

{#snippet row(it: SpendItem)}
  {@const c = store.category(it.categoryId)}
  <a class="tx" href="#/tx/{it.tx.id}">
    <span class="cat"><Icon name={c?.icon ?? 'grid'} size={18} /></span>
    <span class="main">
      <span class="name">{it.tx.payee?.trim() || c?.name || 'No category'}{#if it.slice}<span class="split-chip">{it.slice.nth} of {it.slice.count}</span>{/if}</span>
      <span class="sub">{it.slice ? `Bought ${formatDate(it.tx.date)} · ` : ''}{store.account(it.tx.accountId)?.name ?? '?'}{c ? ` · ${c.name}` : ''}{it.tx.refund ? ' · refund' : ''}</span>
    </span>
    <span class="right">
      <span class="amt" class:in={it.amount < 0}>{formatMoney(-it.amount, 'JPY', true)}</span>
      {#if it.slice}<span class="xs muted num">of {money(it.tx.amount)}</span>{/if}
    </span>
  </a>
{/snippet}

<style>
  .m0 {
    margin: 0;
  }

  .head {
    margin-bottom: 0.5rem;
  }

  .head h1 {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .nowrap {
    flex-wrap: nowrap;
  }

  .meter {
    gap: 8px;
  }

  .radios {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .col {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .bills {
    display: flex;
    flex-direction: column;
  }

  .bill {
    padding: 8px 0;
  }

  .bill + .bill {
    border-top: 1px solid var(--border);
  }

  .plain {
    color: var(--text);
    text-decoration: none;
  }

  .sec-head {
    margin: 0.5rem 0 -6px;
  }

  .day-head {
    font-size: 0.85rem;
    color: var(--text-2);
    font-weight: 600;
    margin: 0 2px -8px;
  }

  .tx {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 0;
    color: var(--text);
    text-decoration: none;
  }

  .tx + .tx {
    border-top: 1px solid var(--border);
  }

  .cat {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: var(--surface-2);
    color: var(--text-2);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .name {
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sub {
    font-size: 0.8rem;
    color: var(--text-2);
  }

  .right {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
  }

  .split-chip {
    font-size: 0.7rem;
    font-weight: 600;
    color: var(--accent);
    background: var(--accent-soft);
    border-radius: 4px;
    padding: 0 6px;
    margin-left: 6px;
  }
</style>
