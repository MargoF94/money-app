<script lang="ts">
  import { untrack } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import { dueDates } from '../lib/bills';
  import { formatMoney, parseAmount, toInput } from '../lib/money';
  import { monthEnd } from '../lib/plan';
  import { router } from '../lib/router.svelte';
  import { planFor, setPlan } from '../lib/sheet';
  import { store } from '../lib/store.svelte';
  import { toasts } from '../lib/toast.svelte';
  import type { AccountType, Group, GroupKind } from '../lib/types';
  import { formatMonth, newId, nowIso, today } from '../lib/util';

  // Make or change a group: a spending group (its categories, or purchases you mark for it, like
  // Christmas presents) or a saving group (its account). "Just for <month>" opens it for one month.
  let { id }: { id?: string } = $props();

  const existing = untrack(() => (id ? store.groups.find((g) => g.id === id) : undefined));
  const q = router.route.query;
  const month = /^\d{4}-\d{2}$/.test(q.get('m') ?? '') ? q.get('m')! : today().slice(0, 7);
  const monthName = formatMonth(month).split(' ')[0];
  const preset = q.get('c');
  const ACCOUNT_ICON: Partial<Record<AccountType, string>> = { savings: 'safe', cash: 'cash', investment: 'invest', bank: 'bank', prepaid: 'ic' };

  const accounts = $derived(store.openAccounts.filter((a) => a.currency === 'JPY' && a.type !== 'card' && a.type !== 'lent'));
  const cats = $derived(store.categories.filter((c) => c.kind === 'expense' && !c.hidden));

  let name = $state(existing?.name ?? '');
  let kind = $state<GroupKind>(existing?.kind ?? 'spend');
  let picked = $state<string[]>(existing?.categoryIds ?? (preset && untrack(() => store.category(preset)) ? [preset] : []));
  let fromBills = $state(existing?.fromBills ?? false);
  let accountId = $state(
    existing?.accountId ??
      untrack(() => (accounts.find((a) => a.type === 'savings') ?? accounts.find((a) => a.type === 'cash') ?? accounts[0])?.id ?? ''),
  );
  const before = existing ? planFor(existing, month) : undefined;
  let amountText = $state(toInput(before, 'JPY'));
  const oneMonth = !existing && q.get('once') === '1';
  let only = $state(oneMonth);
  // Categories are optional: a plan like Christmas presents counts the purchases you mark for it.
  let showCats = $state(existing ? !!existing.categoryIds?.length : !oneMonth || !!preset);
  let error = $state('');

  const inOther = (catId: string) => {
    const g = store.groupOf.get(catId);
    return g && g.id !== existing?.id ? g : undefined;
  };
  const toggle = (catId: string) => (picked = picked.includes(catId) ? picked.filter((x) => x !== catId) : [...picked, catId]);

  // What "from my bills" would plan for this month.
  const billsAmount = $derived(
    store.bills
      .filter((b) => b.categoryId && picked.includes(b.categoryId) && store.account(b.accountId)?.currency === 'JPY')
      .reduce((s, b) => s + dueDates(b, `${month}-01`, monthEnd(month)).length * b.amount, 0),
  );

  async function save() {
    error = '';
    if (!name.trim()) return void (error = 'Give the group a name.');
    const account = store.account(accountId);
    if (kind === 'save' && !account) return void (error = 'Choose where the money goes.');
    const text = amountText.trim();
    const amount = text === '' ? undefined : parseAmount(text, 'JPY');
    if (text !== '' && (amount === undefined || amount < 0)) return void (error = `“${text}” isn't an amount.`);
    const now = nowIso();
    const others = store.groups.filter((g) => g.kind === kind && g.id !== existing?.id);
    let g: Group = {
      ...(existing ?? { id: newId(), createdAt: now, amounts: [], order: Math.max(-1, ...others.map((x) => x.order)) + 1 }),
      updatedAt: now,
      name: name.trim(),
      kind,
      icon: kind === 'spend' ? (store.category(picked[0])?.icon ?? 'target') : (ACCOUNT_ICON[account!.type] ?? 'safe'),
      categoryIds: kind === 'spend' ? picked : undefined,
      accountId: kind === 'save' ? accountId : undefined,
      fromBills: kind === 'spend' && fromBills && picked.length ? true : undefined,
    };
    const billsPlan = kind === 'spend' && fromBills && picked.length > 0;
    if (!billsPlan && amount !== undefined && (amount !== before || only)) g = setPlan(g, month, amount, only);
    await store.saveGroup(g);
    toasts.show(existing ? 'Saved.' : oneMonth && only ? `Planned for ${monthName}.` : 'Group added.');
    router.back('/groups');
  }

  async function remove() {
    if (!existing || !confirm(`Delete the group “${existing.name}”? Its categories go back to “Not in a group”; your transactions stay.`)) return;
    await store.deleteGroup(existing);
    toasts.show('Group deleted.');
    router.go(`/groups?m=${month}`, true);
  }
