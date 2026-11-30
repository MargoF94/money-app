<script lang="ts">
  import Icon from '../components/Icon.svelte';
  import { formatMoney } from '../lib/money';
  import { router } from '../lib/router.svelte';
  import { planFor } from '../lib/sheet';
  import { store } from '../lib/store.svelte';
  import type { Group } from '../lib/types';
  import { today } from '../lib/util';

  // Your groups: the bigger categories of the budget sheet, in the order the sheet shows them.
  const q = router.route.query;
  const month = /^\d{4}-\d{2}$/.test(q.get('m') ?? '') ? q.get('m')! : today().slice(0, 7);

  const spend = $derived(store.groups.filter((g) => g.kind === 'spend'));
  const save = $derived(store.groups.filter((g) => g.kind === 'save'));
  const loose = $derived(store.categories.filter((c) => c.kind === 'expense' && !c.hidden && !store.groupOf.has(c.id)));

  function sub(g: Group): string {
    if (g.kind === 'save') return `Into ${store.account(g.accountId)?.name ?? '?'}`;
    return (g.categoryIds ?? []).map((c) => store.category(c)?.name).filter(Boolean).join(' · ') || 'No categories';
  }

  function amount(g: Group): string {
    if (g.fromBills) return 'from your bills';
    const a = planFor(g, month);
    return a === undefined ? 'no amount yet' : formatMoney(a, 'JPY');
  }
</script>

<a class="link backlink" href="#/plan?m={month}"><Icon name="back" size={18} />Budget</a>
<h1>Your groups</h1>
<p class="small muted intro">
  Groups are your bigger categories. Each category is in one group, so a purchase lands in the right place however you pay: card, cash, PayPay
  or bank.
</p>

<div class="stack">
  <div class="sec-head"><h2 class="sec-title"><span class="sw spend"></span>Spending</h2></div>
  {#if spend.length}
    <div class="card flush">{@render list(spend)}</div>
  {:else}
    <p class="small muted m0">No spending groups yet.</p>
  {/if}

  {#if loose.length}
    <section class="card stack loose">
      <h3 class="m0">Not in a group</h3>
      <div class="chips">
        {#each loose as c (c.id)}
          <a class="chip" href="#/group/new?m={month}&c={c.id}"><Icon name={c.icon} size={16} />{c.name}</a>
        {/each}
      </div>
      <p class="xs muted m0">Their spending still shows on the sheet, as “Not in a group”. Tap one to start a group with it, or add it to a group by editing the group.</p>
    </section>
  {/if}

  <div class="sec-head"><h2 class="sec-title"><span class="sw save"></span>Saving &amp; setting aside</h2></div>
  {#if save.length}
    <div class="card flush">{@render list(save)}</div>
  {:else}
    <p class="small muted m0">Money you move into savings or keep aside in cash, e.g. 貯金 into MUFG, or Tattoo into cash at home.</p>
  {/if}

  <a class="btn primary full" href="#/group/new?m={month}"><Icon name="plus" size={18} />New group</a>
</div>

{#snippet list(groups: Group[])}
  {#each groups as g, i (g.id)}
    <div class="item">
      <a class="main" href="#/group/{g.id}/edit?m={month}">
        <span class="row between nowrap"><span class="name"><Icon name={g.icon} size={18} /><span class="ellipsis">{g.name}</span></span><span class="num small muted">{amount(g)}</span></span>
        <span class="xs muted sub">{sub(g)}</span>
      </a>
      {#if groups.length > 1}
        <span class="order">
          <button type="button" class="btn ghost icon" aria-label="Move {g.name} up" disabled={i === 0} onclick={() => store.moveGroup(g, -1)}><Icon name="up" size={18} /></button>
          <button type="button" class="btn ghost icon" aria-label="Move {g.name} down" disabled={i === groups.length - 1} onclick={() => store.moveGroup(g, 1)}><Icon name="chevron" size={18} /></button>
        </span>
      {/if}
    </div>
  {/each}
{/snippet}

<style>
  .m0 {
    margin: 0;
  }

  .intro {
    margin: 0 0 1rem;
  }

  .sec-title {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .item {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 10px 0;
  }

  .item + .item {
    border-top: 1px solid var(--border);
  }

  .main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    color: var(--text);
    text-decoration: none;
  }

  .nowrap {
    flex-wrap: nowrap;
  }

  .name {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-weight: 600;
    min-width: 0;
  }

  .ellipsis {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sub {
    overflow-wrap: anywhere;
  }

  .order {
    display: flex;
    flex-direction: column;
  }

  .order .btn {
    min-height: 34px;
  }

  .loose {
    gap: 10px;
  }

  .full {
    width: 100%;
  }
</style>
