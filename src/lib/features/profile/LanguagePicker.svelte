<script lang="ts">
	// A searchable language picker (EditProfileScreen._showLanguagePickerSheet): a button opens a dialog with a text box that filters the full
	// list as you type, and a list of languages with flags. Combobox pattern: the text box keeps focus, arrow keys move the highlighted option,
	// Home and End jump, Enter chooses, Escape closes and focus goes back to the button.
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { languageFlag } from '$lib/domain/flags';
	import { filterLanguages } from '$lib/domain/language-filter';
	import { i18n } from '$lib/state/i18n.svelte';
	import Modal from '$lib/ui/Modal.svelte';

	let {
		title,
		onselect,
		current = null,
		buttonLabel = '',
		label = '',
		exclude = [],
		testid = 'lp'
	}: { title: string; onselect: (code: string) => void; current?: string | null; buttonLabel?: string; label?: string; exclude?: readonly string[]; testid?: string } = $props();
	const t = i18n.t;
	let open = $state(false);
	let query = $state('');
	let active = $state(0);
	let modal = $state<{ close(): void }>();
	let list = $state<HTMLElement>();
	const uid = $props.id();

	const shown = (english: string) => t(english);
	const sorted = $derived([...AVAILABLE_LANGUAGES].filter(([c]) => !exclude.includes(c) || c === current).sort((a, b) => shown(a[1]).localeCompare(shown(b[1]), i18n.locale)));
	const options = $derived(filterLanguages(sorted, query, shown));
	const currentName = $derived(current ? shown(AVAILABLE_LANGUAGES.find(([c]) => c === current)?.[1] ?? current) : '');

	function show() {
		query = '';
		active = Math.max(0, options.findIndex(([c]) => c === current));
		open = true;
	}
	function choose(code: string) {
		onselect(code);
		modal?.close();
	}
	function move(to: number) {
		if (options.length === 0) return;
		active = (to + options.length) % options.length;
		queueMicrotask(() => list?.querySelector(`#${CSS.escape(`${uid}-o${active}`)}`)?.scrollIntoView({ block: 'nearest' }));
	}
	function keydown(e: KeyboardEvent) {
		if (e.key === 'ArrowDown') (e.preventDefault(), move(active + 1));
		else if (e.key === 'ArrowUp') (e.preventDefault(), move(active - 1));
		else if (e.key === 'Home') (e.preventDefault(), move(0));
		else if (e.key === 'End') (e.preventDefault(), move(options.length - 1));
		else if (e.key === 'Enter') {
			e.preventDefault();
			const o = options[active];
			if (o) choose(o[0]);
		}
	}
</script>

<button type="button" class="trigger" aria-haspopup="dialog" aria-label={current && label ? `${label}: ${currentName}` : undefined} onclick={show} data-testid={testid}>
	{#if current}
		<span aria-hidden="true">{languageFlag(current)}</span> <span class="name">{currentName}</span> <span class="chev" aria-hidden="true">▾</span>
	{:else}
		{buttonLabel || title}
	{/if}
</button>

{#if open}
	<Modal {title} sheet bind:this={modal} onclose={() => (open = false)} testid={`${testid}-dialog`}>
		<input
			type="text"
			role="combobox"
			class="q"
			aria-label={t('Search languages')}
			aria-expanded="true"
			aria-controls={`${uid}-list`}
			aria-autocomplete="list"
			aria-activedescendant={options.length ? `${uid}-o${active}` : undefined}
			autocomplete="off"
			spellcheck="false"
			bind:value={query}
			oninput={() => (active = 0)}
			onkeydown={keydown}
			data-testid={`${testid}-search`}
		/>
		<ul id={`${uid}-list`} class="list" role="listbox" aria-label={title} bind:this={list} data-testid={`${testid}-list`}>
			{#each options as [code, name], i (code)}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<li id={`${uid}-o${i}`} role="option" aria-selected={code === current} class:on={i === active} onclick={() => choose(code)} onpointermove={() => (active = i)} data-testid={`${testid}-opt-${code}`}>
					<span aria-hidden="true">{languageFlag(code)}</span> {shown(name)}
				</li>
			{/each}
		</ul>
		<p class="empty" role="status" data-testid={`${testid}-count`}>{options.length === 0 ? t('No languages found') : ''}</p>
	</Modal>
{/if}

<style>
	.trigger {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		inline-size: 100%;
		min-block-size: 2.75rem;
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		text-align: start;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.name {
		flex: 1;
	}
	.q {
		inline-size: 100%;
		box-sizing: border-box;
		min-block-size: 2.75rem;
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius);
	}
	.list {
		max-block-size: min(22rem, 50vh);
		margin: var(--space-2) 0 0;
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}
	.list li {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.list li.on {
		background: var(--c-accent-soft);
		outline: 2px solid var(--c-focus);
		outline-offset: -2px;
	}
	.list li[aria-selected='true'] {
		font-weight: 700;
	}
	.empty {
		margin: var(--space-2) 0 0;
		color: var(--c-muted);
	}
	.empty:empty {
		display: none;
	}
</style>