</script>

<div class="head row between">
  <h1>{existing ? 'Edit group' : oneMonth ? `Just for ${monthName}` : 'New group'}</h1>
  <button type="button" class="btn ghost icon" aria-label="Close" onclick={() => router.back('/groups')}><Icon name="close" /></button>
</div>

<form class="stack form" onsubmit={(e) => (e.preventDefault(), save())}>
  <label class="field"><span>Name</span><input bind:value={name} placeholder={oneMonth ? 'e.g. Christmas presents, AirPods case' : 'e.g. 食費など, Travel, Tattoo'} /></label>

  {#if !existing}
    <div class="field">
      <span class="label">This group is for</span>
      <div class="seg" role="group" aria-label="Kind of group">
        <button type="button" class:on={kind === 'spend'} aria-pressed={kind === 'spend'} onclick={() => (kind = 'spend')}>Spending</button>
        <button type="button" class:on={kind === 'save'} aria-pressed={kind === 'save'} onclick={() => (kind = 'save')}>Saving</button>
      </div>
      <span class="xs muted">{kind === 'spend' ? 'Money you plan to spend.' : 'Money you move into an account: savings, or cash you keep aside.'}</span>
    </div>
  {/if}

  {#if kind === 'spend' && showCats}
    <div class="field">
      <span class="label">Categories in it{picked.length ? '' : ' (optional)'}</span>
      <div class="cats">
        {#each cats as c (c.id)}
          {@const other = picked.includes(c.id) ? undefined : inOther(c.id)}
          <button type="button" class="cat-tile" class:on={picked.includes(c.id)} class:taken={!!other} aria-pressed={picked.includes(c.id)} onclick={() => toggle(c.id)}>
            <Icon name={c.icon} size={20} /><span>{c.name}</span>{#if other}<span class="in">in {other.name}</span>{/if}
          </button>
        {/each}
      </div>
      <span class="xs muted">Picking one that is in another group moves it here.</span>
    </div>
    {#if picked.length}
      <label class="check"><input type="checkbox" bind:checked={fromBills} /> Use the amount of my bills in these categories</label>
      {#if fromBills}
        <p class="xs muted m0">Bills in these categories in {monthName}: {formatMoney(billsAmount, 'JPY')}. Add or change them under Plan › Bills.</p>
      {/if}
    {:else}
      <p class="xs muted m0">Without categories, it counts the purchases you mark for it when you add them.</p>
    {/if}
  {:else if kind === 'spend'}
    <p class="xs muted m0">When you add a purchase, mark it for “{name.trim() || 'this'}”: it counts here instead of in its category’s group.</p>
    <div><button type="button" class="btn small" onclick={() => (showCats = true)}><Icon name="grid" size={16} />Count some categories too</button></div>
  {:else}
    <label class="field">
      <span>Put the money into</span>
      <select bind:value={accountId}>
        {#each accounts as a (a.id)}<option value={a.id}>{a.name}</option>{/each}
      </select>
    </label>
  {/if}

  {#if !(kind === 'spend' && fromBills && picked.length)}
    <label class="field"><span>Amount for {monthName} (¥)</span><input inputmode="numeric" placeholder="0" bind:value={amountText} /></label>
    <div class="radios" role="radiogroup" aria-label="When the amount applies">
      <label class="check"><input type="radio" name="scope" checked={!only} onchange={() => (only = false)} /> From {monthName} on</label>
      <label class="check"><input type="radio" name="scope" checked={only} onchange={() => (only = true)} /> Only {monthName}</label>
    </div>
  {/if}

  {#if error}<p class="error" role="alert">{error}</p>{/if}

  <div class="foot row">
    {#if existing}<button type="button" class="btn danger" onclick={remove}><Icon name="trash" size={18} />Delete</button>{/if}
    <button class="btn primary grow">{existing ? 'Save' : 'Save group'}</button>
  </div>
</form>

<style>
  .head {
    margin-bottom: 0.75rem;
  }

  .head h1 {
    margin: 0;
  }

  .form {
    max-width: 560px;
  }

  .m0 {
    margin: 0;
  }

  .cats {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
  }

  .cat-tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    min-height: 68px;
    padding: 6px 2px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 0.75rem;
    line-height: 1.15;
    text-align: center;
    cursor: pointer;
    min-width: 0;
    -webkit-hyphens: auto;
    hyphens: auto;
    overflow-wrap: break-word;
  }

  .cat-tile.on {
    border: 2px solid var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 600;
  }

  .cat-tile.taken {
    color: var(--text-2);
  }

  .in {
    font-size: 0.68rem;
    color: var(--text-2);
    font-weight: 400;
  }

  .radios {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .foot {
    flex-wrap: nowrap;
    margin-top: 0.5rem;
  }
</style>
