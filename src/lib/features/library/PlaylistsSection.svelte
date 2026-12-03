<script lang="ts">
	// The Library's playlists (library_screen.dart _buildPlaylistsSection): a live list of the person's playlists for this language,
	// newest update first, each with a menu to rename or delete it. Deleting a playlist never deletes the lessons inside.
	import { onMount } from 'svelte';
	import { getBackend, type PlaylistSummary } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';

	let { uid, language, count = $bindable(-1) }: { uid: string; language: string; count?: number } = $props();
	const t = i18n.t;

	let playlists = $state<PlaylistSummary[]>([]);
	let menuFor = $state<PlaylistSummary | null>(null);
	let renaming = $state<PlaylistSummary | null>(null);
	let deleting = $state<PlaylistSummary | null>(null);
	let name = $state('');
	let busy = $state(false);
	let message = $state('');
	let opener: HTMLElement | null = null;

	onMount(() => {
		let off = () => {};
		let cancelled = false;
		void getBackend().then((b) => {
			if (!cancelled) off = b.watchPlaylists(uid, language, (list) => ((playlists = list), (count = list.length)), () => ((playlists = []), (count = 0)));
		});
		return () => {
			cancelled = true;
			off();
		};
	});

	function openMenu(p: PlaylistSummary, e: Event) {
		opener = e.currentTarget as HTMLElement;
		message = '';
		menuFor = p;
	}
	function closeAll() {
		menuFor = renaming = deleting = null;
		busy = false;
		// the playlist (and its button) may be gone after a delete: focus the first card or the section instead
		queueMicrotask(() => (opener?.isConnected ? opener : document.querySelector<HTMLElement>('[data-testid="playlists"] a'))?.focus());
	}
	function startRename() {
		if (!menuFor) return;
		renaming = menuFor;
		name = menuFor.name;
		menuFor = null;
	}
	function startDelete() {
		deleting = menuFor;
		menuFor = null;
	}
	async function saveName() {
		const next = name.trim();
		if (!renaming || busy) return;
		if (next === '') return closeAll(); // Flutter: an empty name changes nothing
		busy = true;
		try {
			await (await getBackend()).renamePlaylist(uid, renaming.id, next);
			closeAll();
		} catch {
			busy = false;
			message = t('Could not update the playlist. Please try again.');
		}
	}
	async function confirmDelete() {
		if (!deleting || busy) return;
		busy = true;
		try {
			await (await getBackend()).deletePlaylist(uid, deleting.id);
			closeAll();
		} catch {
			busy = false;
			message = t('Could not update the playlist. Please try again.');
		}
	}
</script>

