<script lang="ts">
  import { tick } from 'svelte';
  import { filterSuggestions, type Suggestion } from '../lib/suggest';
  import Icon from './Icon.svelte';

  // A text box with a drop-down of earlier values: tap the arrow to pick one without typing,
  // or type to narrow the list (or to write something new).
  let {
    id,
    value = $bindable(''),
    options,
    placeholder = '',
    listLabel,
    onpick,
    onchange,
  }: {
    id: string;
    value: string;
    options: Suggestion[];
    placeholder?: string;
    listLabel: string; // e.g. "Payees used before"
    onpick?: (value: string) => void;
    onchange?: () => void;
  } = $props();

  const listId = $derived(`${id}-list`);
  let open = $state(false);
  let query = $state('');
  let active = $state(-1);
  let wrap: HTMLDivElement | undefined = $state();
  let input: HTMLInputElement | undefined = $state();
  let list: HTMLDivElement | undefined = $state();
  // Opens upwards when there's more room above, e.g. with the phone's keyboard up.
  let above = $state(false);
  let maxHeight = $state(256);

  const shown = $derived(filterSuggestions(options, query));

  function place() {
    if (!input) return;
    const r = input.getBoundingClientRect();
    const vv = window.visualViewport;
    const top = vv?.offsetTop ?? 0;
    let bottom = top + (vv?.height ?? window.innerHeight);
    // The tab bar at the bottom of the phone screen covers the page too.
    const tabs = document.querySelector('nav.tabs')?.getBoundingClientRect();
    if (tabs?.height && tabs.top < bottom) bottom = tabs.top;
    const below = bottom - r.bottom - 8;
    const over = r.top - top - 8;
    above = below < 180 && over > below;
    maxHeight = Math.max(120, Math.min(256, above ? over : below));
  }

  function show(all: boolean) {
    if (!options.length) return;
    if (all) query = '';
    active = -1;
    open = true;
    place();
  }

  $effect(() => {
    if (!open) return;
    const vv = window.visualViewport;
    vv?.addEventListener('resize', place);
    vv?.addEventListener('scroll', place);
    window.addEventListener('scroll', place, { passive: true });
    return () => {
      vv?.removeEventListener('resize', place);
      vv?.removeEventListener('scroll', place);
      window.removeEventListener('scroll', place);
    };
  });

  // Close when tapping anywhere else (Safari doesn't move focus to a tapped button, so focus alone can't tell).
  $effect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (wrap && !wrap.contains(e.target as Node)) open = false;
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  });

  async function toggle() {
    if (open) return void (open = false);
    show(true);
    await tick();
    list?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function pick(o: Suggestion) {
    value = o.value;
    open = false;
    query = '';
    active = -1;
    onpick?.(o.value);
  }

  function keydown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) show(false);
      const n = shown.length;
      if (n) active = e.key === 'ArrowDown' ? (active + 1) % n : (active - 1 + n) % n;
    } else if (e.key === 'Enter' && open && active >= 0 && shown[active]) {
      e.preventDefault();
      pick(shown[active]);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      open = false;
    }
  }
</script>

<div
  class="suggest"
  bind:this={wrap}
  onfocusout={(e) => {
    const to = e.relatedTarget as Node | null;
    if (to && !wrap?.contains(to)) open = false;
  }}
>
  <div class="box">
    <input
      bind:this={input}
      {id}
      role="combobox"
      aria-expanded={open && shown.length > 0}
      aria-controls={listId}
      aria-autocomplete="list"
      aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
      autocomplete="off"
      {placeholder}
      bind:value
      onfocus={() => show(true)}
      oninput={(e) => {
        query = e.currentTarget.value;
        show(false);
      }}
      onkeydown={keydown}
      {onchange}
    />
    {#if options.length}
      <button type="button" class="toggle" class:open aria-label="Pick from the list" aria-expanded={open} aria-controls={listId} onclick={toggle}>
        <Icon name="chevron" size={20} />
      </button>
    {/if}
  </div>
  {#if open && shown.length}
    <div class="list" class:above role="listbox" id={listId} aria-label={listLabel} bind:this={list} style:max-height="{maxHeight}px">
      {#each shown as o, i (o.value)}
        <button type="button" role="option" id="{listId}-{i}" aria-selected={i === active} class:active={i === active} onclick={() => pick(o)}>
          {#if o.icon}<Icon name={o.icon} size={16} />{/if}
          <span class="v">{o.value}</span>
          {#if o.hint}<span class="hint">{o.hint}</span>{/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .suggest {
    position: relative;
  }

  .box {
    position: relative;
    display: flex;
  }

  .box input {
    padding-right: 46px;
  }

  .toggle {
    position: absolute;
    top: 1px;
    right: 1px;
    bottom: 1px;
    width: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-2);
    cursor: pointer;
  }

  .toggle.open :global(svg) {
    transform: rotate(180deg);
  }

  .list {
    position: absolute;
    left: 0;
    right: 0;
    top: calc(100% + 4px);
    z-index: 20;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    overscroll-behavior: contain;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow);
  }

  .list.above {
    top: auto;
    bottom: calc(100% + 4px);
  }

  .list button {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 6px 12px;
    border: none;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    flex-shrink: 0;
  }

  .list button + button {
    border-top: 1px solid var(--border);
  }

  .list button:hover,
  .list button.active {
    background: var(--surface-2);
  }

  .list button :global(svg) {
    color: var(--text-2);
    flex-shrink: 0;
  }

  .v {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hint {
    font-size: 0.8rem;
    color: var(--text-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 45%;
  }
</style>
