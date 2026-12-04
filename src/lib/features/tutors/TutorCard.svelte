<script lang="ts">
	// TutorCard (widgets/cards/tutor_card.dart): photo with an online dot, name, "Language . Level", rating, the bio, up to three #specialties, the price
	// per 50 minutes and Book (Start Class for my own card). Book opens the live class when the tutor is in the room, else the offline sheet with the
	// weekly schedule, Message and Follow. The "..." menu: follow, favourite and report for others; delete for my own profile.
	import { goto } from '$app/navigation';
	import { languageFlag } from '$lib/domain/flags';
	import { tutorCardModel, tutorReport, type Tutor } from '$lib/domain/tutors';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Avatar from '$lib/ui/Avatar.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { toast } from '$lib/ui/toast';
	import TutorOffline from './TutorOffline.svelte';
	import TutorStart from './TutorStart.svelte';

	// `preview`: the card as the create-profile form shows it (nothing on it can be used).
	let { tutor, live = false, onsignin = () => {}, ondeleted = () => {}, preview = false }: { tutor: Tutor; live?: boolean; onsignin?: () => void; ondeleted?: (id: string) => void; preview?: boolean } = $props();
	const t = i18n.t;
	const me = $derived(session.user?.uid ?? '');
	const m = $derived(tutorCardModel(tutor, me));
	const doc = $derived((session.profile?.doc ?? {}) as Record<string, unknown>);
	const following = $derived(Array.isArray(doc.following) && (doc.following as string[]).includes(tutor.userId));
	const favorite = $derived(Array.isArray(doc.favoriteTutors) && (doc.favoriteTutors as string[]).includes(tutor.id));

	let menu = $state(false);
	let menuModal = $state<{ close(): void }>();
	let reportModal = $state<{ close(): void }>();
	let deleteModal = $state<{ close(): void }>();
	let next: 'report' | 'delete' | null = null;
	let sub = $state<'report' | 'delete' | 'offline' | 'start' | null>(null);
	let menuButton: HTMLButtonElement;
	let bookButton: HTMLButtonElement;
	let reason = $state('');
	let sending = $state(false);
	let failed = $state(false);

	function primary() {
		if (!me) return onsignin();
		if (m.isMe) return void (sub = 'start');
		if (live) return void goto(`/speak/room/${encodeURIComponent(tutor.id)}`);
		sub = 'offline';
	}
	function pick(what: 'report' | 'delete') {
		if (what === 'report' && !me) {
			menuModal?.close();
			return onsignin();
		}
		next = what;
		menuModal?.close();
	}
	function menuClosed() {
		menu = false;
		sub = next;
		next = null;
		if (sub === 'report') {
			reason = '';
			failed = false;
		}
	}
	// focus goes back to what opened the dialog: Book for the offline sheet and Start Session, the "..." button for the menu's dialogs
	function subClosed() {
		const book = sub === 'offline' || sub === 'start';
		sub = null;
		queueMicrotask(() => (book ? bookButton : menuButton)?.focus());
	}
	async function toggleFollow() {
		if (!me) return void (menuModal?.close(), onsignin());
		const on = !following;
		const list = Array.isArray(doc.following) ? (doc.following as string[]) : [];
		session.mergeProfileDoc({ following: on ? [...list.filter((x) => x !== tutor.userId), tutor.userId] : list.filter((x) => x !== tutor.userId) });
		menuModal?.close();
		try {
			await (await getBackend()).setFollow(me, tutor.userId, on);
			toast(on ? t('Following {name}', { name: tutor.name }) : t('Unfollowed'));
		} catch {
			session.mergeProfileDoc({ following: list });
			toast(t('Could not update follow. Please try again.'));
		}
	}
	async function toggleFavorite() {
		if (!me) return void (menuModal?.close(), onsignin());
		const on = !favorite;
		const list = Array.isArray(doc.favoriteTutors) ? (doc.favoriteTutors as string[]) : [];
		session.mergeProfileDoc({ favoriteTutors: on ? [...list.filter((x) => x !== tutor.id), tutor.id] : list.filter((x) => x !== tutor.id) });
		menuModal?.close();
		try {
			await (await getBackend()).setFavoriteTutor(me, tutor.id, on);
			toast(on ? t('Added to favorites') : t('Removed from favorites'));
		} catch {
			session.mergeProfileDoc({ favoriteTutors: list });
			toast(t('That did not work. Please try again.'));
		}
	}
	async function sendReport(e: SubmitEvent) {
		e.preventDefault();
		if (sending || !me || reason.trim() === '') return;
		sending = true;
		failed = false;
		try {
			await (await getBackend()).reportTutor(tutorReport(tutor.id, me, reason));
			toast(t('Report submitted.'));
			reportModal?.close();
		} catch {
			failed = true;
		}
		sending = false;
	}
	async function remove() {
		try {
			await (await getBackend()).deleteTutor(tutor.id);
			ondeleted(tutor.id);
			deleteModal?.close();
		} catch {
			toast(t('That did not work. Please try again.'));
		}
	}