{#if playlists.length > 0}
	<section aria-labelledby="pl-h" data-testid="playlists">
		<h2 id="pl-h">
			<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h12M4 11h12M4 16h7M17 14v6l5-3z" /></svg>
			{t('Playlists')}
		</h2>
		<ul class="cards">
			{#each playlists as p (p.id)}
				<li class="card">
					<span class="art" aria-hidden="true">
						{#if p.thumbnailUrl}<img src={p.thumbnailUrl} alt="" loading="lazy" decoding="async" width="64" height="64" />{:else}
							<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h12M4 11h12M4 16h7M17 14v6l5-3z" /></svg>{/if}
					</span>
					<span class="text">
						<a href={`/playlist/${encodeURIComponent(p.id)}`} class="name" data-testid="playlist-link">{p.name}</a>
						<span class="meta">{p.lessonIds.length === 1 ? t('1 lesson') : t('{count} lessons', { count: p.lessonIds.length })}{#if p.kind === 'downloads'} · {t('Downloads')}{/if}</span>
					</span>
					<button type="button" class="more" aria-label={t('Options for {name}', { name: p.name })} aria-haspopup="dialog" onclick={(e) => openMenu(p, e)} data-testid="playlist-menu">
						<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
					</button>
				</li>
			{/each}
		</ul>
	</section>
{/if}

{#if menuFor}
	<Modal title={menuFor.name} onclose={() => menuFor && closeAll()} sheet testid="playlist-options">
		<div class="sheet">
			<button type="button" onclick={startRename} data-testid="playlist-rename">
				<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" /></svg>
				{t('Rename')}
			</button>
			<button type="button" class="danger" onclick={startDelete} data-testid="playlist-delete">
				<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg>
				{t('Delete')}
			</button>
		</div>
	</Modal>
{/if}

{#if renaming}
	<Modal title={t('Rename Playlist')} onclose={() => renaming && closeAll()} testid="playlist-rename-dialog">
		<form class="form" onsubmit={(e) => (e.preventDefault(), void saveName())}>
			<label>
				<span class="sr">{t('Enter name')}</span>
				<!-- svelte-ignore a11y_autofocus -->
				<input bind:value={name} placeholder={t('Enter name')} maxlength="80" autofocus autocomplete="off" data-testid="playlist-name" />
			</label>
			{#if message}<p role="alert" class="err">{message}</p>{/if}
			<div class="actions">
				<Button variant="quiet" onclick={closeAll}>{t('Cancel')}</Button>
				<Button type="submit" variant="primary" disabled={busy} data-testid="playlist-save">{t('Save')}</Button>
			</div>
		</form>
	</Modal>
{/if}

{#if deleting}
	<Modal title={t('Delete Playlist?')} onclose={() => deleting && closeAll()} testid="playlist-delete-dialog">
		<p>{t('The lessons inside will not be deleted.')}</p>
		{#if message}<p role="alert" class="err">{message}</p>{/if}
		<div class="actions">
			<Button variant="quiet" onclick={closeAll}>{t('Cancel')}</Button>
			<Button class="danger-btn" onclick={confirmDelete} disabled={busy} data-testid="playlist-delete-confirm">{t('Delete')}</Button>
		</div>
	</Modal>
{/if}

<style>
	h2 {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin: 0 0 var(--space-3);
		font-size: 1.15rem;
		font-weight: 800;
		letter-spacing: -0.01em;
	}
	h2 svg {
		color: var(--c-accent);
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(17.5rem, 100%), 1fr));
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-3);
		min-inline-size: 0;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
		transition:
			transform var(--duration-base) var(--ease-out),
			box-shadow var(--duration-base) var(--ease-out),
			border-color var(--duration-fast) var(--ease-out);
	}
	.card:hover,
	.card:focus-within {
		transform: translateY(-2px);
		border-color: var(--c-border-strong);
		box-shadow: var(--c-shadow-hover);
	}
	.art {
		flex: none;
		display: grid;
		place-items: center;
		inline-size: 3.5rem;
		block-size: 3.5rem;
		overflow: hidden;
		color: var(--c-accent-text);
		background: var(--c-accent-grad);
		border-radius: var(--radius);
	}
	.art img {
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}
	.text {
		display: grid;
		gap: 0.15rem;
		min-inline-size: 0;
		flex: 1;
	}
	.name {
		font-weight: 700;
		color: var(--c-text);
		text-decoration: none;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* the whole card is the link; the menu button sits above it */
	.name::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: var(--radius-lg);
	}
	.name:focus-visible {
		outline: none;
	}
	.name:focus-visible::after {
		outline: 3px solid var(--c-focus);
		outline-offset: 2px;
	}
	.meta {
		color: var(--c-muted);
		font-size: 0.8125rem;
	}
	.more {
		position: relative;
		z-index: 1;
		flex: none;
		display: grid;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: var(--c-accent);
		background: transparent;
		border: 0;
		border-radius: 50%;
		cursor: pointer;
		transition: background var(--duration-fast) var(--ease-out);
	}
	.more:hover {
		background: var(--c-accent-soft);
	}
	.more:focus-visible,
	.sheet button:focus-visible,
	input:focus-visible {
		outline: 3px solid var(--c-focus);
		outline-offset: 2px;
	}
	.sheet {
		display: grid;
		gap: var(--space-2);
	}
	.sheet button {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		font: inherit;
		font-weight: 600;
		color: var(--c-text);
		background: var(--c-surface-subtle);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.sheet button:hover {
		border-color: var(--c-border-strong);
		background: var(--c-accent-soft);
	}
	.sheet .danger {
		color: var(--c-error);
	}
	.form {
		display: grid;
		gap: var(--space-3);
	}
	input {
		inline-size: 100%;
		box-sizing: border-box;
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		font: inherit;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius);
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
	}
	.err {
		color: var(--c-error);
		margin: 0;
	}
	:global(.danger-btn) {
		color: #fff !important;
		background: #b91c1c !important;
		border-color: transparent !important;
	}
	@media (prefers-reduced-motion: reduce) {
		.card {
			transition: none;
		}
		.card:hover,
		.card:focus-within {
			transform: none;
		}
	}
</style>
