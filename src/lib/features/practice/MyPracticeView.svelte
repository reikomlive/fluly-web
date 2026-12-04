<script lang="ts">
	// /practice?mine=voice: the voice notes I shared in Practice (ProfilePracticeScreen). Pages through my posts and keeps those with a recording,
	// reading more pages while none has been found yet. Empty state: Record a voice note (opens Practice).
	import { parsePracticePost, type PracticePost } from '$lib/domain/practice';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';

	const t = i18n.t;
	let notes = $state.raw<PracticePost[]>([]);
	let cursor: unknown = null;
	let more = $state(true);
	let busy = $state(false);
	let failed = $state(false);
	let signIn = $state(false);
	let startedFor = '';
	const me = $derived(session.user?.uid ?? '');
	const date = (d: Date) => new Intl.DateTimeFormat(document.documentElement.lang || undefined, { dateStyle: 'medium' }).format(d);

	async function loadNext() {
		if (busy || !more || !me) return;
		busy = true;
		failed = false;
		try {
			const backend = await getBackend();
			do {
				const page = await backend.getPracticePosts({ kind: 'mine', uid: me }, cursor);
				cursor = page.next;
				more = page.next !== null;
				notes = [...notes, ...page.items.map((d) => parsePracticePost(d.id, d.data)).filter((p) => !!p.audioUrl)];
			} while (notes.length === 0 && more);
		} catch {
			failed = true;
		}
		busy = false;
	}

	$effect(() => {
		if (session.status !== 'signed-in' || !me || startedFor === me) return;
		startedFor = me;
		void loadNext();
	});
</script>

<section class="mp" aria-labelledby="mp-h">
	<header>
		<a class="back" href="/profile" aria-label={t('Back')}><Icon name="back" size={20} /></a>
		<h1 id="mp-h">{t('My Practice')}</h1>
	</header>
	{#if session.status === 'guest'}
		<div class="empty">
			<p class="muted" data-testid="mp-guest">{t('Sign in to practice')}</p>
			<Button variant="primary" onclick={() => (signIn = true)}>{t('Sign In')}</Button>
		</div>
	{:else if session.status !== 'signed-in' || (busy && notes.length === 0)}
		<p class="muted" role="status" data-testid="mp-loading">{t('Loading...')}</p>
	{:else if notes.length === 0 && failed}
		<div class="empty">
			<span class="empty-icon"><Icon name="refresh" size={28} /></span>
			<p role="alert" data-testid="mp-error">{t('Could not load your voice notes.')}</p>
			<Button onclick={loadNext} data-testid="mp-retry">{t('Retry')}</Button>
		</div>
	{:else if notes.length === 0}
		<div class="empty">
			<span class="empty-icon"><Icon name="mic" size={28} /></span>
			<p class="muted" data-testid="mp-empty">{t('Voice notes you share in Practice will appear here.')}</p>
			<a class="btn primary" href="/practice" data-testid="mp-record"><Icon name="mic" size={18} />{t('Record a voice note')}</a>
		</div>
	{:else}
		<ul class="list" data-testid="mp-list">
			{#each notes as p (p.id)}
				<li class="card" data-testid="mp-note">
					<div class="top">
						<span class="ico"><Icon name="mic" size={16} /></span>
						<b>{t('Voice note')} · {p.language}</b>
						<time datetime={p.createdAt.toISOString()}>{date(p.createdAt)}</time>
					</div>
					{#if p.textContent.trim() !== ''}<p>{p.textContent}</p>{/if}
					<audio controls preload="none" src={p.audioUrl} aria-label={t('Voice note')}></audio>
				</li>
			{/each}
		</ul>
		{#if failed}
			<div class="more"><Button onclick={loadNext} data-testid="mp-retry">{t('Could not load more. Retry')}</Button></div>
		{:else if more}
			<div class="more"><Button onclick={loadNext} disabled={busy} data-testid="mp-more">{t('Load more')}</Button></div>
		{/if}
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.mp {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 42rem;
		margin-inline: auto;
		padding: var(--space-5, 1.5rem) var(--space-4) var(--space-8, 4rem);
	}
	header {
		display: flex;
		gap: var(--space-3);
		align-items: center;
	}
	h1,
	p {
		margin: 0;
	}
	h1 {
		font-size: clamp(1.4rem, 4vw, 1.8rem);
	}
	.back {
		display: grid;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: inherit;
		border-radius: 50%;
	}
	.back:focus-visible {
		outline: 3px solid var(--c-focus);
		outline-offset: 2px;
	}
	.muted {
		color: var(--c-muted);
	}
	.empty {
		display: grid;
		justify-items: center;
		gap: var(--space-3);
		padding: var(--space-6) var(--space-4);
		text-align: center;
	}
	.empty-icon {
		display: grid;
		place-items: center;
		inline-size: 4rem;
		block-size: 4rem;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border-radius: 50%;
	}
	.list {
		display: grid;
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-4);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
	}
	.top {
		display: flex;
		gap: var(--space-2);
		align-items: center;
	}
	.top b {
		flex: 1;
		min-inline-size: 0;
	}
	.top time {
		font-size: 0.8125rem;
		color: var(--c-muted);
	}
	.ico {
		display: grid;
		color: var(--c-accent);
	}
	audio {
		inline-size: 100%;
	}
	.more {
		display: flex;
		justify-content: center;
	}
</style>