</script>

<article class="card" data-testid="tt-card" data-me={m.isMe} aria-label={tutor.name}>
	<div class="head">
		<span class="avatar">
			<Avatar name={tutor.name} src={m.photo} size={64} />
			{#if m.online}<span class="dot" data-testid="tt-online"></span><span class="sr">{t('Online')}</span>{/if}
		</span>
		<div class="info">
			<h3 data-testid="tt-name">{tutor.name}</h3>
			<p class="lang" data-testid="tt-lang"><span aria-hidden="true">{languageFlag(tutor.language)}</span> {tutor.language} • {t(tutor.level)}</p>
			<p class="rating" data-testid="tt-rating"><span aria-hidden="true" class="star">★</span><b>{m.rating}</b> <span class="muted">({m.reviews})</span></p>
		</div>
		{#if !preview}<button type="button" class="more" bind:this={menuButton} aria-haspopup="dialog" aria-label={t('Tutor options')} onclick={() => (menu = true)} data-testid="tt-menu">
			<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="19" r="1.6" /></svg>
		</button>{/if}
	</div>
	<p class="bio" data-testid="tt-bio">{tutor.description}</p>
	{#if m.specialties.length}
		<ul class="tags" data-testid="tt-tags">{#each m.specialties as s (s)}<li>#{s}</li>{/each}</ul>
	{/if}
	<div class="foot">
		<div class="price" data-testid="tt-price">
			{#if m.price}<b>{m.price}</b><span class="muted">/ 50 min</span>{:else}<b>{t('Free')}</b>{/if}
		</div>
		<button type="button" class="book" bind:this={bookButton} onclick={primary} disabled={preview} data-testid="tt-book">{m.cta === 'start' ? t('Start Class') : t('Book')}</button>
	</div>
</article>

{#if menu}
	<Modal bind:this={menuModal} title={tutor.name} sheet onclose={menuClosed} testid="tt-menu-dialog">
		<ul class="items">
			{#if m.isMe}
				<li><button type="button" class="danger" onclick={() => pick('delete')} data-testid="tt-delete">{t('Delete Tutor Profile')}</button></li>
			{:else}
				<li><button type="button" onclick={toggleFollow} data-testid="tt-follow">{following ? t('Unfollow Tutor') : t('Follow Tutor')}</button></li>
				<li><button type="button" onclick={toggleFavorite} data-testid="tt-fav">{favorite ? t('Remove from Favorites') : t('Add to Favorites')}</button></li>
				<li><button type="button" onclick={() => pick('report')} data-testid="tt-report">{t('Report Tutor')}</button></li>
			{/if}
		</ul>
	</Modal>
{/if}
{#if sub === 'report'}
	<Modal bind:this={reportModal} title={t('Report Tutor')} onclose={subClosed} testid="tt-report-dialog">
		<form class="form" onsubmit={sendReport}>
			<label>{t('Please describe why you are reporting this profile.')}<textarea bind:value={reason} rows="3" maxlength="2000" placeholder={t('Reason...')} data-testid="tt-report-text"></textarea></label>
			{#if failed}<p role="alert">{t('That did not work. Please try again.')}</p>{/if}
			<div class="row"><Button variant="quiet" onclick={() => reportModal?.close()}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={sending || reason.trim() === ''} data-testid="tt-report-send">{t('Report')}</Button></div>
		</form>
	</Modal>
{:else if sub === 'delete'}
	<Modal bind:this={deleteModal} title={t('Delete Profile?')} onclose={subClosed} testid="tt-delete-dialog">
		<p>{t('Are you sure you want to remove your tutor profile?')}</p>
		<div class="row"><Button variant="quiet" onclick={() => deleteModal?.close()}>{t('Cancel')}</Button><Button variant="primary" onclick={remove} data-testid="tt-delete-confirm">{t('Delete')}</Button></div>
	</Modal>
{:else if sub === 'offline'}
	<TutorOffline {tutor} {following} onclose={subClosed} />
{:else if sub === 'start'}
	<TutorStart {tutor} {live} onclose={subClosed} />
{/if}

<style>
	.card {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 1.25rem;
		box-shadow: var(--c-shadow);
	}
	.head {
		display: flex;
		gap: var(--space-3);
		align-items: flex-start;
	}
	.avatar {
		position: relative;
		flex: none;
		line-height: 0;
	}
	.dot {
		position: absolute;
		inset-block-end: 0;
		inset-inline-end: 0;
		inline-size: 1rem;
		block-size: 1rem;
		background: #22a35a;
		border: 2px solid var(--c-surface);
		border-radius: 50%;
	}
	.info {
		flex: 1;
		min-inline-size: 0;
	}
	h3,
	p {
		margin: 0;
	}
	h3 {
		font-size: 1.0625rem;
		font-weight: 900;
		overflow-wrap: anywhere;
	}
	.lang {
		font-size: 0.8125rem;
		font-weight: 700;
	}
	.rating {
		display: flex;
		gap: 0.25rem;
		align-items: center;
		margin-block-start: 0.25rem;
	}
	.star {
		color: #f5a623;
	}
	.muted {
		color: var(--c-muted);
		font-size: 0.8125rem;
	}
	.bio {
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
		font-size: 0.875rem;
		overflow-wrap: anywhere;
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.tags li {
		padding: 0.25rem 0.5rem;
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border-radius: 0.5rem;
	}
	.foot {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		justify-content: space-between;
		padding-block-start: var(--space-2);
		border-block-start: 1px solid var(--c-border);
	}
	.price {
		display: grid;
	}
	.price b {
		font-size: 1.25rem;
		color: var(--c-accent);
	}
	.book {
		min-block-size: 2.75rem;
		padding: var(--space-2) var(--space-4);
		font: inherit;
		font-weight: 800;
		color: var(--c-accent-text);
		background: var(--c-accent);
		border: 0;
		border-radius: 1.5rem;
		cursor: pointer;
	}
	.more {
		display: grid;
		place-items: center;
		flex: none;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: inherit;
		background: none;
		border: 0;
		border-radius: 50%;
		cursor: pointer;
	}
	.more svg {
		inline-size: 1.25rem;
		fill: currentColor;
	}
	.items {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.items button {
		inline-size: 100%;
		min-block-size: 2.75rem;
		padding: var(--space-2) var(--space-3);
		font: inherit;
		font-weight: 700;
		color: inherit;
		text-align: start;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.items .danger {
		color: var(--c-error);
	}
	.form {
		display: grid;
		gap: var(--space-2);
	}
	label {
		display: grid;
		gap: var(--space-1);
	}
	textarea {
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		justify-content: flex-end;
		margin-block-start: var(--space-3);
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
